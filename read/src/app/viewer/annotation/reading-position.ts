import type { ArticleSection } from '../../article/article';

export interface ReadingPosition {
    section_id: string;
    /** UTF-16 offset into the section's original content. */
    offset: number;
}

const source_selector = '[data-source-start][data-source-end]';

/** The reading boundary follows a line one-third down the visible reading viewport. */
export function ReadArticlePosition(viewport: HTMLElement, rendered_sections: readonly HTMLElement[], sections: readonly ArticleSection[]): ReadingPosition | undefined {
    if (viewport.clientHeight <= 0 || !sections.length) { return undefined; }
    const boundary = viewport.getBoundingClientRect().top + viewport.clientHeight / 3;
    const sections_by_id = new Map(sections.map(section => [section.id, section]));
    let position: ReadingPosition = { section_id: sections[0].id, offset: 0 };
    let measured_section = false;
    for (const element of rendered_sections) {
        const section = sections_by_id.get(element.dataset['sectionUuid'] ?? '');
        if (!section) { continue; }
        const rect = element.getBoundingClientRect();
        if (!Measured(rect)) { continue; }
        const start = SourceOffset(element.dataset['sourceStart'], 0, section.content.length);
        const end = Math.max(start, SourceOffset(element.dataset['sourceEnd'], section.content.length, section.content.length));
        if (!measured_section) {
            // A virtual window can begin in the middle of a chapter or later in the document.
            position = { section_id: section.id, offset: start };
            measured_section = true;
        }
        if (rect.top > boundary) { return position; }
        if (rect.bottom <= boundary) {
            position = { section_id: section.id, offset: end };
            continue;
        }
        const paper = element.querySelector<HTMLElement>('.pdf-paper');
        const offset = paper && section.pdf
            ? ReadPdfOffset(paper, section, boundary) : ReadTextOffset(element, section.content, boundary, start, end);
        return { section_id: section.id, offset: Math.max(start, Math.min(end, offset)) };
    }
    return position;
}

function ReadPdfOffset(paper: HTMLElement, section: ArticleSection, boundary: number): number {
    const rect = paper.getBoundingClientRect();
    if (!Measured(rect) || boundary <= rect.top) { return 0; }
    if (boundary >= rect.bottom) { return section.content.length; }
    const crop_y = FiniteNumber(paper.dataset['cropY'], 0);
    const crop_height = FiniteNumber(paper.dataset['cropHeight'], 1);
    const page_y = crop_y + (boundary - rect.top) / rect.height * crop_height;
    let offset = 0;
    const spans = [...(section.pdf?.source_spans ?? [])].sort((left, right) => left.start - right.start);
    for (const span of spans) {
        if (span.page_number !== section.pdf?.page.page_number) { continue; }
        // A source span may cover a complete run or image. Reveal it only after every source rectangle.
        if (!span.rects.length || !span.rects.every(box => box.height >= 0 && box.y + box.height <= page_y)) {
            return Math.min(section.content.length, Math.max(offset, span.start));
        }
        offset = Math.max(offset, span.end);
    }
    return Math.min(section.content.length, offset);
}

function ReadTextOffset(section: HTMLElement, content: string, boundary: number, source_start: number, source_end: number): number {
    const nodes = Array.from(section.querySelectorAll<HTMLElement>(source_selector)).filter(node => !node.closest('article-task-cards'));
    const plain = section.querySelector<HTMLElement>('.plain-text-content');
    if (plain && !plain.matches(source_selector)) {
        // Literal text has a direct one-to-one source mapping, including wrapped lines.
        return ReadMappedOffset(plain, source_start, source_end, content, boundary);
    }
    const leaves = nodes.filter(node => !node.querySelector(source_selector));
    let offset = source_start;
    for (const node of leaves) {
        const start = Number(node.dataset['sourceStart']);
        const end = Number(node.dataset['sourceEnd']);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < source_start || end < start || end > source_end) { continue; }
        const read = ReadMappedOffset(node, start, end, content, boundary);
        if (read < end) { return Math.max(offset, read); }
        offset = Math.max(offset, end);
    }
    return offset;
}

function ReadMappedOffset(element: HTMLElement, start: number, end: number, content: string, boundary: number): number {
    const bounds = element.getBoundingClientRect();
    if (!Measured(bounds)) { return start; }
    if (bounds.bottom <= boundary) { return end; }
    if (bounds.top >= boundary) { return start; }
    // Transformed Markdown (e.g. entities or math) is revealed as a unit instead of guessing an offset.
    const text = element.textContent ?? '';
    if (!text || text !== content.slice(start, end) || !FlowsDown(element)) { return start; }
    const range = element.ownerDocument.createRange();
    if (typeof range.getClientRects !== 'function') { return start; }
    const walker = element.ownerDocument.createTreeWalker(element, 4 /* SHOW_TEXT */);
    const nodes: { node: Text; start: number; end: number }[] = [];
    let text_offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text_node = node as Text;
        nodes.push({ node: text_node, start: text_offset, end: text_offset + text_node.length });
        text_offset += text_node.length;
    }
    if (!nodes.length) { return start; }
    const samples = new Map<number, { top: number; bottom: number }>();
    const glyph = (offset: number): { top: number; bottom: number } | undefined => {
        const known = samples.get(offset);
        if (known) { return known; }
        let left = 0;
        let right = nodes.length - 1;
        while (left < right) {
            const middle = (left + right) >>> 1;
            if (nodes[middle].end <= offset) { left = middle + 1; }
            else { right = middle; }
        }
        const node = nodes[left];
        range.setStart(node.node, offset - node.start);
        range.setEnd(node.node, offset - node.start + 1);
        // Measure one candidate glyph, never every line of a potentially million-character prefix.
        const rects = Array.from(range.getClientRects()).filter(Measured);
        if (!rects.length) { return undefined; }
        const result = { top: Math.min(...rects.map(rect => rect.top)), bottom: Math.max(...rects.map(rect => rect.bottom)) };
        for (const [previous_offset, previous] of samples) {
            const earlier = previous_offset < offset ? previous : result;
            const later = previous_offset < offset ? result : previous;
            if (earlier.top > later.top + 0.5 || earlier.bottom > later.bottom + 0.5) { return undefined; }
        }
        samples.set(offset, result);
        return result;
    };
    const first = glyph(0);
    const last = glyph(text.length - 1);
    if (!first || !last) { return start; }
    if (first.bottom > boundary) { return start; }
    if (last.bottom <= boundary) { return end; }
    let low = 0;
    let high = text.length;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        const candidate = glyph(middle - 1);
        if (!candidate) { return start; }
        if (candidate.bottom <= boundary) { low = middle; }
        else { high = middle - 1; }
    }
    // A reference must never end halfway through a surrogate pair.
    if (low > 0 && /[\uDC00-\uDFFF]/u.test(text[low] ?? '')) { low--; }
    return start + low;
}

/** Columns or vertical writing do not have a monotone source-to-vertical-position mapping. */
function FlowsDown(element: HTMLElement): boolean {
    const view = element.ownerDocument.defaultView;
    if (!view) { return false; }
    for (let current: HTMLElement | null = element; current; current = current.parentElement) {
        const style = view.getComputedStyle(current);
        if (Number(style.columnCount) > 1 || style.columnWidth && style.columnWidth !== 'auto'
            || style.writingMode && style.writingMode !== 'horizontal-tb') { return false; }
        if (current.dataset['sectionUuid']) { break; }
    }
    return true;
}

function Measured(rect: DOMRectReadOnly): boolean {
    return Number.isFinite(rect.top) && Number.isFinite(rect.bottom) && rect.height > 0;
}

function FiniteNumber(value: string | undefined, fallback: number): number {
    const number = value === undefined ? fallback : Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function SourceOffset(value: string | undefined, fallback: number, length: number): number {
    const offset = value === undefined ? fallback : Number(value);
    return Number.isSafeInteger(offset) && offset >= 0 && offset <= length ? offset : fallback;
}
