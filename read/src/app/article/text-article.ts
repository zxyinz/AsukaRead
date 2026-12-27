import { GenerateUUID } from '../common/uuid';
import type { Article, ArticleSection, ArticleImage, ArticleReference } from './article';
import { ArticleSectionType } from './article';
import { MarkdownDecorations } from './markdown-decoration';

interface Line { start: number; end: number; next: number; text: string; }
interface Destination { url: string; end: number; }
interface LinkTarget extends Destination { title?: string; }
interface Definition extends LinkTarget { label: string; start: number; }
interface Edit { start: number; end: number; text: string; }

function Lines(text: string): Line[] {
    const lines: Line[] = [];
    const expression = /[^\r\n]*(?:\r\n|\r|\n|$)/gu;
    for (const match of text.matchAll(expression)) {
        if (!match[0]) { continue; }
        const body = match[0].replace(/[\r\n]+$/u, '');
        lines.push({ start: match.index, end: match.index + body.length, next: match.index + match[0].length, text: body });
    }
    return lines;
}

/** Only source ranges that cannot contain Markdown links are protected. */
function ProtectedBlocks(text: string, lines = Lines(text)): Uint8Array {
    const mask = new Uint8Array(text.length);
    let fence: { character: string; length: number } | undefined;
    let html: string | undefined;
    let math = false;
    let paragraph = false;
    for (const line of lines) {
        const body = line.text.replace(/^(?: {0,3}>[ \t]?)+/u, '');
        const fence_body = body.replace(/^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+/u, '');
        if (!body.trim()) { paragraph = false; }
        if (fence) {
            paragraph = false;
            mask.fill(1, line.start, line.next);
            const close = /^ {0,3}(`+|~+)[ \t]*$/u.exec(body);
            if (close && close[1][0] === fence.character && close[1].length >= fence.length) { fence = undefined; }
            continue;
        }
        if (math) {
            paragraph = false;
            mask.fill(1, line.start, line.next);
            if (body.includes('$$')) { math = false; }
            continue;
        }
        if (html) {
            paragraph = false;
            if (html === 'blank-line' && !body.trim()) { html = undefined; continue; }
            mask.fill(1, line.start, line.next);
            if (body.toLowerCase().includes(html)) { html = undefined; }
            continue;
        }
        const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(fence_body);
        if (opening && !(opening[1][0] === '`' && opening[2].includes('`'))) {
            paragraph = false;
            fence = { character: opening[1][0], length: opening[1].length };
            mask.fill(1, line.start, line.next);
            continue;
        }
        if (/^(?: {4}|\t)/u.test(body) && !paragraph) { mask.fill(1, line.start, line.next); continue; }
        if (body.trimStart().startsWith('$$')) {
            paragraph = false;
            mask.fill(1, line.start, line.next);
            math = !body.trimStart().slice(2).includes('$$');
            continue;
        }
        const raw = /^ {0,3}<(script|pre|style|textarea)(?:[\s>])/iu.exec(body);
        if (raw) {
            paragraph = false;
            const closing = `</${raw[1].toLowerCase()}>`;
            mask.fill(1, line.start, line.next);
            if (!body.toLowerCase().includes(closing)) { html = closing; }
        }
        // CommonMark HTML blocks continue to the next blank line; inline HTML still permits Markdown around it.
        const block_tag = /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t/>]|$)/iu.test(body);
        if (block_tag) { mask.fill(1, line.start, line.next); html = 'blank-line'; paragraph = false; }
        if (/^ {0,3}<!--/u.test(body)) {
            paragraph = false;
            mask.fill(1, line.start, line.next);
            if (!body.includes('-->')) { html = '-->'; }
        }
        if (!mask[line.start] && body.trim()) {
            paragraph = !/^ {0,3}(?:#{1,6}[ \t]|[-+*][ \t]|\d+[.)][ \t]|(?:\*[ \t]*){3,}$|(?:-[ \t]*){3,}$|(?:_[ \t]*){3,}$|\[[^\]]+\]:)/u.test(body);
        }
    }
    return mask;
}

function Unescape(text: string): string {
    const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
    return text.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~])/gu, '$1')
        .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/giu, (original, entity: string) => {
            if (!entity.startsWith('#')) { return entities[entity.toLowerCase()] ?? original; }
            const codepoint = entity[1].toLowerCase() === 'x' ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
            return codepoint > 0 && codepoint <= 0x10ffff && !(codepoint >= 0xd800 && codepoint <= 0xdfff)
                ? String.fromCodePoint(codepoint) : '\ufffd';
        });
}

function Label(text: string): string { return Unescape(text).trim().replace(/\s+/gu, ' ').toLowerCase(); }

function DestinationAt(text: string, start: number, limit: number): Destination | undefined {
    if (text[start] === '<') {
        for (let cursor = start + 1; cursor < limit; cursor++) {
            if (text[cursor] === '\\') { cursor++; continue; }
            if (text[cursor] === '<' || /[\r\n]/u.test(text[cursor])) { return undefined; }
            if (text[cursor] === '>') { return { url: Unescape(text.slice(start + 1, cursor)), end: cursor + 1 }; }
        }
        return undefined;
    }
    let depth = 0;
    let cursor = start;
    while (cursor < limit) {
        const character = text[cursor];
        if (/\s/u.test(character) || /[\u0000-\u001f\u007f]/u.test(character)) { break; }
        if (character === '\\' && cursor + 1 < limit) { cursor += 2; continue; }
        if (character === '(') { if (++depth > 32) { return undefined; } }
        if (character === ')') { if (depth === 0) { break; } depth--; }
        cursor++;
    }
    if (depth !== 0) { return undefined; }
    return { url: Unescape(text.slice(start, cursor)), end: cursor };
}

function TitleAt(text: string, start: number, limit: number): { title: string; end: number } | undefined {
    const marker = text[start];
    if (marker !== '"' && marker !== "'" && marker !== '(') { return undefined; }
    const closing = marker === '(' ? ')' : marker;
    for (let cursor = start + 1; cursor < limit; cursor++) {
        if (text[cursor] === '\\') { cursor++; continue; }
        if (marker === '(' && text[cursor] === '(') { return undefined; }
        if (text[cursor] === closing) { return { title: Unescape(text.slice(start + 1, cursor)), end: cursor + 1 }; }
        if (/[\r\n]/u.test(text[cursor]) && /^[\r\n][ \t]*[\r\n]/u.test(text.slice(cursor))) { return undefined; }
    }
    return undefined;
}

function InlineTarget(text: string, start: number, limit: number): LinkTarget | undefined {
    let cursor = start + 1;
    while (cursor < limit && /\s/u.test(text[cursor])) cursor++;
    if (/[\r\n][ \t]*[\r\n]/u.test(text.slice(start + 1, cursor))) { return undefined; }
    const destination = DestinationAt(text, cursor, limit);
    if (!destination) { return undefined; }
    cursor = destination.end;
    const space = cursor;
    while (cursor < limit && /\s/u.test(text[cursor])) cursor++;
    if (text[cursor] === ')') { return { url: destination.url, end: cursor + 1 }; }
    if (cursor === space) { return undefined; }
    const title = TitleAt(text, cursor, limit);
    if (!title) { return undefined; }
    cursor = title.end;
    while (cursor < limit && /\s/u.test(text[cursor])) cursor++;
    return text[cursor] === ')' ? { url: destination.url, title: title.title, end: cursor + 1 } : undefined;
}

function Definitions(text: string, lines: Line[], protected_ranges: Uint8Array): Definition[] {
    const definitions: Definition[] = [];
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        if (protected_ranges[line.start]) { continue; }
        const beginning = /^ {0,3}\[((?:\\.|[^\]\\])+?)\]:[ \t]*/u.exec(line.text);
        if (!beginning || beginning[1].startsWith('^') || beginning[1].length > 1998
            || Array.from(beginning[1]).length > 999) { continue; }
        let destination_line = index;
        let cursor = line.start + beginning[0].length;
        if (cursor === line.end && lines[index + 1] && !protected_ranges[lines[index + 1].start]) {
            destination_line++;
            cursor = lines[destination_line].start + (/^[ \t]*/u.exec(lines[destination_line].text)?.[0].length ?? 0);
        }
        const destination = DestinationAt(text, cursor, lines[destination_line].end);
        if (!destination || !destination.url) { continue; }
        cursor = destination.end;
        while (cursor < lines[destination_line].end && /[ \t]/u.test(text[cursor])) cursor++;
        let title: string | undefined;
        let final_line = destination_line;
        if (cursor < lines[destination_line].end) {
            const parsed = TitleAt(text, cursor, lines[destination_line].end);
            if (!parsed || text.slice(parsed.end, lines[destination_line].end).trim()) { continue; }
            title = parsed.title;
        } else {
            const next = lines[destination_line + 1];
            if (next && !protected_ranges[next.start]) {
                const title_start = next.start + (/^[ \t]*/u.exec(next.text)?.[0].length ?? 0);
                const parsed = TitleAt(text, title_start, next.end);
                if (parsed && !text.slice(parsed.end, next.end).trim()) { title = parsed.title; final_line++; }
            }
        }
        const definition: Definition = {
            label: Label(beginning[1]), url: destination.url,
            ...(title !== undefined ? { title } : {}), start: line.start, end: lines[final_line].next,
        };
        definitions.push(definition);
        protected_ranges.fill(2, definition.start, definition.end);
        index = final_line;
    }
    return definitions;
}

function CodeEnd(text: string, index: number, limit: number): number | undefined {
    let length = 1;
    while (text[index + length] === '`') length++;
    const marker = '`'.repeat(length);
    let cursor = index + length;
    while (cursor < limit) {
        const found = text.indexOf(marker, cursor);
        if (found === -1 || found + length > limit) { return undefined; }
        if (text[found - 1] !== '`' && text[found + length] !== '`') { return found + length; }
        cursor = found + length;
    }
    return undefined;
}

function MathEnd(text: string, index: number, limit: number): number | undefined {
    if (text[index + 1] === '$') { return undefined; }
    for (let cursor = index + 1; cursor < limit; cursor++) {
        if (text[cursor] === '\\') { cursor++; continue; }
        if (text[cursor] === '$') { return cursor + 1; }
    }
    return undefined;
}

/** Pair once: repeatedly searching a missing closing bracket makes malformed input quadratic. */
function ClosingBrackets(text: string, protected_ranges: Uint8Array): Int32Array {
    const pairs = new Int32Array(text.length);
    const stack: number[] = [];
    for (let cursor = 0; cursor < text.length; cursor++) {
        if (protected_ranges[cursor]) { stack.length = 0; continue; }
        if (text[cursor] === '\\') { cursor++; continue; }
        if (text[cursor] === '`' || text[cursor] === '$') {
            const end = text[cursor] === '`' ? CodeEnd(text, cursor, text.length) : MathEnd(text, cursor, text.length);
            if (end) { cursor = end - 1; continue; }
            if (text[cursor] === '`') { while (text[cursor + 1] === '`') cursor++; continue; }
        }
        if (/[\r\n]/u.test(text[cursor]) && /^[\r\n][ \t]*[\r\n]/u.test(text.slice(cursor))) { stack.length = 0; }
        else if (text[cursor] === '[') { stack.push(cursor); }
        else if (text[cursor] === ']') {
            const opening = stack.pop();
            if (opening !== undefined) { pairs[opening] = cursor + 1; }
        }
    }
    return pairs;
}

function FileName(name: string): string { return name.split(/[\\/]/u).pop()?.replace(/\.(?:md|markdown|txt|text)$/iu, '') || 'Untitled article'; }

function ArticleFromSection(section: ArticleSection, file_name: string, format: 'text' | 'markdown'): Article {
    return { id: GenerateUUID('article'), name: FileName(file_name), format, sections: [section] };
}

/** A fresh section starts with arrays even when no special Markdown nodes exist. */
export function NormalizeMarkdownSection(input: string, id: string = GenerateUUID('chapter'), title?: string): ArticleSection {
    const lines = Lines(input);
    const protected_ranges = ProtectedBlocks(input, lines);
    const definitions = Definitions(input, lines, protected_ranges);
    const by_label = new Map<string, Definition>();
    for (const definition of definitions) if (!by_label.has(definition.label)) { by_label.set(definition.label, definition); }
    const closing_brackets = ClosingBrackets(input, protected_ranges);
    const used_definitions = new Set<string>();
    // A literal token in imported source must never acquire an unrelated generated resource.
    const reserved = new Set(Array.from(input.matchAll(/\{\{(?:image|reference):([^{}]+)\}\}/gu), match => match[1]));
    const images: ArticleImage[] = [];
    const references: ArticleReference[] = [];
    const edits: Edit[] = [];
    let next_image = 0;
    let next_reference = 0;
    const next_id = (type: 'image' | 'reference'): string => {
        let value: string;
        do { value = type === 'image' ? `img_${String(++next_image).padStart(3, '0')}` : `ref_${String(++next_reference).padStart(3, '0')}`; }
        while (reserved.has(value));
        reserved.add(value);
        return value;
    };
    const placeholder = (kind: 'image' | 'reference', label: string, target: LinkTarget): string => {
        const resource_id = next_id(kind);
        if (kind === 'image') { images.push({ id: resource_id, alt: Unescape(label), url: target.url, ...(target.title !== undefined ? { title: target.title } : {}) }); }
        else { references.push({ id: resource_id, text: label, url: target.url, ...(target.title !== undefined ? { title: target.title } : {}) }); }
        return `{{${kind}:${resource_id}}}`;
    };
    const scan = (start: number, limit: number, collect_edits: boolean): string => {
        let output = '';
        let cursor = start;
        let no_angle_closing = false;
        while (cursor < limit) {
            if (protected_ranges[cursor]) { if (!collect_edits) { output += input[cursor]; } cursor++; continue; }
            if (input[cursor] === '\\') { if (!collect_edits) { output += input.slice(cursor, Math.min(cursor + 2, limit)); } cursor += 2; continue; }
            if (input[cursor] === '`') {
                const end = CodeEnd(input, cursor, limit);
                if (end) { if (!collect_edits) { output += input.slice(cursor, end); } cursor = end; continue; }
                let run_end = cursor + 1;
                while (input[run_end] === '`') run_end++;
                if (!collect_edits) { output += input.slice(cursor, run_end); }
                cursor = run_end;
                continue;
            }
            if (input[cursor] === '$') {
                const end = MathEnd(input, cursor, limit);
                if (end) { if (!collect_edits) { output += input.slice(cursor, end); } cursor = end; continue; }
            }
            let replacement: string | undefined;
            let end: number | undefined;
            const image = input[cursor] === '!' && input[cursor + 1] === '[';
            if (image || input[cursor] === '[') {
                const opening = image ? cursor + 1 : cursor;
                const closing = closing_brackets[opening] ? closing_brackets[opening] - 1 : undefined;
                if (closing !== undefined && closing < limit) {
                    const label = input.slice(opening + 1, closing);
                    let target: LinkTarget | undefined;
                    if (input[closing + 1] === '(') { target = InlineTarget(input, closing + 1, limit); }
                    if (!target && by_label.size) {
                        let definition_label = label;
                        let reference_end = closing + 1;
                        let explicit_label = false;
                        if (input[closing + 1] === '[') {
                            const encoded = closing_brackets[closing + 1];
                            const next_closing = encoded ? encoded - 1 : undefined;
                            if (next_closing !== undefined && next_closing < limit) {
                                definition_label = input.slice(closing + 2, next_closing) || label;
                                reference_end = next_closing + 1;
                                explicit_label = true;
                            }
                        }
                        // CommonMark reference labels are capped at 999 Unicode characters. Reject long
                        // nested bracket text before normalization to keep malformed input linear.
                        const key = definition_label.length <= 1998 && Array.from(definition_label).length <= 999
                            ? Label(definition_label) : undefined;
                        const definition = key !== undefined ? by_label.get(key) : undefined;
                        if (definition && (!explicit_label || !/[\r\n]/u.test(definition_label))) {
                            used_definitions.add(key!);
                            target = { url: definition.url, ...(definition.title !== undefined ? { title: definition.title } : {}), end: reference_end };
                        }
                    }
                    if (target) {
                        const normalized_label = image ? label : scan(opening + 1, closing, false);
                        replacement = placeholder(image ? 'image' : 'reference', normalized_label, target);
                        end = target.end;
                    }
                }
            } else if (input[cursor] === '<') {
                const closing = no_angle_closing ? -1 : input.indexOf('>', cursor + 1);
                if (closing === -1) { no_angle_closing = true; }
                if (closing !== -1 && closing < limit) {
                    const value = input.slice(cursor + 1, closing);
                    const uri = /^[a-z][a-z\d+.-]{1,31}:[^<>\s\u0000-\u0020]*$/iu.test(value);
                    const email = /^[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d.-]*[a-z\d])?\.[a-z\d-]+$/iu.test(value);
                    if (uri || email) {
                        replacement = placeholder('reference', value, { url: email ? `mailto:${value}` : Unescape(value), end: closing + 1 });
                        end = closing + 1;
                    } else {
                        // Do not turn example Markdown inside an HTML attribute into resources.
                        if (!collect_edits) { output += input.slice(cursor, closing + 1); }
                        cursor = closing + 1;
                        continue;
                    }
                }
            }
            if (replacement !== undefined && end !== undefined) {
                if (collect_edits) { edits.push({ start: cursor, end, text: replacement }); }
                if (!collect_edits) { output += replacement; }
                cursor = end;
            } else { if (!collect_edits) { output += input[cursor]; } cursor++; }
        }
        return output;
    };
    scan(0, input.length, true);
    for (const definition of definitions) {
        if (used_definitions.has(definition.label)) { edits.push({ start: definition.start, end: definition.end, text: '' }); }
    }
    edits.sort((a, b) => a.start - b.start);
    let content = '';
    let position = 0;
    for (const edit of edits) {
        content += input.slice(position, edit.start) + edit.text;
        position = edit.end;
    }
    content += input.slice(position);
    const section: ArticleSection = {
        id, type: ArticleSectionType.CHAPTER, ...(title !== undefined ? { title } : {}), content, header: '', footer: '', other: [],
        decorations: [], images, references,
    };
    section.decorations = MarkdownDecorations(section);
    return section;
}

/** Plain text stays literal; its format prevents the viewer from interpreting Markdown. */
export function TextToArticle(text: string, file_name = 'Untitled article'): Article {
    const section: ArticleSection = {
        id: GenerateUUID('chapter'), type: ArticleSectionType.CHAPTER, content: text, header: '', footer: '', other: [], decorations: [], images: [], references: [],
    };
    return ArticleFromSection(section, file_name, 'text');
}

export function MarkdownToArticle(markdown: string, file_name = 'Untitled article'): Article {
    return ArticleFromSection(NormalizeMarkdownSection(markdown), file_name, 'markdown');
}

