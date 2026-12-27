import { HighlightCode } from './highlight';
import type { CodeHighlightToken } from './language/type';

export type MarkdownElementType =
    | 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6'
    | 'text' | 'paragraph' | 'url' | 'image' | 'bold' | 'italic'
    | 'strikethrough' | 'highlight' | 'inline_code' | 'code_block' | 'superscript' | 'subscript'
    | 'inline_math' | 'math_block'
    | 'blockquote' | 'unordered_list' | 'ordered_list' | 'list_item'
    | 'table' | 'table_head' | 'table_body' | 'table_row'
    | 'table_header' | 'table_cell' | 'horizontal_rule' | 'line_break';

export type MarkdownTableAlignment = 'left' | 'center' | 'right' | 'default';

export interface MarkdownAttributes {
    href?: string;
    source?: string;
    alternative?: string;
    language?: string;
    align?: MarkdownTableAlignment;
    start?: number;
    colspan?: number;
}

/** Half-open UTF-16 offsets into the original string supplied to the parser. */
export interface MarkdownSourceRange {
    start: number;
    end: number;
}

export interface MarkdownParserExtension {
    inline(content: string, index: number): { element: MarkdownElement; length: number } | undefined;
}

export interface MarkdownParserOptions {
    extensions?: readonly MarkdownParserExtension[];
    /** Treat source-layout line endings inside paragraphs as spaces. */
    soft_line_breaks?: boolean;
    /** Retain original payload offsets through line-ending and block-prefix transformations. */
    track_source?: boolean;
}

export class MarkdownElement {
    type: MarkdownElementType;
    content: string;
    childs: MarkdownElement[];
    attributes: MarkdownAttributes;
    code_tokens: CodeHighlightToken[] = [];
    /** Payload ranges exclude this node's own delimiters; nested syntax remains in parent ranges. */
    source_ranges: MarkdownSourceRange[] = [];

    constructor(type: MarkdownElementType = 'text', content: string = '', childs: MarkdownElement[] = [], attributes: MarkdownAttributes = {}) {
        this.type = type;
        this.content = content;
        this.childs = childs;
        this.attributes = attributes;

        if (type === 'code_block') {
            this.code_tokens = HighlightCode(content, attributes.language);
        }
    }
}

interface SourceSegment {
    start: number;
    end: number;
    source_start: number;
    source_end: number;
}

interface MarkdownSource {
    text: string;
    segments?: SourceSegment[];
}

interface MarkdownSourceLine {
    content: MarkdownSource;
    ending: MarkdownSource;
}

function Source(text: string, track: boolean): MarkdownSource {
    return { text, segments: track ? (text.length ? [{ start: 0, end: text.length, source_start: 0, source_end: text.length }] : []) : undefined };
}

function SliceSource(source: MarkdownSource, start: number, end = source.text.length): MarkdownSource {
    const text = source.text.slice(start, end);
    if (!source.segments) {
        return { text };
    }
    const segments: SourceSegment[] = [];
    let low = 0;
    let high = source.segments.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (source.segments[middle].end <= start) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    for (let index = low; index < source.segments.length; index++) {
        const segment = source.segments[index];
        if (segment.start >= end) {
            break;
        }
        const from = Math.max(start, segment.start);
        const to = Math.min(end, segment.end);
        if (from >= to) {
            continue;
        }
        const unchanged_length = segment.end - segment.start === segment.source_end - segment.source_start;
        segments.push({ start: from - start, end: to - start,
            source_start: unchanged_length ? segment.source_start + from - segment.start : segment.source_start,
            source_end: unchanged_length ? segment.source_start + to - segment.start : segment.source_end });
    }
    return { text, segments };
}

function JoinSources(sources: readonly MarkdownSource[]): MarkdownSource {
    const text = sources.map(source => source.text).join('');
    if (!sources.some(source => source.segments !== undefined)) {
        return { text };
    }
    const segments: SourceSegment[] = [];
    let offset = 0;
    for (const source of sources) {
        for (const segment of source.segments ?? []) {
            const next = { ...segment, start: segment.start + offset, end: segment.end + offset };
            const previous = segments.at(-1);
            if (previous && previous.end === next.start && previous.source_end === next.source_start
                && previous.end - previous.start === previous.source_end - previous.source_start
                && next.end - next.start === next.source_end - next.source_start) {
                previous.end = next.end;
                previous.source_end = next.source_end;
            } else {
                segments.push(next);
            }
        }
        offset += source.text.length;
    }
    return { text, segments };
}

function ReplaceSourceText(source: MarkdownSource, text: string): MarkdownSource {
    if (!source.segments) {
        return { text };
    }
    return { text, segments: source.segments.length && text.length
        ? [{ start: 0, end: text.length, source_start: source.segments[0].source_start, source_end: source.segments.at(-1)!.source_end }]
        : [] };
}

function TrimSource(source: MarkdownSource): MarkdownSource {
    const start = source.text.length - source.text.trimStart().length;
    return SliceSource(source, start, source.text.trimEnd().length);
}

function MergeRanges(ranges: readonly MarkdownSourceRange[]): MarkdownSourceRange[] {
    const merged: MarkdownSourceRange[] = [];
    for (const range of ranges) {
        const previous = merged.at(-1);
        if (previous && range.start <= previous.end) {
            previous.end = Math.max(previous.end, range.end);
        } else if (range.end > range.start) {
            merged.push({ ...range });
        }
    }
    return merged;
}

function WithSource(element: MarkdownElement, source: MarkdownSource): MarkdownElement {
    element.source_ranges = MergeRanges((source.segments ?? []).map(segment => ({ start: segment.source_start, end: segment.source_end })));
    return element;
}

function WithChildSources(element: MarkdownElement): MarkdownElement {
    element.source_ranges = MergeRanges(element.childs.flatMap(child => child.source_ranges));
    return element;
}

function SplitSourceLines(source: MarkdownSource): MarkdownSourceLine[] {
    const lines: MarkdownSourceLine[] = [];
    const endings = /\r\n?|\n/gu;
    let start = 0;
    for (const match of source.text.matchAll(endings)) {
        lines.push({ content: SliceSource(source, start, match.index),
            ending: ReplaceSourceText(SliceSource(source, match.index, match.index + match[0].length), '\n') });
        start = match.index + match[0].length;
    }
    lines.push({ content: SliceSource(source, start), ending: Source('', source.segments !== undefined) });
    return lines;
}

function JoinSourceLines(lines: readonly MarkdownSourceLine[]): MarkdownSource {
    return JoinSources(lines.flatMap((line, index) => index + 1 < lines.length ? [line.content, line.ending] : [line.content]));
}

function FindClosingMarker(content: string, marker: string, start: number): number {
    let position = start;
    while ((position = content.indexOf(marker, position)) !== -1) {
        let slash_count = 0;
        for (let index = position - 1; index >= 0 && content[index] === '\\'; index--) {
            slash_count++;
        }
        if (slash_count % 2 === 0) {
            return position;
        }
        position += marker.length;
    }
    return -1;
}

/** Formatting delimiters inside literal code/math never close an outer emphasis span. */
function FindClosingFormattingMarker(content: string, marker: string, start: number): number {
    let index = start;
    let nested_single = false;
    while (index < content.length) {
        const character = content[index];
        if (character === '\\') {
            index += 2;
            continue;
        }
        if (character === '`') {
            let length = 1;
            while (content[index + length] === '`') {
                length++;
            }
            const fence = '`'.repeat(length);
            let end = content.indexOf(fence, index + length);
            while (end !== -1 && (content[end - 1] === '`' || content[end + length] === '`')) {
                end = content.indexOf(fence, end + length);
            }
            index = end === -1 ? index + length : end + length;
            continue;
        }
        if (character === '$' && content[index + 1] !== '$') {
            const end = FindClosingMarker(content, '$', index + 1);
            if (end > index + 1) {
                index = end + 1;
                continue;
            }
        }
        if (character === marker[0]) {
            let length = 1;
            while (length < 3 && content[index + length] === character) {
                length++;
            }
            if (marker.length === 1 && length >= 2) {
                const nested_end = FindClosingFormattingMarker(content, character.repeat(2), index + 2);
                if (nested_end !== -1) {
                    index = nested_end + 2;
                    continue;
                }
            }
            if (length >= marker.length) {
                // In **outer *inner*** the first star closes the nested italic span.
                return index + (marker.length === 2 && nested_single && length >= 3 ? 1 : 0);
            }
            if (marker === '**' || marker === '__') {
                nested_single = !nested_single;
            }
            index += length;
            continue;
        }
        index++;
    }
    return -1;
}

export function MarkdownInlineParser(content: string, options: MarkdownParserOptions = {}): MarkdownElement[] {
    return ParseInline(Source(content, options.track_source === true), options);
}

function ParseInline(source: MarkdownSource, options: MarkdownParserOptions): MarkdownElement[] {
    const content = source.text;
    const elements: MarkdownElement[] = [];
    const has_link_target = content.includes('](');
    let text_start = -1;
    let text_end = 0;
    let index = 0;

    function AppendText(start: number, end: number): void {
        if (text_start === -1) {
            text_start = start;
        }
        text_end = end;
    }

    function FlushText(): void {
        if (text_start !== -1) {
            const text = content.slice(text_start, text_end).replace(/\\(.)/gu,
                (match, escaped: string) => '\\`*_{}[]()#+-.!|~=$<>'.includes(escaped) ? escaped : match);
            elements.push(WithSource(new MarkdownElement('text', text), SliceSource(source, text_start, text_end)));
            text_start = -1;
        }
    }

    while (index < content.length) {
        const html = content[index] === '<' ? /^<(sup|sub)>([\s\S]*?)<\/\1>|^<br\s*\/?\s*>/iu.exec(content.slice(index)) : null;
        if (html) {
            FlushText();
            const children = html[1] ? ParseInline(SliceSource(source, index + html[0].indexOf('>') + 1,
                index + html[0].lastIndexOf('</')), options) : [];
            elements.push(WithSource(new MarkdownElement(html[1] ? html[1].toLowerCase() === 'sup' ? 'superscript' : 'subscript'
                : 'line_break', '', children), SliceSource(source, index, index + html[0].length)));
            index += html[0].length;
            continue;
        }
        const character = content[index];

        if (character === '\\' && index + 1 < content.length) {
            const escaped = content[index + 1];
            if ('\\`*_{}[]()#+-.!|~=$<>'.includes(escaped)) {
                AppendText(index, index + 2);
                index += 2;
                continue;
            }
        }

        if (character === '`') {
            let length = 1;
            while (content[index + length] === '`') {
                length++;
            }
            const marker = '`'.repeat(length);
            let end = content.indexOf(marker, index + length);
            while (end !== -1 && (content[end - 1] === '`' || content[end + length] === '`')) {
                end = content.indexOf(marker, end + length);
            }
            if (end === -1) {
                AppendText(index, index + length);
                index += length;
                continue;
            }
            FlushText();
            let code_source = SliceSource(source, index + length, end);
            let code = code_source.text.replace(/\n/gu, ' ');
            // Code spans use one space of padding to separate literal boundary backticks.
            if (code.startsWith(' ') && code.endsWith(' ') && /[^ ]/u.test(code)) {
                code = code.slice(1, -1);
                code_source = SliceSource(code_source, 1, code_source.text.length - 1);
            }
            elements.push(WithSource(new MarkdownElement('inline_code', code), code_source));
            index = end + length;
            continue;
        }

        if (character === '$' && content[index + 1] !== '$') {
            const end = FindClosingMarker(content, '$', index + 1);
            if (end > index + 1) {
                FlushText();
                const math_source = SliceSource(source, index + 1, end);
                elements.push(WithSource(new MarkdownElement('inline_math', math_source.text), math_source));
                index = end + 1;
                continue;
            }
        }

        let extension_length = 0;
        for (const extension of options.extensions ?? []) {
            const result = extension.inline(content, index);
            if (!result) {
                continue;
            }
            FlushText();
            elements.push(WithSource(result.element, SliceSource(source, index, index + result.length)));
            extension_length = result.length;
            break;
        }
        if (extension_length) {
            index += extension_length;
            continue;
        }

        if (has_link_target && character === '!' && content[index + 1] === '[') {
            const label_end = content.indexOf('](', index + 2);
            if (label_end !== -1) {
                const target_end = FindClosingMarker(content, ')', label_end + 2);
                if (target_end !== -1) {
                    FlushText();
                    const label_source = SliceSource(source, index + 2, label_end);
                    const alternative = label_source.text;
                    const source_url = content.slice(label_end + 2, target_end).trim();
                    elements.push(WithSource(new MarkdownElement('image', alternative, [], { source: source_url, alternative }), label_source));
                    index = target_end + 1;
                    continue;
                }
            }
        }

        if (has_link_target && character === '[') {
            const label_end = content.indexOf('](', index + 1);
            if (label_end !== -1) {
                const target_end = FindClosingMarker(content, ')', label_end + 2);
                if (target_end !== -1) {
                    FlushText();
                    const label_source = SliceSource(source, index + 1, label_end);
                    const href = content.slice(label_end + 2, target_end).trim();
                    elements.push(WithSource(new MarkdownElement('url', label_source.text, ParseInline(label_source, options), { href }), label_source));
                    index = target_end + 1;
                    continue;
                }
            }
        }

        const two_characters = content.slice(index, index + 2);
        let type: MarkdownElementType | undefined;
        if (two_characters === '**' || two_characters === '__') {
            type = 'bold';
        }
        if (two_characters === '~~') {
            type = 'strikethrough';
        }
        if (two_characters === '==') {
            type = 'highlight';
        }
        if (type !== undefined) {
            const end = FindClosingFormattingMarker(content, two_characters, index + 2);
            if (end > index + 2) {
                FlushText();
                const inner_source = SliceSource(source, index + 2, end);
                elements.push(WithSource(new MarkdownElement(type, inner_source.text, ParseInline(inner_source, options)), inner_source));
                index = end + 2;
                continue;
            }
        }

        if ((character === '*' || character === '_') && content[index + 1] !== character) {
            const end = FindClosingFormattingMarker(content, character, index + 1);
            if (end > index + 1) {
                FlushText();
                const inner_source = SliceSource(source, index + 1, end);
                elements.push(WithSource(new MarkdownElement('italic', inner_source.text, ParseInline(inner_source, options)), inner_source));
                index = end + 1;
                continue;
            }
        }

        if (character === '\n') {
            FlushText();
            const next_break = content.indexOf('\n', index + 1);
            const next_line = content.slice(index + 1, next_break < 0 ? content.length : next_break);
            const is_list_entry = /^\s*(?:[•●▪◦‣]\s|\[\d+\]\s|\\\[\d+\\\]\s)/u.test(next_line);
            if (options.soft_line_breaks && !is_list_entry) {
                const previous = content[index - 1] ?? '';
                const next = next_line.trimStart()[0] ?? '';
                const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
                const space = previous === '-' || cjk.test(previous) && cjk.test(next) ? '' : ' ';
                elements.push(WithSource(new MarkdownElement('text', space), SliceSource(source, index, index + 1)));
            } else {
                elements.push(WithSource(new MarkdownElement('line_break'), SliceSource(source, index, index + 1)));
            }
            index++;
            continue;
        }

        const text_start = index;
        while (!options.extensions?.length && index < content.length && !'\\`$![*_~=\n<'.includes(content[index])) {
            index++;
        }
        if (index === text_start) {
            index++;
        }
        AppendText(text_start, index);
    }

    FlushText();
    return elements;
}

/** Serialize the same document tree rendered by the reader into canonical Markdown. */
export function ToMarkdown(elements: readonly MarkdownElement[]): string {
    const inline = (nodes: readonly MarkdownElement[]): string => nodes.map(node => {
        const children = (): string => inline(node.childs);
        switch (node.type) {
            case 'text': return node.content.replace(/[\\`*_\[\]#|<>]/gu, '\\$&');
            case 'line_break': return '<br>';
            case 'url': return `[${children()}](${node.attributes.href ?? ''})`;
            case 'image': return `![${node.attributes.alternative ?? node.content}](${node.attributes.source ?? ''})`;
            case 'bold': return `**${children()}**`;
            case 'italic': return `*${children()}*`;
            case 'strikethrough': return `~~${children()}~~`;
            case 'highlight': return `==${children()}==`;
            case 'superscript': return `<sup>${children()}</sup>`;
            case 'subscript': return `<sub>${children()}</sub>`;
            case 'inline_math': return `$${node.content}$`;
            case 'inline_code': return '`' + node.content + '`';
            default: return children();
        }
    }).join('');
    return elements.map(node => {
        if (/^H[1-6]$/u.test(node.type)) { return '#'.repeat(Number(node.type[1])) + ' ' + inline(node.childs); }
        switch (node.type) {
            case 'paragraph': return inline(node.childs);
            case 'math_block': return `$$\n${node.content}\n$$`;
            case 'code_block': return '```' + (node.attributes.language ?? '') + '\n' + node.content + '\n```';
            case 'table': {
                // Pipe tables have one header row and cannot represent merged columns.
                const expand = (row: MarkdownElement): MarkdownElement[] => row.childs.flatMap(cell =>
                    [cell, ...Array.from({ length: Math.max(0, (cell.attributes.colspan ?? 1) - 1) }, () => new MarkdownElement('table_cell'))]);
                const headers = node.childs.filter(group => group.type === 'table_head').flatMap(group => group.childs).map(expand);
                const rows = node.childs.filter(group => group.type === 'table_body').flatMap(group => group.childs).map(expand);
                const columns = Math.max(0, ...[...headers, ...rows].map(row => row.length));
                if (!columns) { return ''; }
                const content = (cell: MarkdownElement): string => inline(cell.childs)
                    .replace(/(\\*)\|/gu, (match, slashes: string) => slashes.length % 2 ? match : slashes + '\\|')
                    .replace(/\r\n|[\r\n]/gu, '<br>');
                const row = (cells: readonly string[]): string => '| ' + Array.from({ length: columns }, (_, col) => cells[col] ?? '').join(' | ') + ' |';
                const header = Array.from({ length: columns }, (_, col) => headers
                    .flatMap(cells => cells[col] ? [content(cells[col])] : []).filter(Boolean).join('<br>'));
                const separator = Array.from({ length: columns }, (_, col) => {
                    const alignment = headers[0]?.[col]?.attributes.align ?? rows[0]?.[col]?.attributes.align;
                    return alignment === 'center' ? ':---:' : alignment === 'left' ? ':---' : alignment === 'right' ? '---:' : '---';
                });
                return [row(header), row(separator), ...rows.map(cells => row(cells.map(content)))].join('\n');
            }
            case 'unordered_list': return node.childs.map(item => '- ' + inline(item.childs)).join('\n');
            case 'ordered_list': return node.childs.map((item, index) => `${(node.attributes.start ?? 1) + index}. ${inline(item.childs)}`).join('\n');
            case 'blockquote': return ToMarkdown(node.childs).split('\n').map(line => '> ' + line).join('\n');
            case 'horizontal_rule': return '---';
            default: return inline([node]);
        }
    }).filter(Boolean).join('\n\n');
}

function SplitTableRow(source: MarkdownSource): MarkdownSource[] {
    const line = source.text;
    const start = line.startsWith('|') ? 1 : 0;
    const end = line.endsWith('|') && line[line.length - 2] !== '\\' ? line.length - 1 : line.length;
    let cell: MarkdownSource[] = [];
    let part_start = start;
    let in_inline_code = false;
    let in_inline_math = false;
    const cells: MarkdownSource[] = [];

    for (let index = start; index < end; index++) {
        if (line[index] === '\\' && line[index + 1] === '|') {
            cell.push(SliceSource(source, part_start, index));
            cell.push(ReplaceSourceText(SliceSource(source, index, index + 2), '|'));
            index++;
            part_start = index + 1;
        } else if (line[index] === '`' && !in_inline_math) {
            in_inline_code = !in_inline_code;
        } else if (line[index] === '$' && !in_inline_code) {
            in_inline_math = !in_inline_math;
        } else if (line[index] === '|' && !in_inline_code && !in_inline_math) {
            cell.push(SliceSource(source, part_start, index));
            cells.push(TrimSource(JoinSources(cell)));
            cell = [];
            part_start = index + 1;
        }
    }
    cell.push(SliceSource(source, part_start, end));
    cells.push(TrimSource(JoinSources(cell)));
    return cells;
}

function GetTableAlignments(line: string): MarkdownTableAlignment[] | undefined {
    const cells = SplitTableRow(Source(line, false));
    const alignments: MarkdownTableAlignment[] = [];
    for (const cell of cells) {
        const value = cell.text.trim();
        const left = value.startsWith(':');
        const right = value.endsWith(':');
        const dashes = value.slice(left ? 1 : 0, right ? -1 : undefined);
        if (dashes.length < 3 || !Array.from(dashes).every((character) => character === '-')) {
            return undefined;
        }
        alignments.push(left && right ? 'center' : right ? 'right' : left ? 'left' : 'default');
    }
    return alignments;
}

function CreateTableRow(source: MarkdownSource, cell_type: 'table_header' | 'table_cell', alignments: MarkdownTableAlignment[], options: MarkdownParserOptions): MarkdownElement {
    const cells = SplitTableRow(source);
    const children = cells.map((cell, index) => WithSource(new MarkdownElement(cell_type, cell.text, ParseInline(cell, options), { align: alignments[index] ?? 'default' }), cell));
    return WithChildSources(new MarkdownElement('table_row', '', children));
}

export function MarkdownParser(content: string, options: MarkdownParserOptions = {}): MarkdownElement[] {
    return ParseBlocks(Source(content, options.track_source === true), options);
}

function ParseBlocks(source: MarkdownSource, options: MarkdownParserOptions): MarkdownElement[] {
    if (source.text.length === 0) {
        return [];
    }
    const source_lines = SplitSourceLines(source);
    const lines = source_lines.map(line => line.content.text);
    const elements: MarkdownElement[] = [];
    let index = 0;

    const heading_pattern = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;
    const unordered_list_pattern = /^[ \t]{0,3}[-+*][ \t]+(.+)$/;
    const ordered_list_pattern = /^[ \t]{0,3}(\d+)[.)][ \t]+(.+)$/;
    const horizontal_rule_pattern = /^[ \t]{0,3}((\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/;
    const fence_pattern = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*([^ \t`]*)?.*$/;
    const setext_pattern = /^[ \t]{0,3}(=+|-+)[ \t]*$/;

    function MatchFence(line: string): RegExpMatchArray | null {
        const match = line.match(fence_pattern);
        // Backtick info strings cannot contain backticks; long inline spans remain inline.
        return match && match[1][0] === '`' && line.trimStart().slice(match[1].length).includes('`') ? null : match;
    }

    while (index < lines.length) {
        const line = lines[index];
        if (line.trim().length === 0) {
            const blank_line_start = index;
            while (index < lines.length && lines[index].trim().length === 0) {
                index++;
            }
            if (elements.length > 0 && index < lines.length) {
                const additional_blank_lines = index - blank_line_start - 1;
                for (let blank_line = 0; blank_line < additional_blank_lines; blank_line++) {
                    elements.push(WithSource(new MarkdownElement('line_break'), source_lines[blank_line_start + blank_line + 1].content));
                }
            }
            continue;
        }

        if (line.trim() === '<table>') {
            const closing = lines.findIndex((line, at) => at > index && line.trim() === '</table>');
            if (closing > index) {
                const table_source = JoinSourceLines(source_lines.slice(index, closing + 1));
                const groups: MarkdownElement[] = [];
                for (const group of table_source.text.matchAll(/<(thead|tbody)>([\s\S]*?)<\/\1>/gu)) {
                    const rows: MarkdownElement[] = [];
                    const group_offset = group.index + group[0].indexOf('>') + 1;
                    for (const row of group[2].matchAll(/<tr>([\s\S]*?)<\/tr>/gu)) {
                        const cells: MarkdownElement[] = [];
                        const row_offset = group_offset + row.index + 4;
                        for (const cell of row[1].matchAll(/<(th|td)(?: colspan="(\d+)")?>([\s\S]*?)<\/\1>/gu)) {
                            const start = row_offset + cell.index + cell[0].indexOf('>') + 1;
                            const content = SliceSource(table_source, start, start + cell[3].length);
                            const colspan = Math.min(24, Math.max(1, Number(cell[2]) || 1));
                            cells.push(WithSource(new MarkdownElement(cell[1] === 'th' ? 'table_header' : 'table_cell',
                                content.text, ParseInline(content, options), { colspan }), content));
                        }
                        rows.push(WithChildSources(new MarkdownElement('table_row', '', cells)));
                    }
                    groups.push(WithChildSources(new MarkdownElement(group[1] === 'thead' ? 'table_head' : 'table_body', '', rows)));
                }
                elements.push(WithSource(new MarkdownElement('table', '', groups), table_source));
                index = closing + 1;
                continue;
            }
        }

        // Indented code is literal source; do not parse inline formatting or extensions.
        if (/^(?: {4}|\t)/u.test(line)) {
            const code_lines: MarkdownSourceLine[] = [];
            while (index < lines.length) {
                const current = lines[index];
                if (current.trim().length === 0) {
                    let following = index;
                    while (following < lines.length && !lines[following].trim()) {
                        following++;
                    }
                    if (following === lines.length || !/^(?: {4}|\t)/u.test(lines[following])) {
                        break;
                    }
                    while (index < following) {
                        code_lines.push({ ...source_lines[index], content: SliceSource(source_lines[index].content, 0, 0) });
                        index++;
                    }
                    continue;
                }
                if (!/^(?: {4}|\t)/u.test(current)) {
                    break;
                }
                code_lines.push({ ...source_lines[index], content: SliceSource(source_lines[index].content, current.startsWith('\t') ? 1 : 4) });
                index++;
            }
            while (code_lines.at(-1)?.content.text === '') {
                code_lines.pop();
            }
            const code_source = JoinSourceLines(code_lines);
            elements.push(WithSource(new MarkdownElement('code_block', code_source.text), code_source));
            continue;
        }

        if (line.trimStart().startsWith('$$')) {
            const math_lines: MarkdownSourceLine[] = [];
            let current = SliceSource(source_lines[index].content, line.length - line.trimStart().length + 2);
            let closed = false;
            while (true) {
                const closing = current.text.indexOf('$$');
                if (closing !== -1) {
                    math_lines.push({ ...source_lines[index], content: SliceSource(current, 0, closing) });
                    closed = true;
                    index++;
                    break;
                }
                if (current.text.length > 0) {
                    math_lines.push({ ...source_lines[index], content: current });
                }
                index++;
                if (index >= lines.length) {
                    break;
                }
                current = source_lines[index].content;
            }
            if (closed || math_lines.length > 0) {
                const math_source = TrimSource(JoinSourceLines(math_lines));
                elements.push(WithSource(new MarkdownElement('math_block', math_source.text), math_source));
            }
            continue;
        }

        const fence_match = MatchFence(line);
        if (fence_match !== null) {
            const fence_character = fence_match[1][0];
            const fence_length = fence_match[1].length;
            const language = fence_match[2] ?? '';
            const code_lines: MarkdownSourceLine[] = [];
            index++;
            while (index < lines.length) {
                const closing_line = lines[index].trimStart();
                let closing_length = 0;
                while (closing_line[closing_length] === fence_character) {
                    closing_length++;
                }
                if (closing_length >= fence_length && closing_line.slice(closing_length).trim().length === 0) {
                    index++;
                    break;
                }
                code_lines.push(source_lines[index]);
                index++;
            }
            const code_source = JoinSourceLines(code_lines);
            elements.push(WithSource(new MarkdownElement('code_block', code_source.text, [], { language }), code_source));
            continue;
        }

        const heading_match = line.match(heading_pattern);
        if (heading_match !== null) {
            const heading_content = heading_match[2];
            const heading_type = `H${heading_match[1].length}` as MarkdownElementType;
            const prefix_length = /^#{1,6}[ \t]+/u.exec(line)![0].length;
            const heading_source = SliceSource(source_lines[index].content, prefix_length, prefix_length + heading_content.length);
            elements.push(WithSource(new MarkdownElement(heading_type, heading_content, ParseInline(heading_source, options)), heading_source));
            index++;
            continue;
        }

        if (horizontal_rule_pattern.test(line)) {
            elements.push(WithSource(new MarkdownElement('horizontal_rule'), source_lines[index].content));
            index++;
            continue;
        }

        if (line.startsWith('>') || line.startsWith(' >')) {
            const quote_lines: MarkdownSourceLine[] = [];
            while (index < lines.length) {
                const quote_line = lines[index].trimStart();
                if (!quote_line.startsWith('>')) {
                    break;
                }
                const prefix_length = lines[index].length - quote_line.length + 1 + (/^[ \t]/u.test(quote_line.slice(1)) ? 1 : 0);
                quote_lines.push({ ...source_lines[index], content: SliceSource(source_lines[index].content, prefix_length) });
                index++;
            }
            const quote_source = JoinSourceLines(quote_lines);
            elements.push(WithSource(new MarkdownElement('blockquote', quote_source.text, ParseBlocks(quote_source, options)), quote_source));
            continue;
        }

        const unordered_match = line.match(unordered_list_pattern);
        const ordered_match = line.match(ordered_list_pattern);
        if (unordered_match !== null || ordered_match !== null) {
            const ordered = ordered_match !== null;
            const list_type: MarkdownElementType = ordered ? 'ordered_list' : 'unordered_list';
            const children: MarkdownElement[] = [];
            const start = ordered_match === null ? undefined : Number(ordered_match[1]);
            const list_indentation = line.length - line.trimStart().length;
            while (index < lines.length) {
                const match = ordered ? lines[index].match(ordered_list_pattern) : lines[index].match(unordered_list_pattern);
                if (match === null || lines[index].length - lines[index].trimStart().length !== list_indentation) {
                    break;
                }
                const item_content = ordered ? match[2] : match[1];
                const indentation = lines[index].length - item_content.length;
                const item_lines = [{ ...source_lines[index], content: SliceSource(source_lines[index].content, indentation) }];
                const item_fence = MatchFence(item_content);
                index++;
                if (item_fence) {
                    while (index < lines.length) {
                        const remove_prefix = lines[index].slice(0, indentation).trim() === '';
                        const continuation = SliceSource(source_lines[index].content, remove_prefix ? indentation : 0);
                        item_lines.push({ ...source_lines[index], content: continuation });
                        index++;
                        const closing = continuation.text.match(/^ {0,3}(`+|~+)[ \t]*$/u);
                        if (closing && closing[1][0] === item_fence[1][0] && closing[1].length >= item_fence[1].length) {
                            break;
                        }
                    }
                }
                // Strip only the parent marker's indentation from nested blocks.
                while (index < lines.length) {
                    if (!lines[index].trim()) {
                        let following = index;
                        while (following < lines.length && !lines[following].trim()) {
                            following++;
                        }
                        if (following === lines.length || lines[following].slice(0, indentation).trim() !== '') {
                            break;
                        }
                        while (index < following) {
                            item_lines.push({ ...source_lines[index], content: SliceSource(source_lines[index].content, 0, 0) });
                            index++;
                        }
                    }
                    const continuation = lines[index];
                    if (continuation.length < indentation || continuation.slice(0, indentation).trim() !== '') {
                        break;
                    }
                    item_lines.push({ ...source_lines[index], content: SliceSource(source_lines[index].content, indentation) });
                    index++;
                }
                const item_source = JoinSourceLines(item_lines);
                children.push(WithSource(new MarkdownElement('list_item', item_source.text,
                    item_fence || item_lines.length > 1 ? ParseBlocks(item_source, options) : ParseInline(item_source, options)), item_source));
            }
            elements.push(WithChildSources(new MarkdownElement(list_type, '', children, start === undefined ? {} : { start })));
            continue;
        }

        if (index + 1 < lines.length && line.includes('|')) {
            const alignments = GetTableAlignments(lines[index + 1]);
            if (alignments !== undefined) {
                const header = WithChildSources(new MarkdownElement('table_head', '', [CreateTableRow(source_lines[index].content, 'table_header', alignments, options)]));
                const rows: MarkdownElement[] = [];
                index += 2;
                while (index < lines.length && lines[index].includes('|') && lines[index].trim().length > 0) {
                    rows.push(CreateTableRow(source_lines[index].content, 'table_cell', alignments, options));
                    index++;
                }
                const body = WithChildSources(new MarkdownElement('table_body', '', rows));
                elements.push(WithChildSources(new MarkdownElement('table', '', [header, body])));
                continue;
            }
        }

        const paragraph_lines = [source_lines[index]];
        let setext_type: MarkdownElementType | undefined;
        index++;
        while (index < lines.length && lines[index].trim().length > 0) {
            const next_line = lines[index];
            const setext = setext_pattern.exec(next_line);
            if (setext) {
                setext_type = setext[1][0] === '=' ? 'H1' : 'H2';
                index++;
                break;
            }
            if (MatchFence(next_line) || heading_pattern.test(next_line) || horizontal_rule_pattern.test(next_line)
                || next_line.trimStart().startsWith('$$') || next_line.trimStart().startsWith('>')
                || unordered_list_pattern.test(next_line) || ordered_list_pattern.test(next_line)
                || (index + 1 < lines.length && next_line.includes('|') && GetTableAlignments(lines[index + 1]) !== undefined)) {
                break;
            }
            paragraph_lines.push(source_lines[index]);
            index++;
        }
        const paragraph_source = JoinSourceLines(paragraph_lines);
        const payload_source = setext_type ? TrimSource(paragraph_source) : paragraph_source;
        elements.push(WithSource(new MarkdownElement(setext_type ?? 'paragraph', payload_source.text, ParseInline(payload_source, options)), payload_source));
    }
    return elements;
}
