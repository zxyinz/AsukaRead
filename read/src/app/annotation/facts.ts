import type { ArticleSection } from '../article/article';
import { GetParagraphs } from './location';
import { FactOperation, type AnnotationGraph, type Triple, type SourceReference } from './schema/schema';
import type { TextPosition } from './type/types';

/** Markdown 用起止上下文定位；PDF 支持整页或矩形区域引用。 */
export function LocateReference(reference: SourceReference, sections: readonly ArticleSection[]) {
    if (!reference || typeof reference.page_id !== 'string') { return undefined; }
    const section_index = sections.findIndex(section => section.id === reference.page_id);
    const section = sections[section_index];
    if (!section) { return undefined; }
    if (reference.rect !== undefined) {
        const rect = reference.rect;
        if (!section.pdf || !rect || reference.start_context !== undefined || reference.end_context !== undefined
            || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
            || rect.x < 0 || rect.y < 0 || rect.width <= 0 || rect.height <= 0
            || rect.x + rect.width > 1 || rect.y + rect.height > 1) { return undefined; }
        const spans = section.pdf.source_spans.filter(span => span.rects.some(area =>
            area.x < rect.x + rect.width && rect.x < area.x + area.width
            && area.y < rect.y + rect.height && rect.y < area.y + area.height));
        // Image-only areas have no text offsets, so use the page as their reading boundary.
        const start = spans.length ? Math.min(...spans.map(span => span.start)) : 0;
        const end = spans.length ? Math.max(...spans.map(span => span.end)) : section.content.length;
        const paragraphs = GetParagraphs(section);
        return { section_index, start, end, rect,
            start_location: { section_id: section_index + 1,
                paragraph_id: paragraphs.find(paragraph => paragraph.end > start)?.paragraph_id ?? 1 },
            end_location: { section_id: section_index + 1,
                paragraph_id: paragraphs.filter(paragraph => paragraph.start < end).at(-1)?.paragraph_id ?? 1 } };
    }
    if (reference.start_context === undefined && reference.end_context === undefined && section.pdf) {
        const paragraphs = GetParagraphs(section);
        return { section_index, start: 0, end: section.content.length,
            start_location: { section_id: section_index + 1, paragraph_id: paragraphs[0]?.paragraph_id ?? 1 },
            end_location: { section_id: section_index + 1, paragraph_id: paragraphs.at(-1)?.paragraph_id ?? 1 } };
    }
    if (typeof reference.start_context !== 'string' || !reference.start_context
        || typeof reference.end_context !== 'string' || !reference.end_context) { return undefined; }
    let start = -1;
    let end = -1;
    for (let candidate = section.content.indexOf(reference.start_context); candidate !== -1;
        candidate = section.content.indexOf(reference.start_context, candidate + 1)) {
        const minimum_end_start = Math.max(candidate, candidate + reference.start_context.length - reference.end_context.length);
        const end_start = section.content.indexOf(reference.end_context, minimum_end_start);
        if (end_start === -1) { continue; }
        if (start !== -1) { return undefined; }
        const has_another_end = section.content.indexOf(reference.end_context, end_start + 1) !== -1;
        if (has_another_end) { return undefined; }
        start = candidate;
        end = end_start + reference.end_context.length;
    }
    if (start === -1) { return undefined; }
    const paragraphs = GetParagraphs(section);
    const first = paragraphs.find(paragraph => paragraph.start <= start && start < paragraph.end);
    const last = paragraphs.find(paragraph => paragraph.start < end && end <= paragraph.end);
    if (!first || !last) { return undefined; }
    return { section_index, start, end,
        start_location: { section_id: section_index + 1, paragraph_id: first.paragraph_id },
        end_location: { section_id: section_index + 1, paragraph_id: last.paragraph_id } };
}

/** 返回最后一处必要证据的位置。 */
export function LastReferencePosition(references: readonly SourceReference[], sections: readonly ArticleSection[]) {
    let latest = LocateReference(references[0], sections)!;
    for (let index = 1; index < references.length; index++) {
        const source = LocateReference(references[index], sections)!;
        const is_later = source.section_index > latest.section_index
            || source.section_index === latest.section_index && source.end > latest.end;
        if (is_later) { latest = source; }
    }
    return latest;
}

/** 插件展示锚点独立于原文证据，系统文章身份记录也使用此位置。 */
export function FactPosition(triple: Triple, sections: readonly ArticleSection[]) {
    const position = triple.metadata.position;
    if (!position) { return LastReferencePosition(triple.metadata.ref, sections); }
    const section_index = sections.findIndex(section => section.id === position.section_id);
    const section = sections[section_index];
    const paragraph_id = GetParagraphs(section).find(paragraph => paragraph.end > position.offset)?.paragraph_id ?? 1;
    const location = { section_id: section_index + 1, paragraph_id };
    return { section_index, start: position.offset, end: position.offset,
        start_location: location, end_location: location };
}

/** 用主语、谓词和宾语识别同一条事实。 */
export function TripleKey(triple: Triple): string {
    return JSON.stringify([triple.subject, triple.predicate, triple.object]);
}

/** 按三元组内容应用新增和撤销。 */
export function ApplyTriple(facts: Map<string, Triple>, triple: Triple): void {
    const key = TripleKey(triple);
    const operation = triple.metadata.op;
    if (operation === FactOperation.REMOVE) {
        facts.delete(key);
    }
    else { facts.set(key, triple); }
}

/** 按原文证据位置还原有效事实，保留每条事实最后生效的版本。 */
export function ReadActiveFacts(graph: AnnotationGraph, sections: readonly ArticleSection[], position?: TextPosition): Triple[] {
    const positions = new Map<Triple, ReturnType<typeof LastReferencePosition>>();
    for (const triple of graph.triples) {
        positions.set(triple, FactPosition(triple, sections));
    }
    const triples = [...graph.triples].sort((left, right) => {
        const a = positions.get(left)!, b = positions.get(right)!;
        return a.section_index - b.section_index || a.end - b.end;
    });
    const section_index = position ? sections.findIndex(section => section.id === position.section_id) : sections.length;
    const boundary = position?.offset ?? Infinity;
    const facts = new Map<string, Triple>();
    for (const change of triples) {
        const source = positions.get(change)!;
        if (source.section_index > section_index || source.section_index === section_index && source.end > boundary) { continue; }
        ApplyTriple(facts, change);
    }
    return [...facts.values()];
}
