import type { ArticleSection } from '../article';
import type { PdfTableBlock, PdfTableRun } from './pdf-table';
import { MarkdownElement } from '../../viewer/markdown/markdown';
import { ArticleMarkdown } from '../../viewer/reader/article-markdown';

function Source(element: MarkdownElement, runs: readonly PdfTableRun[]): MarkdownElement {
    if (runs.length) { element.source_ranges = [{ start: Math.min(...runs.map(run => run.start)), end: Math.max(...runs.map(run => run.end)) }]; }
    return element;
}

function Inline(section: ArticleSection, runs: readonly PdfTableRun[]): MarkdownElement[] {
    const elements: MarkdownElement[] = [];
    const height = Math.max(...runs.map(run => run.rect.height));
    const normal = runs.filter(run => run.rect.height >= height * 0.85);
    const baseline = normal.reduce((sum, run) => sum + run.rect.y + run.rect.height / 2, 0) / Math.max(1, normal.length);
    let right: number | undefined;
    for (const run of [...runs].sort((a, b) => a.rect.x - b.rect.x)) {
        if (right !== undefined && run.rect.x - right > height * section.pdf!.page.height / section.pdf!.page.width * 0.15) {
            elements.push(new MarkdownElement('text', ' '));
        }
        const parsed = ArticleMarkdown({ ...section, content: section.content.slice(run.start, run.end) }, { soft_line_breaks: true });
        const offset = (nodes: readonly MarkdownElement[]): void => {
            for (const node of nodes) {
                node.source_ranges = node.source_ranges.map(range => ({ start: range.start + run.start, end: range.end + run.start }));
                offset(node.childs);
            }
        };
        offset(parsed);
        const children = parsed.flatMap(node => node.type === 'paragraph' ? node.childs : [node]);
        if (run.rect.height < height * 0.85) {
            const above = run.rect.y + run.rect.height / 2 < baseline;
            elements.push(Source(new MarkdownElement(above ? 'superscript' : 'subscript', '', children), [run]));
        } else { elements.push(...children); }
        right = Math.max(right ?? 0, run.rect.x + run.rect.width);
    }
    return elements;
}

export function PdfTableMarkdown(section: ArticleSection, block: PdfTableBlock): MarkdownElement {
    const children: MarkdownElement[] = [];
    if (block.header_rows) {
        const cells: MarkdownElement[] = [];
        for (let col = 0; col < block.columns; col++) {
            const runs: PdfTableRun[] = [];
            const content: MarkdownElement[] = [];
            for (const row of block.rows.slice(0, block.header_rows)) {
                const cell = row.find(cell => cell.column <= col && col < cell.column + cell.colspan);
                if (!cell) { continue; }
                if (content.length) { content.push(new MarkdownElement('line_break')); }
                content.push(...Inline(section, cell.runs));
                runs.push(...cell.runs);
            }
            cells.push(Source(new MarkdownElement('table_header', '', content), runs));
        }
        children.push(new MarkdownElement('table_head', '', [new MarkdownElement('table_row', '', cells)]));
    }
    const rows: MarkdownElement[] = [];
    for (const row of block.rows.slice(block.header_rows)) {
        const cells: MarkdownElement[] = [];
        for (let col = 0; col < block.columns;) {
            const cell = row.find(cell => cell.column === col);
            if (cell) {
                cells.push(Source(new MarkdownElement('table_cell', '', Inline(section, cell.runs), { colspan: cell.colspan }), cell.runs));
                col += cell.colspan;
            } else { cells.push(new MarkdownElement('table_cell')); col++; }
        }
        rows.push(new MarkdownElement('table_row', '', cells));
    }
    children.push(new MarkdownElement('table_body', '', rows));
    const table = new MarkdownElement('table', '', children);
    table.source_ranges = [{ start: block.start, end: block.end }];
    return table;
}
