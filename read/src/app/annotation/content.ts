import { Failure, Success, type Result } from '../common/result';
import type { Article, ArticleSection } from '../article/article';
import { GetParagraphs, type ParagraphRange } from './location';
import type { AnnotationContent, AnnotationParagraph, TextPosition } from './type/types';
import { AnnotationScope } from './annotation-config';

const word_segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

export interface AnnotationTaskSource {
    page_id: string;
    paragraph_ids?: number[];
}

/** 只从当前批次选取协调者指定的原文，保持原有顺序和标识。 */
export function SelectAnnotationContent(content: AnnotationContent, sources: readonly AnnotationTaskSource[],
    page_images: boolean): Result<AnnotationContent> {
    if (!sources.length) { return Failure('请指定本任务需要的原文页或段落。'); }
    for (const source of sources) {
        const paragraphs = content.paragraphs.filter(paragraph => paragraph.page_id === source.page_id);
        if (!paragraphs.length) { return Failure(`页面 ${source.page_id} 不在当前批次中。`); }
        if (page_images && source.paragraph_ids !== undefined) {
            return Failure('PDF 截图按整页选择，不设置 paragraph_ids。');
        }
        if (source.paragraph_ids !== undefined && (!source.paragraph_ids.length
            || source.paragraph_ids.some(id => !paragraphs.some(paragraph => paragraph.location.paragraph_id === id)))) {
            return Failure(`页面 ${source.page_id} 的 paragraph_ids 必须来自本批提供的段落。`);
        }
    }
    return Success({ paragraphs: content.paragraphs.filter(paragraph => sources.some(source =>
        source.page_id === paragraph.page_id && (source.paragraph_ids === undefined
            || source.paragraph_ids.includes(paragraph.location.paragraph_id)))), end: content.end });
}

/** 保留正文图片及引用标识，供图文输入和事实引用使用。 */
function ParagraphText(section: ArticleSection, start: number, end: number): string {
    return section.content.slice(start, end);
}

function ReadableWordCount(section: ArticleSection, paragraph: ParagraphRange): number {
    const images = new Set(section.images.map(image => `{{image:${image.id}}}`));
    const references = new Map(section.references.map(reference => [reference.id, reference.text]));
    const text = ParagraphText(section, paragraph.start, paragraph.end)
        .replace(/\{\{reference:([^{}\s]+)\}\}/gu, (token, id: string) => references.get(id) ?? token)
        .replace(/\{\{image:[^{}\s]+\}\}/gu, token => images.has(token) ? '' : token);
    let count = 0;
    for (const word of word_segmenter.segment(text)) { if (word.isWordLike) { count++; } }
    return count;
}

/** 移动到下一段的起点，避免重复读取分隔符。 */
function ParagraphEndpoint(section: ArticleSection, paragraph: ParagraphRange): number {
    return GetParagraphs(section)[paragraph.paragraph_id]?.start ?? section.content.length;
}

function ValidatePosition(section: ArticleSection, offset: number, label: string): Result<void> {
    const is_outside = !Number.isSafeInteger(offset) || offset < 0 || offset > section.content.length;
    const splits_character = !is_outside && offset > 0 && /[\uD800-\uDBFF]/u.test(section.content[offset - 1])
        && /[\uDC00-\uDFFF]/u.test(section.content[offset] ?? '');
    if (is_outside || splits_character) {
        return Failure(`The annotation ${label} must be a valid source text offset.`);
    }
    const paragraph = GetParagraphs(section).find(item => item.start < offset && offset < item.end);
    const splits_paragraph = paragraph && section.content.slice(paragraph.start, offset).trim()
        && section.content.slice(offset, paragraph.end).trim();
    if (splits_paragraph) { return Failure(`The annotation ${label} cannot split a paragraph.`); }
    return Success(undefined);
}

/** 按阅读进度选取下一个完整段落的终点。 */
export function NextContentPosition(sections: readonly ArticleSection[], after: TextPosition | undefined,
    word_limit: number, prefer_chapter_end: boolean): Result<TextPosition | undefined> {
    let first = after ? sections.findIndex(section => section.id === after.section_id) : 0;
    if (first < 0) { return Failure('The annotation cursor no longer belongs to this article.'); }
    if (after) {
        const cursor = ValidatePosition(sections[first], after.offset, 'cursor');
        if (!cursor.ok) { return cursor; }
    }

    let from = after?.offset ?? 0;
    while (first < sections.length && from === sections[first].content.length) { first++; from = 0; }
    if (first >= sections.length) { return Success(undefined); }
    const minimum = Math.min(1_000, word_limit);
    let count = 0;
    for (let index = first; index < sections.length; index++) {
        const section = sections[index];
        for (const paragraph of GetParagraphs(section)) {
            if (index === first && paragraph.end <= from) { continue; }
            count += ReadableWordCount(section, paragraph);
            if (count >= word_limit || prefer_chapter_end && index > first && count >= minimum) {
                return Success({ section_id: section.id, offset: ParagraphEndpoint(section, paragraph) });
            }
        }
        if (prefer_chapter_end && count >= minimum) { return Success({ section_id: section.id, offset: section.content.length }); }
    }
    const last = sections.at(-1)!;
    return Success({ section_id: last.id, offset: last.content.length });
}

/** 收集完整段落，按正文单元或整篇文章生成批次。 */
export function BuildAnnotationBatches(sections: readonly ArticleSection[], through_section_index: number,
    after: TextPosition | undefined, endpoint: TextPosition, mode: AnnotationScope, pages_per_batch = 1): Result<AnnotationContent[]> {
    const target = sections[through_section_index];
    if (!target || target.id !== endpoint.section_id) {
        return Failure('The annotation endpoint must belong to the requested article chapter.');
    }
    const checked_endpoint = ValidatePosition(target, endpoint.offset, 'endpoint');
    if (!checked_endpoint.ok) { return checked_endpoint; }
    const first = after ? sections.findIndex(section => section.id === after.section_id) : 0;
    if (first < 0) { return Failure('The annotation cursor no longer belongs to this article.'); }
    if (after) {
        const cursor = ValidatePosition(sections[first], after.offset, 'cursor');
        if (!cursor.ok) { return cursor; }
    }

    const batches: AnnotationContent[] = [];
    let pending: AnnotationParagraph[] = [];
    for (let index = first; index <= through_section_index; index++) {
        const section = sections[index];
        const from = index === first ? after?.offset ?? 0 : 0;
        const until = index === through_section_index ? endpoint.offset : section.content.length;
        for (const paragraph of GetParagraphs(section)) {
            const start = Math.max(from, paragraph.start);
            const end = Math.min(until, paragraph.end);
            if (start >= end) { continue; }
            const text = ParagraphText(section, start, end);
            if (!text.trim()) { continue; }
            pending.push({ page_id: section.id, location: { section_id: index + 1, paragraph_id: paragraph.paragraph_id }, text });
        }
        if (mode === AnnotationScope.PAGE_OR_CHAPTER && (index - first + 1) % pages_per_batch === 0 && pending.length) {
            batches.push({ paragraphs: pending, end: { section_id: section.id, offset: until } });
            pending = [];
        }
    }

    if (pending.length) { batches.push({ paragraphs: pending, end: endpoint }); }
    else if (batches.length) { batches[batches.length - 1].end = endpoint; }
    return Success(batches);
}

/** 为正文提供原文单元标识和相关链接的可见文字。 */
export function BuildAnnotationMessage(article: Article, content: AnnotationContent, page_images = false): { input: string; instructions: string } {
    if (page_images) {
        return {
            input: [...new Set(content.paragraphs.map(paragraph => paragraph.page_id))]
                .map(page_id => `page_id=${JSON.stringify(page_id)}`).join('\n'),
            instructions: '本次原文以完整 PDF 页面截图提供，逐页阅读截图中的文字、图表和独立侧栏。'
                + '事实引用必须包含输入的 page_id 和证据所在的 rect：{x,y,width,height}，坐标相对于完整截图，左上角为原点，向右、向下递增，所有值均为归一化比例。'
                + 'x、y 不小于 0，width、height 大于 0，x+width 和 y+height 均不超过 1。矩形贴合支持事实的文字或图像区域，不用整页代替局部证据。'
                + '同页不相邻的证据及跨页证据分别列出各自的 page_id 和 rect，只引用本次提供的页面，不使用仅有 page_id 的引用。'
                + '以截图内容为依据，不补充截图以外的信息，不把页号或标识当作正文事实。',
        };
    }
    const instructions = new Set(['用户消息按原文页或章节提供 Markdown 正文。page_id 是原文页或章节的固定引用键，paragraph_id 是该页内的段落编号；这些标识不是正文，不写入事实或起止上下文。'
        + '事实引用的起止上下文必须逐字复制本次提供的 Markdown，包括标点、空白、公式与表格标记，不引用 PDF 提取中间文本或显示页码。'
        + '每个 ref 的 start_context 和 end_context 必须都位于同一个 page_id 内；句子跨页或证据跨章节时，拆成多条 ref，各自在本页内定位。'
        + '所有引用页必须属于本次提供的内容，缺页时暂不写入依赖该页的事实，不拼接不同页的上下文。'
        + '附图同属原文材料；结合图文分析，用正文中的图片标识、图注或相关原文定位引用，不编造原文。']);
    const sections = new Map<string, string[]>();
    for (const paragraph of content.paragraphs) {
        const { section_id } = paragraph.location;
        const section = article.sections[section_id - 1];
        const images = new Set(section.images.map(image => `{{image:${image.id}}}`));
        for (const reference of section.references) {
            if (!paragraph.text.includes(`{{reference:${reference.id}}}`)) { continue; }
            const label = reference.text.replace(/\{\{image:[^{}\s]+\}\}/gu, token => images.has(token) ? '' : token).trim();
            if (label) { instructions.add(`page_id=${JSON.stringify(section.id)} 的链接 {{reference:${reference.id}}} 显示文字：${label}`); }
        }
        const paragraphs = sections.get(section.id) ?? [];
        paragraphs.push(`paragraph_id=${paragraph.location.paragraph_id}\n${paragraph.text}`);
        sections.set(section.id, paragraphs);
    }
    const input = [...sections].map(([page_id, paragraphs]) =>
        `page_id=${JSON.stringify(page_id)}\n${paragraphs.join('\n\n')}`).join('\n\n');
    return { input, instructions: [...instructions].join('\n') };
}
