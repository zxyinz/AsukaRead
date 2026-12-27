import { GenerateUUID } from '../../common/uuid';
import type { ParsedPdf, PdfPage, PdfTextLine, PdfTextRun, PdfRect, PdfLink } from './type';
import type { Article, ArticleSection, ArticleSourceSpan, ArticlePdfLayoutBlock } from '../article';
import { ArticleSectionType } from '../article';
import { NormalizeDecorations } from '../article-decoration';
import { PdfMarkdownParts } from './markdown';
import { PdfLayoutBlocks } from './pdf-layout';
import { MarkdownElement, ToMarkdown } from '../../viewer/markdown/markdown';

function Label(value: string | undefined): string {
    return (value ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').replace(/\s+/gu, ' ').trim();
}

/** PDF text is literal material; Markdown punctuation in it must remain visible text. */
function MarkdownText(text: string): string {
    return text.replace(/\r\n?/gu, '\n').replace(/[\\`*_{}\[\]()#+\-.!|~=$<>]/gu, '\\$&');
}

function LineText(line: PdfTextLine): string { return line.runs.map(run => run.text).join('').trim(); }

function MarginKey(line: PdfTextLine): string {
    const text = LineText(line).toLowerCase().replace(/\s+/gu, ' ');
    if (/^(?:page\s*)?\d+\s*(?:\/\s*\d+)?$/u.test(text)) { return '#'; }
    return text.replace(/\bpage\s+\d+\s*(?:\/\s*\d+)?\s*$/u, 'page #');
}

/** Only repeated, small text at the same page margin is removed from the body. */
function RepeatedMargins(pages: PdfPage[]): Set<string> {
    const occurrences = new Map<string, Set<number>>();
    for (const page of pages) {
        const sizes = page.lines.flatMap(line => line.runs.map(run => run.font_size)).sort((a, b) => a - b);
        const median = sizes[Math.floor(sizes.length / 2)] ?? 12;
        for (const line of page.lines) {
            const zone = line.rect.y < 0.08 ? 'header' : line.rect.y > 0.92 ? 'footer' : undefined;
            if (!zone || !LineText(line) || line.runs.some(run => run.font_size > median * 1.2)) { continue; }
            const key = `${zone}:${Math.round(line.rect.y * 25)}:${MarginKey(line)}`;
            const seen = occurrences.get(key) ?? new Set<number>();
            seen.add(page.page_number);
            occurrences.set(key, seen);
        }
    }
    const threshold = Math.max(2, Math.ceil(pages.length * 0.5));
    return new Set([...occurrences].filter(([, seen]) => seen.size >= threshold).map(([key]) => key));
}

function MarginTarget(line: PdfTextLine, repeated: Set<string>): 'header' | 'footer' | undefined {
    const zone = line.rect.y < 0.08 ? 'header' : line.rect.y > 0.92 ? 'footer' : undefined;
    return zone && repeated.has(`${zone}:${Math.round(line.rect.y * 25)}:${MarginKey(line)}`) ? zone : undefined;
}

function Overlap(a: PdfRect, b: PdfRect): number {
    return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
        * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

interface RunPart { text: string; rect: PdfRect; link?: PdfLink; }

function LinkedParts(run: PdfTextRun, links: PdfLink[]): RunPart[] {
    const linked = links.filter(link => Overlap(run.rect, link.rect)
        > Math.min(run.rect.width * run.rect.height, link.rect.width * link.rect.height) * 0.15)
        .sort((a, b) => a.rect.x - b.rect.x);
    if (!linked.length || run.rect.width <= 0 || !run.text) { return [{ text: run.text, rect: run.rect }]; }
    const parts: RunPart[] = [];
    let offset = 0;
    const append = (start: number, end: number, link?: PdfLink): void => {
        if (start >= end) { return; }
        parts.push({ text: run.text.slice(start, end),
            rect: { ...run.rect, x: run.rect.x + run.rect.width * start / run.text.length,
                width: run.rect.width * (end - start) / run.text.length }, ...(link ? { link } : {}) });
    };
    for (const link of linked) {
        let start = Math.max(offset, Math.round((link.rect.x - run.rect.x) / run.rect.width * run.text.length));
        let end = Math.min(run.text.length, Math.round((link.rect.x + link.rect.width - run.rect.x) / run.rect.width * run.text.length));
        start = Math.min(run.text.length, start);
        end = Math.max(start, end);
        // Geometry may estimate a UTF-16 position between the two halves of an emoji.
        if (start > 0 && /[\uDC00-\uDFFF]/u.test(run.text[start] ?? '')) { start--; }
        if (end < run.text.length && /[\uDC00-\uDFFF]/u.test(run.text[end] ?? '')) { end++; }
        start = Math.max(offset, start);
        append(offset, start);
        append(start, end, link);
        offset = end;
    }
    append(offset, run.text.length);
    return parts;
}

function ConvertRegion(page: PdfPage): ArticleSection {
    const pdf = { page: { page_number: page.page_number, width: page.width, height: page.height },
        source_spans: [] as ArticleSourceSpan[], layout_blocks: [] as ArticlePdfLayoutBlock[] };
    const section: ArticleSection = {
        id: `page-${page.page_number}`, type: ArticleSectionType.PAGE, title: `Page ${page.page_number}`,
        content: '', header: '', footer: '', other: [], decorations: [], images: [], references: [], pdf,
    };
    const append = (text: string, rect: PdfRect, style?: PdfTextRun): void => {
        const start = section.content.length;
        section.content += text;
        if (!text) { return; }
        if (rect.width > 0 && rect.height > 0) {
            pdf.source_spans.push({ start, end: start + text.length, page_number: page.page_number, rects: [{ ...rect }] });
        }
        if (style && style.font_size > 0) { section.decorations.push({ start, end: start + text.length,
            style: { font_size: style.font_size, font_unit: 'pt', ...(style.bold ? { bold: true } : {}), ...(style.italic ? { italic: true } : {}) } }); }
    };
    const lines = page.lines;
    const images = [...page.images];
    const captions = new Map<string, string>();
    let last_body: PdfTextLine | undefined;
    const addImage = (image: typeof images[number]): void => {
        if (image.rect.width <= 0 || image.rect.height <= 0) { return; }
        if (section.content && !section.content.endsWith('\n\n')) { section.content += '\n\n'; }
        section.images.push({ id: image.id, alt: `PDF image on page ${page.page_number}`,
            url: image.url, ...(captions.has(image.id) ? { caption: captions.get(image.id) } : {}) });
        append(`{{image:${image.id}}}`, image.rect);
        section.content += '\n\n';
    };
    for (const line of lines) {
        const text = LineText(line);
        if (/^(?:fig(?:ure)?\.?|table|图|表)\s*\d+/iu.test(text)) {
            const image = page.images.find(image => line.rect.y >= image.rect.y + image.rect.height
                && line.rect.y - image.rect.y - image.rect.height < 0.05);
            if (image) {
                captions.set(image.id, text);
                const existing = section.images.find(value => value.id === image.id);
                if (existing) { existing.caption = text; }
            }
        }
        for (const image of images.filter(image => image.rect.y < line.rect.y)) {
            addImage(image);
            images.splice(images.indexOf(image), 1);
        }
        if (section.content && !section.content.endsWith('\n')) {
            const paragraph = last_body
                && line.rect.y - last_body.rect.y - last_body.rect.height > Math.max(line.rect.height, last_body.rect.height) * 0.8;
            section.content += paragraph ? '\n\n' : '\n';
        }
        for (const run of line.runs) {
            for (const part of LinkedParts(run, page.links)) {
                if (!part.link) { append(MarkdownText(part.text), part.rect, run); }
                else {
                    const id = `pdf-page-${page.page_number}-reference-${section.references.length + 1}`;
                    section.references.push({ id, text: MarkdownText(part.text),
                        ...(part.link.url !== undefined ? { url: part.link.url } : { target: { page_number: part.link.page_number } }),
                        ...(part.link.title ? { title: part.link.title } : {}) });
                    append(`{{reference:${id}}}`, part.rect, run);
                }
            }
        }
        last_body = line;
    }
    for (const image of images) addImage(image);
    for (const [index, link] of page.links.entries()) {
        const matched = section.references.some(reference => reference.url === link.url && reference.target?.page_number === link.page_number);
        if (!matched) {
            const id = `pdf-page-${page.page_number}-annotation-${index + 1}`;
            section.references.push({ id, text: link.title || link.url || `Page ${link.page_number}`,
                ...(link.url !== undefined ? { url: link.url } : { target: { page_number: link.page_number } }) });
            if (section.content && !section.content.endsWith('\n')) { section.content += '\n'; }
            append(`{{reference:${id}}}`, link.rect);
        }
    }
    section.decorations = NormalizeDecorations(section.decorations);
    return section;
}

/** Retain the original PDF for rendering while exposing structured content for analysis. */
export function PdfToArticle(pdf: ParsedPdf, file_name: string, source: ArrayBuffer): Article {
    const name = Label(pdf.title) || Label(file_name.split(/[\\/]/u).pop()?.replace(/\.pdf$/iu, '')) || 'Imported PDF';
    const author = Label(pdf.author);
    const repeated = RepeatedMargins(pdf.pages);
    const id = GenerateUUID('article');
    const pages = pdf.pages.map(page => {
        const layout = PdfLayoutBlocks({ ...page, lines: page.lines.filter(line => !MarginTarget(line, repeated)) });
        // Give each link to one layout region, including links on image-only pages.
        const links = layout.map(() => [] as PdfLink[]);
        for (const link of page.links) {
            let owner = -1, overlap = 0;
            for (const [index, block] of layout.entries()) {
                const score = Overlap(block.rect, link.rect);
                if (score > overlap) { owner = index; overlap = score; }
            }
            if (owner >= 0) { links[owner].push(link); }
        }
        return { page, blocks: layout.map((block, index) => ({ ...block,
            section: ConvertRegion({ ...page, lines: block.lines, images: block.images, links: links[index] }),
        })) };
    });
    const document_sections = pages.flatMap(page => page.blocks.map(block => block.section));
    const sections = pages.map(({ page, blocks }): ArticleSection => {
        let content = '';
        const source_spans: ArticleSourceSpan[] = [];
        const layout_blocks: ArticlePdfLayoutBlock[] = [];
        for (const block of blocks) {
            const section = block.section;
            let markdown = '';
            const spans: ArticleSourceSpan[] = [];
            for (const part of PdfMarkdownParts(section, document_sections)) {
                const elements = part.type === 'image'
                    ? [new MarkdownElement('image', part.image.alt, [], { source: `image:${part.image.id}`, alternative: part.image.alt })]
                    : part.elements;
                for (const element of elements) {
                    const text = ToMarkdown([element]);
                    if (!text.trim()) { continue; }
                    if (markdown) { markdown += '\n\n'; }
                    const start = markdown.length;
                    markdown += text;
                    const from = element.source_ranges[0]?.start ?? part.start;
                    const until = element.source_ranges.at(-1)?.end ?? part.end;
                    const rects = section.pdf!.source_spans.filter(span => span.start < until && span.end > from).flatMap(span => span.rects);
                    if (rects.length) { spans.push({ start, end: markdown.length, page_number: page.page_number, rects }); }
                }
            }
            if (!markdown) { continue; }
            if (content) { content += '\n\n'; }
            const start = content.length;
            content += markdown;
            source_spans.push(...spans.map(span => ({ ...span, start: span.start + start, end: span.end + start })));
            layout_blocks.push({ start, end: content.length, rect: block.rect, font_size: block.font_size });
        }
        return {
            id: `page-${page.page_number}`, type: ArticleSectionType.PAGE, title: `Page ${page.page_number}`,
            content, decorations: [], references: [], other: [],
            header: page.lines.filter(line => MarginTarget(line, repeated) === 'header').map(LineText).join('\n'),
            footer: page.lines.filter(line => MarginTarget(line, repeated) === 'footer').map(LineText).join('\n'),
            images: blocks.flatMap(block => block.section.images),
            pdf: { page: { page_number: page.page_number, width: page.width, height: page.height }, source_spans, layout_blocks },
        };
    });
    const image_rich_pages = sections.filter(section => section.images.length > 2).length;
    return {
        id, name, format: 'pdf',
        is_image_heavy: image_rich_pages * 10 > sections.length * 3,
        ...(pdf.cover_url ? { cover: { id: `${id}-cover`, alt: name, url: pdf.cover_url } } : {}),
        ...(author ? { author } : {}), pdf: source,
        sections,
    };
}
