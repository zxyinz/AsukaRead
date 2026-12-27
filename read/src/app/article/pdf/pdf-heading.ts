import type { ArticleRect, ArticleSection } from '../article';

export interface PdfHeadingBlock {
    start: number;
    end: number;
    level: 1 | 2 | 3 | 4 | 5 | 6;
}

interface SourceLine {
    start: number;
    end: number;
    text: string;
    size: number;
    bold: boolean;
    bounds?: ArticleRect;
}

function Unescape(text: string): string {
    return text.replace(/\\([\\`*_{}\[\]()#+\-.!|~=$<>])/gu, '$1');
}

function BodySize(sections: readonly ArticleSection[]): number {
    const weights = new Map<number, number>();
    for (const section of sections) {
        for (const decoration of section.decorations) {
            const size = decoration.style.font_size;
            if (!size || decoration.style.font_unit !== 'pt') { continue; }
            const key = Math.round(size * 2) / 2;
            const weight = section.content.slice(decoration.start, decoration.end).replace(/\s/gu, '').length;
            weights.set(key, (weights.get(key) ?? 0) + weight);
        }
    }
    return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

const documents = new WeakMap<readonly ArticleSection[], { body_size: number; repeated: Set<string> }>();

function DocumentStyles(sections: readonly ArticleSection[]) {
    const cached = documents.get(sections);
    if (cached) { return cached; }
    const occurrences = new Map<string, number>();
    for (const section of sections) {
        for (const line of section.content.split(/\r\n?|\n/u)) {
            const text = Unescape(line).trim();
            if (text) { occurrences.set(text, (occurrences.get(text) ?? 0) + 1); }
        }
    }
    const result = { body_size: BodySize(sections),
        repeated: new Set([...occurrences].filter(([, count]) => count >= 3).map(([text]) => text)) };
    documents.set(sections, result);
    return result;
}

function Lines(section: ArticleSection): SourceLine[] {
    return [...section.content.matchAll(/[^\r\n]+/gu)].flatMap(match => {
        const text = match[0].trim();
        if (!text) { return []; }
        const start = match.index + match[0].indexOf(text);
        const end = start + text.length;
        let total = 0, sizes = 0, bold = 0;
        for (const decoration of section.decorations) {
            const overlap = Math.min(end, decoration.end) - Math.max(start, decoration.start);
            if (overlap <= 0 || decoration.style.font_unit !== 'pt' || !decoration.style.font_size) { continue; }
            total += overlap;
            sizes += overlap * decoration.style.font_size;
            if (decoration.style.bold) { bold += overlap; }
        }
        const rects = section.pdf!.source_spans.filter(span => span.start < end && span.end > start).flatMap(span => span.rects);
        const x = Math.min(...rects.map(rect => rect.x));
        const y = Math.min(...rects.map(rect => rect.y));
        const bounds = rects.length ? { x, y,
            width: Math.max(...rects.map(rect => rect.x + rect.width)) - x,
            height: Math.max(...rects.map(rect => rect.y + rect.height)) - y } : undefined;
        return [{ start, end, text: Unescape(text), size: total ? sizes / total : 0,
            bold: total > 0 && bold / total >= 0.6, bounds }];
    });
}

/** 从排版证据恢复标题层级，不使用文档名或特定标题文字。 */
export function PdfHeadingBlocks(section: ArticleSection, document_sections: readonly ArticleSection[]): PdfHeadingBlock[] {
    if (!section.pdf) { return []; }
    const styles = DocumentStyles(document_sections);
    const body_size = styles.body_size;
    if (!body_size) { return []; }
    const lines = Lines(section);
    const headings: (PdfHeadingBlock & { line: SourceLine; numbered: boolean })[] = [];
    for (const [index, line] of lines.entries()) {
        if (line.text.length > 160 || !/\p{L}/u.test(line.text) || /\{\{|[=∈∑∏√∫]|[.;:!?。；：！？]$/u.test(line.text)
            || /^(?:[•●▪◦‣]|\[\d+\]|(?:fig(?:ure)?\.?|table|图|表)\s*\d)/iu.test(line.text)) { continue; }
        if (!line.bounds || line.bounds.height > line.size / section.pdf.page.height * 1.8) { continue; }
        const previous = lines[index - 1];
        const next = lines[index + 1];
        const blank_before = !previous || /\n\s*\n/u.test(section.content.slice(previous.end, line.start));
        const blank_after = !next || /\n\s*\n/u.test(section.content.slice(line.end, next.start));
        const gap_before = previous?.bounds ? line.bounds.y - previous.bounds.y - previous.bounds.height : Infinity;
        const gap_after = next?.bounds ? next.bounds.y - line.bounds.y - line.bounds.height : Infinity;
        const separated = blank_before && blank_after
            || gap_before > line.bounds.height * 0.4 && gap_after > line.bounds.height * 0.2;
        const number = /^(\d{1,3}(?:\.\d{1,3}){0,5}|[IVXLCDM]{1,8}|[A-Z])([.)]?)\s+\p{L}/u.exec(line.text);
        const larger = line.size >= body_size * 1.12;
        // Ordinary numbered lists need a typographic signal; bare section numbers can also use whitespace.
        const title_initial = !!number && /^[A-Z]$/u.test(number[1]) && line.size >= body_size * 1.5;
        const numbered = !!number && !title_initial && (larger || line.bold || !number[2] && separated);
        if (!numbered && styles.repeated.has(line.text)) { continue; }
        if (!numbered && !(larger && (line.bold || separated || line.size >= body_size * 1.5))
            && !(line.bold && separated && line.text.length <= 100)) { continue; }
        const depth = number?.[1].includes('.') ? number[1].split('.').length : 1;
        const level = Math.min(6, numbered ? depth : line.size >= body_size * 1.5 ? 1 : 2) as PdfHeadingBlock['level'];
        const last = headings.at(-1);
        const same_title = last && !numbered && !last.numbered && last.level === level
            && Math.abs(last.line.size - line.size) < 0.5
            && !/\n\s*\n/u.test(section.content.slice(last.end, line.start))
            && gap_before >= 0 && gap_before < line.bounds.height;
        if (same_title) { last.end = line.end; last.line = line; }
        else { headings.push({ start: line.start, end: line.end, level, line, numbered }); }
    }
    return headings.map(({ start, end, level }) => ({ start, end, level }));
}
