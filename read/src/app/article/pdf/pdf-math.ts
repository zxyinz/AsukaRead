import type { ArticleRect, ArticleSection } from '../article';

interface MathRun {
    text: string;
    rect: ArticleRect;
    sub: MathRun[];
    sup: MathRun[];
}

export interface PdfMathBlock { start: number; end: number; markdown: string; }

function Unescape(text: string): string {
    return text.replace(/\\([\\`*_{}\[\]()#+\-.!|~=$<>])/gu, '$1');
}

function LatexText(text: string): string {
    if (/[A-Za-z]{3,}\s+[A-Za-z]{3,}\s+[A-Za-z]{3,}/u.test(text)) {
        return `\\text{${text.replace(/[{}]/gu, '')}}`;
    }
    return text.replace(/[A-Za-z]{2,}/gu, name => `\\mathrm{${name}}`)
        .replace(/∈/gu, '\\in ').replace(/×/gu, '\\times ').replace(/√/gu, '\\sqrt{}');
}

function RunsText(runs: readonly MathRun[]): string {
    return [...runs].sort((a, b) => a.rect.x - b.rect.x).map(run => {
        let text = LatexText(run.text);
        if (run.sub.length) { text += `_{${RunsText(run.sub)}}`; }
        if (run.sup.length) { text += `^{${RunsText(run.sup)}}`; }
        return text;
    }).join(' ');
}

/** 只重建有明确二维位置证据的独立公式，保持原文与事实引用字符串不变。 */
export function PdfMathBlocks(section: ArticleSection): PdfMathBlock[] {
    if (!section.pdf) { return []; }
    const blocks: PdfMathBlock[] = [];
    for (const match of section.content.matchAll(/[^\n]+(?:\n(?!\n)[^\n]*)*/gu)) {
        const raw = match[0];
        const plain = Unescape(raw);
        if (raw.length > 1200 || raw.includes('{{') || !/[=∈]/u.test(plain)) { continue; }
        const lines = plain.split('\n');
        const equation = lines.findIndex(line => /^(?:[A-Za-z][A-Za-z ]*\([^)]*\)|[A-Za-z][A-Za-z0-9_]*|[∑∏√])\s*=/u.test(line.trim()));
        const has_equation = equation >= 0 && lines.slice(0, equation).every(line => line.trim().length <= 16);
        const has_dimensions = (plain.match(/∈/gu)?.length ?? 0) >= 2;
        if (!has_equation && !has_dimensions) { continue; }
        let length = raw.length;
        if (has_equation) {
            let offset = 0;
            for (const [index, line] of raw.split('\n').entries()) {
                if (index > equation && line.length > 75 && !/[=∈]/u.test(line)
                    && (line.match(/[A-Za-z]{3,}/gu)?.length ?? 0) >= 8) { length = offset; break; }
                offset += line.length + 1;
            }
        }
        const start = match.index;
        const end = start + length;
        const runs: MathRun[] = section.pdf.source_spans.filter(span => span.start >= start && span.end <= end)
            .flatMap(span => span.rects.length === 1 ? [{ text: Unescape(section.content.slice(span.start, span.end)),
                rect: span.rects[0], sub: [], sup: [] }] : [])
            .filter(run => run.text.trim() && run.rect.height > 0);
        if (!runs.length) { continue; }
        const height = Math.max(...runs.map(run => run.rect.height));
        if (!runs.some(run => run.rect.height < height * 0.85)) { continue; }
        const attached = new Set<MathRun>();
        const parents = new Map<MathRun, { parent: MathRun; above: boolean }>();
        for (const child of [...runs].sort((a, b) => a.rect.height - b.rect.height)) {
            let parent: MathRun | undefined;
            let score = Infinity;
            for (const candidate of runs) {
                if (candidate.rect.height < child.rect.height * 1.15) { continue; }
                const gap = child.rect.x - candidate.rect.x - candidate.rect.width;
                const dy = Math.abs(child.rect.y + child.rect.height / 2 - candidate.rect.y - candidate.rect.height / 2);
                if (gap < -height * 0.15 || gap > height * 0.7 || dy > candidate.rect.height) { continue; }
                const distance = Math.abs(gap) + dy * 0.25;
                if (distance < score) { parent = candidate; score = distance; }
            }
            if (!parent) { continue; }
            const above = child.rect.y + child.rect.height / 2 < parent.rect.y + parent.rect.height / 2;
            (above ? parent.sup : parent.sub).push(child);
            attached.add(child);
            parents.set(child, { parent, above });
        }
        // Long exponents and indices extend beyond the base glyph; retain adjacent runs in the same script.
        const right = (run: MathRun): number => Math.max(run.rect.x + run.rect.width,
            ...run.sub.map(right), ...run.sup.map(right));
        for (const child of [...runs].sort((a, b) => a.rect.x - b.rect.x)) {
            if (attached.has(child) || child.rect.height >= height * 0.85) { continue; }
            const previous = [...parents.keys()].filter(run => run.rect.height >= child.rect.height * 0.85
                && run.rect.height <= child.rect.height * 1.15
                && Math.abs(run.rect.y - child.rect.y) < child.rect.height * 0.5
                && right(run) <= child.rect.x + height * 0.1 && child.rect.x - right(run) < height * 0.7)
                .sort((a, b) => right(b) - right(a))[0];
            if (!previous) { continue; }
            const owner = parents.get(previous)!;
            const blocked = runs.some(run => run.rect.height >= height * 0.85
                && run.rect.x >= right(previous) && run.rect.x + run.rect.width <= child.rect.x);
            if (blocked) { continue; }
            (owner.above ? owner.parent.sup : owner.parent.sub).push(child);
            attached.add(child);
            parents.set(child, owner);
        }
        const rows: { y: number; runs: MathRun[] }[] = [];
        for (const run of runs.filter(run => !attached.has(run)).sort((a, b) => a.rect.y - b.rect.y)) {
            const row = rows.find(row => Math.abs(row.y - run.rect.y) < height * 0.4);
            if (row) { row.runs.push(run); } else { rows.push({ y: run.rect.y, runs: [run] }); }
        }
        const main = [...rows].sort((a, b) => b.runs.reduce((n, run) => n + run.rect.width, 0)
            - a.runs.reduce((n, run) => n + run.rect.width, 0))[0];
        // A full-size numerator and denominator around the main baseline form a fraction.
        const numerator = rows.find(row => row.y < main.y - height * 0.4 && main.y - row.y < height * 1.5);
        const denominator = rows.find(row => row.y > main.y + height * 0.4 && row.y - main.y < height * 1.5);
        if (numerator && denominator) {
            const left = Math.min(...numerator.runs.map(run => run.rect.x), ...denominator.runs.map(run => run.rect.x));
            const right = Math.max(...numerator.runs.map(run => run.rect.x + run.rect.width),
                ...denominator.runs.map(run => run.rect.x + run.rect.width));
            const overlaps = Math.max(...numerator.runs.map(run => run.rect.x + run.rect.width))
                > Math.min(...denominator.runs.map(run => run.rect.x))
                && Math.max(...denominator.runs.map(run => run.rect.x + run.rect.width))
                > Math.min(...numerator.runs.map(run => run.rect.x));
            const root = main.runs.find(run => run.text === '√' && run.rect.x >= left && run.rect.x < right);
            if (overlaps && root) {
                const fraction = `\\frac{${RunsText(numerator.runs)}}{\\sqrt{${RunsText(denominator.runs)}}}`;
                root.text = fraction;
                rows.splice(rows.indexOf(numerator), 1);
                rows.splice(rows.indexOf(denominator), 1);
            }
        }
        const markdown = rows.sort((a, b) => a.y - b.y).map(row => {
            const formula = [...row.runs].sort((a, b) => a.rect.x - b.rect.x).map(run => run.text.startsWith('\\frac{')
                ? run.text : RunsText([run])).join(' ');
            return `$$\n${formula}\n$$`;
        }).join('\n\n');
        blocks.push({ start, end, markdown });
    }
    return blocks;
}
