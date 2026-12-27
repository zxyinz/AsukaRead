import type { Article, ArticleSection } from '../../article/article';
import type { MarkdownElement } from '../markdown/markdown';
import { ArticleBodyElements, ArticleMarkdown } from './article-markdown';

const fragment_characters = 4_096;
const element_cache_size = 24;

export interface ReadingFragment {
    id: string;
    section: ArticleSection;
    /** Index of the original article section, unaffected by fragmentation. */
    index: number;
    /** Half-open UTF-16 offsets into section.content. */
    start: number;
    end: number;
    first: boolean;
    /** Synthetic Markdown delimiters retain formatting across a large block. */
    prefix?: string;
    suffix?: string;
    /** Continue ordered-list numbering when a large list spans render fragments. */
    ordered_start?: number;
}

interface SourceSlice { start: number; end: number; prefix?: string; suffix?: string; ordered_start?: number; }
interface SourceLine { start: number; end: number; next: number; text: string; }

function Lines(content: string): SourceLine[] {
    const lines: SourceLine[] = [];
    let start = 0;
    for (const match of content.matchAll(/\r\n?|\n/gu)) {
        lines.push({ start, end: match.index, next: match.index + match[0].length, text: content.slice(start, match.index) });
        start = match.index + match[0].length;
    }
    if (start < content.length || !lines.length) { lines.push({ start, end: content.length, next: content.length, text: content.slice(start) }); }
    return lines;
}

function Cut(content: string, start: number, end: number): number {
    let cut = Math.min(end, start + fragment_characters);
    if (cut < end) {
        const minimum = start + Math.floor(fragment_characters * 0.7);
        for (let cursor = cut; cursor > minimum; cursor--) {
            if (/\s/u.test(content[cursor - 1])) { cut = cursor; break; }
        }
        // Resource tokens must remain whole when source text is virtualized.
        const token_start = content.lastIndexOf('{{', cut - 1);
        const token_end = token_start >= start ? content.indexOf('}}', token_start + 2) : -1;
        if (token_start >= start && token_start < cut && token_end >= cut
            && /^\{\{(?:image|reference):[^{}\s]+\}\}$/u.test(content.slice(token_start, token_end + 2))) {
            cut = token_start > start ? token_start : Math.min(end, token_end + 2);
        }
        // Never divide an escaped punctuation mark, a CRLF pair or a UTF-16 surrogate pair.
        let slashes = 0;
        for (let at = cut - 1; at >= start && content[at] === '\\'; at--) { slashes++; }
        if (slashes % 2 && cut < end) { cut++; }
        if (content[cut - 1] === '\r' && content[cut] === '\n') { cut--; }
        if (/[\uD800-\uDBFF]/u.test(content[cut - 1]) && /[\uDC00-\uDFFF]/u.test(content[cut])) { cut--; }
    }
    return cut;
}

function PlainSlices(content: string, start: number, end: number, markdown: boolean): SourceSlice[] {
    const slices: SourceSlice[] = [];
    const markers: string[] = [];
    let code = '';
    let math = false;
    while (start < end) {
        const cut = Cut(content, start, end);
        const prefix = markdown ? [...markers, ...(code ? [code] : []), ...(math ? ['$'] : [])].join('') : '';
        if (markdown) {
            for (let cursor = start; cursor < cut; cursor++) {
                const character = content[cursor];
                if (character === '\\') { cursor++; continue; }
                if (character === '`' && !math) {
                    let length = 1;
                    while (cursor + length < cut && content[cursor + length] === '`') { length++; }
                    const marker = '`'.repeat(length);
                    if (!code) { code = marker; } else if (code === marker) { code = ''; }
                    cursor += length - 1;
                    continue;
                }
                if (code) { continue; }
                if (character === '$') { math = !math; continue; }
                if (math) { continue; }
                const pair = content.slice(cursor, cursor + 2);
                const marker = ['**', '__', '~~', '=='].includes(pair) ? pair
                    : character === '*' || character === '_' ? character : '';
                if (!marker) { continue; }
                if (markers.at(-1) === marker) { markers.pop(); }
                else if (content[cursor + marker.length] && !/\s/u.test(content[cursor + marker.length])) { markers.push(marker); }
                cursor += marker.length - 1;
            }
        }
        const suffix = markdown ? [...markers, ...(code ? [code] : []), ...(math ? ['$'] : [])].reverse().join('') : '';
        slices.push({ start, end: cut, ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}) });
        start = cut;
    }
    return slices;
}

function ListSlices(content: string, start: number, end: number): SourceSlice[] | undefined {
    const lines = Lines(content.slice(start, end));
    const opening = lines.find(line => line.text.trim());
    const marker_pattern = /^( {0,3})([-+*]|\d+[.)])[ \t]+(.*)$/u;
    const marker = opening && marker_pattern.exec(opening.text);
    if (!marker) { return undefined; }
    const ordered = /^\d/u.test(marker[2]);
    const first_number = ordered ? Number.parseInt(marker[2], 10) : 0;
    const items: number[] = [];
    let fence: string | undefined;
    for (const line of lines) {
        const match = marker_pattern.exec(line.text);
        const possible_fence = (match?.[3] ?? line.text.trimStart()).match(/^(`{3,}|~{3,})(.*)$/u);
        if (fence) {
            if (possible_fence && possible_fence[1][0] === fence[0] && possible_fence[1].length >= fence.length
                && !possible_fence[2].trim()) { fence = undefined; }
            continue;
        }
        if (match && match[1].length === marker[1].length && /^\d/u.test(match[2]) === ordered) { items.push(start + line.start); }
        if (possible_fence) { fence = possible_fence[1]; }
    }
    if (items.length < 2) { return undefined; }
    const slices: SourceSlice[] = [];
    let group_start = start;
    let group_item = 0;
    for (let item = 1; item <= items.length; item++) {
        const next = items[item] ?? end;
        if (next - group_start <= fragment_characters || item === group_item + 1 && item < items.length) { continue; }
        // End before the item that would overflow, keeping nested blocks with their parent.
        const cut_item = next - group_start > fragment_characters && item > group_item + 1 ? item - 1 : item;
        const cut = items[cut_item] ?? end;
        slices.push({ start: group_start, end: cut, ...(ordered ? { ordered_start: first_number + group_item } : {}) });
        group_start = cut;
        group_item = cut_item;
    }
    if (group_start < end) { slices.push({ start: group_start, end, ...(ordered ? { ordered_start: first_number + group_item } : {}) }); }
    return slices;
}

function TableSlices(content: string, start: number, end: number): SourceSlice[] | undefined {
    const lines = Lines(content.slice(start, end));
    const header_index = lines.findIndex(line => !!line.text.trim());
    const header = lines[header_index];
    const separator = lines[header_index + 1];
    if (!header?.text.includes('|') || !separator || !/^\s*\|?[ \t]*:?-{3,}[-|:\s]*$/u.test(separator.text)) { return undefined; }
    const prefix = content.slice(start + header.start, start + separator.next);
    let row = header_index + 2;
    let group_start = start;
    const slices: SourceSlice[] = [];
    while (row < lines.length && lines[row].text.includes('|') && lines[row].text.trim()) {
        const line = lines[row];
        if (start + line.next - group_start > fragment_characters && start + line.start > group_start
            && (group_start > start || row > header_index + 2)) {
            slices.push({ start: group_start, end: start + line.start, ...(group_start > start ? { prefix } : {}) });
            group_start = start + line.start;
        }
        row++;
    }
    const table_end = lines[row - 1]?.next ?? separator.next;
    if (start + table_end > group_start) {
        slices.push({ start: group_start, end: start + table_end, ...(group_start > start ? { prefix } : {}) });
    }
    if (start + table_end < end) { slices.push(...PlainSlices(content, start + table_end, end, true)); }
    return slices;
}

function PrefixedBlockSlices(content: string, start: number, end: number): SourceSlice[] | undefined {
    const lines = Lines(content.slice(start, end));
    const first = lines.find(line => line.text.trim());
    const quote = first?.text.match(/^([ \t]{0,3}(?:>[ \t]?)+)/u)?.[1];
    const indent = quote ? undefined : first?.text.match(/^( {4}|\t)/u)?.[1];
    if (!quote && !indent) { return undefined; }
    const slices: SourceSlice[] = [];
    let group_start = start;
    let group_end = start;
    const flush = (): void => {
        if (group_end > group_start) { slices.push({ start: group_start, end: group_end }); }
        group_start = group_end;
    };
    for (const line of lines) {
        const from = start + line.start;
        const to = start + line.next;
        const prefix = quote ? line.text.match(/^([ \t]{0,3}(?:>[ \t]?)+)/u)?.[1]
            : line.text.match(/^( {4}|\t)/u)?.[1];
        if (!prefix && line.text.trim()) {
            flush();
            slices.push(...PlainSlices(content, from, end, true));
            return slices;
        }
        if (to - group_start > fragment_characters) { flush(); }
        if (to - from > fragment_characters) {
            const pieces = PlainSlices(content, from, to, !!quote);
            for (const piece of pieces) {
                if (piece.start > from) { piece.prefix = (prefix ?? quote ?? indent ?? '') + (piece.prefix ?? ''); }
                slices.push(piece);
            }
            group_start = group_end = to;
        } else { group_end = to; }
    }
    flush();
    return slices;
}

function MarkdownSlices(content: string): SourceSlice[] {
    const lines = Lines(content);
    const boundaries = new Set([0, content.length]);
    let fence: string | undefined;
    let math = false;
    let list = false;
    const list_marker = /^ {0,3}(?:[-+*]|\d+[.)])[ \t]+/u;
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        if (fence) {
            const closing = /^ {0,3}(`+|~+)[ \t]*$/u.exec(line.text);
            if (closing && closing[1][0] === fence[0] && closing[1].length >= fence.length) {
                fence = undefined;
                boundaries.add(line.next);
            }
            continue;
        }
        if (math) {
            if (line.text.includes('$$')) { math = false; boundaries.add(line.next); }
            continue;
        }
        if (!line.text.trim()) {
            let following = index + 1;
            while (following < lines.length && !lines[following].text.trim()) { following++; }
            const next = lines[following]?.text ?? '';
            const blank_end = lines[following - 1].next;
            // Consume each blank run once; scanning ahead from every blank is quadratic.
            index = following - 1;
            if (/^(?: {4}|\t)/u.test(next) || list && (list_marker.test(next) || /^[ \t]+/u.test(next))) { continue; }
            list = false;
            boundaries.add(blank_end);
            continue;
        }
        if (list && !list_marker.test(line.text) && !/^[ \t]+/u.test(line.text)) {
            list = false;
            boundaries.add(line.start);
        }
        if (list_marker.test(line.text)) { list = true; }
        if (list) { continue; }
        const opening = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/u.exec(line.text);
        if (opening && !(opening[1][0] === '`' && opening[2].includes('`'))) {
            boundaries.add(line.start);
            fence = opening[1];
        } else if (line.text.trimStart().startsWith('$$')) {
            boundaries.add(line.start);
            math = !line.text.trimStart().slice(2).includes('$$');
            if (!math) { boundaries.add(line.next); }
        } else if (/^ {0,3}#{1,6}[ \t]+/u.test(line.text)) {
            boundaries.add(line.start);
            boundaries.add(line.next);
        } else if (line.text.includes('|') && /^\s*\|?[ \t]*:?-{3,}[-|:\s]*$/u.test(lines[index + 1]?.text ?? '')) {
            boundaries.add(line.start);
        }
    }
    const points = [...boundaries].sort((left, right) => left - right);
    const pieces: SourceSlice[] = [];
    for (let index = 1; index < points.length; index++) {
        const start = points[index - 1];
        const end = points[index];
        if (end === start) { continue; }
        const source = content.slice(start, end);
        if (end - start <= fragment_characters) { pieces.push({ start, end }); continue; }
        const opening = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?\n/u.exec(source);
        if (opening) {
            const marker = opening[1];
            let cursor = start;
            while (cursor < end) {
                let cut = Cut(content, cursor, end);
                // Closing delimiters must remain intact in the final piece.
                if (end - cut < marker.length + 3) { cut = end; }
                pieces.push({ start: cursor, end: cut,
                    ...(cursor > start ? { prefix: `${marker}${opening[2]}\n` } : {}),
                    ...(cut < end ? { suffix: `\n${marker}` } : {}),
                });
                cursor = cut;
            }
        } else {
            const table = TableSlices(content, start, end);
            const list = table ? undefined : ListSlices(content, start, end);
            const prefixed = table || list ? undefined : PrefixedBlockSlices(content, start, end);
            if (table || list || prefixed) { pieces.push(...(table ?? list ?? prefixed)!); }
            else if (/^(?:[ \t]*<table>|[ \t]*\$\$| {0,3}(?:[-+*]|\d+[.)])[ \t]+)/u.test(source)) {
                // Individual list items and display formulae retain their block structure.
                pieces.push({ start, end });
            } else { pieces.push(...PlainSlices(content, start, end, true)); }
        }
    }
    const merged: SourceSlice[] = [];
    for (const piece of pieces) {
        const previous = merged.at(-1);
        if (previous && !previous.prefix && !previous.suffix && !piece.prefix && !piece.suffix
            && previous.ordered_start === undefined && piece.ordered_start === undefined
            && piece.end - previous.start <= fragment_characters) { previous.end = piece.end; }
        else { merged.push({ ...piece }); }
    }
    return merged;
}

/** Metadata and a bounded render cache; no chapter is parsed until its fragments enter the viewport. */
export class VirtualArticle {
    readonly fragments: readonly ReadingFragment[];
    private readonly section_ranges = new Map<number, { start: number; end: number }>();
    private readonly source_offsets: number[] = [0];
    private readonly elements = new Map<number, MarkdownElement[]>();
    private heights: number[] = [];
    private tree: number[] = [];
    private width: number;

    constructor(private readonly article: Article, width = 640) {
        this.width = Math.max(80, width);
        const fragments: ReadingFragment[] = [];
        article.sections.forEach((section, index) => {
            const start = fragments.length;
            const slices = article.format === 'text'
                ? PlainSlices(section.content, 0, section.content.length, false) : MarkdownSlices(section.content);
            if (!slices.length) { slices.push({ start: 0, end: 0 }); }
            for (const slice of slices) {
                fragments.push({ ...slice, id: `${section.id}:${slice.start}:${slice.end}`, section, index, first: slice.start === 0 });
                this.source_offsets.push(this.source_offsets.at(-1)! + Math.max(1, slice.end - slice.start));
            }
            this.section_ranges.set(index, { start, end: fragments.length });
        });
        this.fragments = fragments;
        this.ResetHeights();
    }

    get total_height(): number { return this.offset(this.fragments.length); }
    get cached_elements(): number { return this.elements.size; }

    height(index: number): number { return this.heights[index] ?? 0; }

    offset(index: number): number {
        let sum = 0;
        for (let cursor = Math.max(0, Math.min(this.fragments.length, index)); cursor > 0; cursor -= cursor & -cursor) { sum += this.tree[cursor]; }
        return sum;
    }

    Measure(index: number, height: number): boolean {
        if (!this.fragments[index] || !Number.isFinite(height) || height <= 0 || Math.abs(height - this.heights[index]) < 0.5) { return false; }
        const delta = height - this.heights[index];
        this.heights[index] = height;
        for (let cursor = index + 1; cursor < this.tree.length; cursor += cursor & -cursor) { this.tree[cursor] += delta; }
        return true;
    }

    SetWidth(width: number): boolean {
        if (!Number.isFinite(width) || width < 80 || Math.abs(width - this.width) < 1) { return false; }
        this.width = width;
        this.ResetHeights();
        return true;
    }

    IndexAt(offset: number): number {
        if (!this.fragments.length) { return -1; }
        let index = 0;
        let sum = 0;
        let bit = 1;
        while (bit * 2 < this.tree.length) { bit *= 2; }
        for (; bit; bit >>= 1) {
            const next = index + bit;
            if (next < this.tree.length && sum + this.tree[next] <= Math.max(0, offset)) {
                index = next;
                sum += this.tree[next];
            }
        }
        return Math.min(index, this.fragments.length - 1);
    }

    /** Global coordinates, optionally restricted to one original page/chapter. End is exclusive. */
    Window(top: number, height: number, section_index?: number): { start: number; end: number } {
        const bounds = section_index === undefined ? { start: 0, end: this.fragments.length } : this.section_ranges.get(section_index);
        if (!bounds || bounds.start === bounds.end) { return { start: 0, end: 0 }; }
        const first = Math.max(bounds.start, Math.min(bounds.end - 1, this.IndexAt(top)));
        const last = Math.max(first, Math.min(bounds.end - 1, this.IndexAt(top + Math.max(1, height))));
        return { start: Math.max(bounds.start, first - 1), end: Math.min(bounds.end, last + 2) };
    }

    Locate(progress: number): { index: number; fraction: number } {
        if (!this.fragments.length) { return { index: -1, fraction: 0 }; }
        const target = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0)) * this.source_offsets.at(-1)!;
        let low = 0;
        let high = this.fragments.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (this.source_offsets[middle + 1] <= target) { low = middle + 1; } else { high = middle; }
        }
        const index = Math.min(low, this.fragments.length - 1);
        return { index, fraction: (target - this.source_offsets[index]) / (this.source_offsets[index + 1] - this.source_offsets[index]) };
    }

    ProgressAt(index: number, fraction: number): number {
        if (!this.fragments[index]) { return 0; }
        return (this.source_offsets[index] + (this.source_offsets[index + 1] - this.source_offsets[index])
            * Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0))) / this.source_offsets.at(-1)!;
    }

    FragmentAt(section_id: string, offset = 0): number {
        return this.fragments.findIndex(fragment => fragment.section.id === section_id
            && (offset < fragment.end || offset === fragment.end && fragment.end === fragment.section.content.length) && offset >= fragment.start);
    }

    Elements(index: number): MarkdownElement[] {
        const fragment = this.fragments[index];
        if (!fragment || this.article.format === 'text') { return []; }
        const cached = this.elements.get(index);
        if (cached) {
            this.elements.delete(index);
            this.elements.set(index, cached);
            return cached;
        }
        const prefix = fragment.prefix ?? '';
        const content = prefix + fragment.section.content.slice(fragment.start, fragment.end) + (fragment.suffix ?? '');
        const parsed = ArticleMarkdown({ ...fragment.section, content });
        if (fragment.ordered_start !== undefined) {
            const list = parsed.find(element => element.type === 'ordered_list');
            if (list) { list.attributes.start = fragment.ordered_start; }
        }
        const elements = fragment.first ? ArticleBodyElements(this.article.format, parsed, fragment.section.title) : parsed;
        const shift = (element: MarkdownElement): void => {
            element.source_ranges = element.source_ranges.map(range => ({
                start: Math.max(fragment.start, range.start - prefix.length + fragment.start),
                end: Math.min(fragment.end, range.end - prefix.length + fragment.start),
            })).filter(range => range.end > range.start);
            for (const child of element.childs) { shift(child); }
        };
        for (const element of elements) { shift(element); }
        this.elements.set(index, elements);
        if (this.elements.size > element_cache_size) { this.elements.delete(this.elements.keys().next().value!); }
        return elements;
    }

    private ResetHeights(): void {
        const columns = Math.max(8, Math.floor(this.width / 8.5));
        this.heights = this.fragments.map(fragment => {
            const source = fragment.section.content.slice(fragment.start, fragment.end);
            let lines = 0;
            for (const line of source.split(/\r\n?|\n/u)) { lines += Math.max(1, Math.ceil(line.length / columns)); }
            const images = source.match(/\{\{image:/gu)?.length ?? 0;
            return Math.max(48, lines * 32 + images * 240 + (fragment.first ? 96 : 0));
        });
        this.tree = [0, ...this.heights];
        for (let index = 1; index < this.tree.length; index++) {
            const parent = index + (index & -index);
            if (parent < this.tree.length) { this.tree[parent] += this.tree[index]; }
        }
    }
}
