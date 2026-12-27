import type { ArticleImage, ArticleSection } from '../article';
import { PdfMathBlocks } from './pdf-math';
import { PdfHeadingBlocks } from './pdf-heading';
import { PdfTableBlocks } from './pdf-table';
import { MarkdownParser, type MarkdownElement } from '../../viewer/markdown/markdown';
import { ArticleMarkdown } from '../../viewer/reader/article-markdown';
import { PdfTableMarkdown } from './table-markdown';

export type PdfMarkdownPart = { start: number; end: number } & (
    { type: 'markdown'; elements: MarkdownElement[] }
    | { type: 'image'; image: ArticleImage }
);

/** Reconstruct Markdown blocks once while importing the PDF. */
export function PdfMarkdownParts(section: ArticleSection, document_sections: readonly ArticleSection[]): PdfMarkdownPart[] {
    const tables = PdfTableBlocks(section);
    const events: PdfMarkdownPart[] = PdfMathBlocks(section).filter(block =>
        !tables.some(table => table.start < block.end && table.end > block.start))
        .map(block => {
            const elements = MarkdownParser(block.markdown);
            const mark = (elements: readonly MarkdownElement[]): void => {
                for (const element of elements) {
                    element.source_ranges = [{ start: block.start, end: block.end }];
                    mark(element.childs);
                }
            };
            mark(elements);
            return { type: 'markdown', start: block.start, end: block.end, elements };
        });
    events.push(...tables.map(table => ({ type: 'markdown' as const, start: table.start, end: table.end,
        elements: [PdfTableMarkdown(section, table)] })));
    for (const heading of PdfHeadingBlocks(section, document_sections)) {
        if (events.some(event => event.start < heading.end && event.end > heading.start)) { continue; }
        const elements = ArticleMarkdown({ ...section, content: section.content.slice(heading.start, heading.end) }, { soft_line_breaks: true });
        const offset = (nodes: readonly MarkdownElement[]): void => {
            for (const node of nodes) {
                node.source_ranges = node.source_ranges.map(range => ({ start: range.start + heading.start, end: range.end + heading.start }));
                offset(node.childs);
            }
        };
        offset(elements);
        for (const element of elements) { if (element.type === 'paragraph') { element.type = `H${heading.level}`; } }
        events.push({ type: 'markdown', start: heading.start, end: heading.end, elements });
    }
    for (const match of section.content.matchAll(/\{\{image:([^{}\s]+)\}\}/gu)) {
        const image = section.images.find(image => image.id === match[1]);
        if (image) { events.push({ type: 'image', image,
            start: match.index, end: match.index + match[0].length }); }
    }
    const parts: PdfMarkdownPart[] = [];
    const text = (from: number, until: number): void => {
        if (from >= until) { return; }
        const elements = ArticleMarkdown({ ...section, content: section.content.slice(from, until) }, { soft_line_breaks: true });
        const offset = (elements: readonly MarkdownElement[]): void => {
            for (const element of elements) {
                element.source_ranges = element.source_ranges.map(range => ({ start: range.start + from, end: range.end + from }));
                offset(element.childs);
            }
        };
        offset(elements);
        parts.push({ type: 'markdown', start: from, end: until, elements });
    };
    let cursor = 0;
    for (const event of events.sort((a, b) => a.start - b.start)) {
        text(cursor, event.start);
        parts.push(event);
        cursor = event.end;
    }
    text(cursor, section.content.length);
    return parts;
}
