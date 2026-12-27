import type { ArticleSection } from '../article';
import { ArticleSectionType } from '../article';
import { OrderPdfLines } from './layout';
import { PdfTableBlocks } from './pdf-table';
import type { PdfImage, PdfPage, PdfRect, PdfTextLine } from './type';

export interface PdfLayoutBlock {
    rect: PdfRect;
    lines: PdfTextLine[];
    images: PdfImage[];
    font_size: number;
}

interface Item { rect: PdfRect; lines: PdfTextLine[]; images: PdfImage[]; }

function Bounds(rects: readonly PdfRect[]): PdfRect {
    const x = Math.min(...rects.map(rect => rect.x)), y = Math.min(...rects.map(rect => rect.y));
    return { x, y, width: Math.max(...rects.map(rect => rect.x + rect.width)) - x,
        height: Math.max(...rects.map(rect => rect.y + rect.height)) - y };
}

function Overlap(a: PdfRect, b: PdfRect): number {
    return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
        * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

function FontSize(lines: readonly PdfTextLine[]): number {
    const runs = lines.flatMap(line => line.runs).filter(run => run.text.trim()).sort((a, b) => a.font_size - b.font_size);
    const count = runs.reduce((sum, run) => sum + run.text.length, 0);
    let seen = 0;
    return runs.find(run => (seen += run.text.length) >= count / 2)?.font_size ?? 12;
}

/** Treat an aligned table as one region so its cell gutters cannot become page columns. */
function TextItems(page: PdfPage): Item[] {
    let content = '';
    const source_spans: NonNullable<ArticleSection['pdf']>['source_spans'] = [];
    const offsets = new Map<PdfTextLine, { start: number; end: number }>();
    for (const line of page.lines) {
        const start = content.length;
        for (const run of line.runs) {
            const from = content.length;
            content += run.text;
            source_spans.push({ start: from, end: content.length, page_number: page.page_number, rects: [run.rect] });
        }
        offsets.set(line, { start, end: content.length });
        content += '\n';
    }
    const section: ArticleSection = { id: '', type: ArticleSectionType.PAGE, content, header: '', footer: '', other: [],
        images: [], decorations: [], references: [],
        pdf: { page: { page_number: page.page_number, width: page.width, height: page.height }, source_spans, layout_blocks: [] } };
    const used = new Set<PdfTextLine>();
    const items: Item[] = [];
    for (const table of PdfTableBlocks(section)) {
        const lines = page.lines.filter(line => {
            const range = offsets.get(line)!;
            return !used.has(line) && range.start < table.end && range.end > table.start;
        });
        if (!lines.length) { continue; }
        for (const line of lines) { used.add(line); }
        items.push({ rect: Bounds(lines.map(line => line.rect)), lines, images: [] });
    }
    // Vector charts often expose dozens of tiny labels instead of an image. Keep the
    // label area and its caption together instead of mistaking their gaps for columns.
    const text = (line: PdfTextLine): string => line.runs.map(run => run.text).join('').trim();
    for (const caption of [...page.lines].sort((a, b) => a.rect.y - b.rect.y)) {
        if (used.has(caption) || !/^(?:fig(?:ure)?\.?|图)\s*\d/iu.test(text(caption))) { continue; }
        const preceding = page.lines.filter(line => line.rect.y + line.rect.height <= caption.rect.y
            && text(line).length >= 26 && line.rect.width > 0.35);
        const top = Math.max(0, ...preceding.map(line => line.rect.y + line.rect.height));
        const lines = page.lines.filter(line => !used.has(line)
            && line.rect.y >= top && line.rect.y <= caption.rect.y + caption.rect.height);
        if (lines.length < 7 || lines.filter(line => text(line).length < 20).length < lines.length * 0.7) { continue; }
        for (const line of lines) { used.add(line); }
        items.push({ rect: Bounds(lines.map(line => line.rect)), lines, images: [] });
    }
    for (const line of page.lines) {
        if (!used.has(line)) { items.push({ rect: line.rect, lines: [line], images: [] }); }
    }
    return items;
}

/** Separate substantial regions, keeping normal paragraph gaps inside their column. */
function Regions(items: Item[], height: number, horizontal: number): Item[][] {
    if (items.length < 2) { return items.length ? [items] : []; }
    const edges = [...new Set(items.flatMap(item => [item.rect.x, item.rect.x + item.rect.width]))].sort((a, b) => a - b);
    const gutter = Math.max(0.018, horizontal * 1.2);
    const weight = (group: readonly Item[]): number => group.reduce((sum, item) => sum + item.lines.length
        + item.images.reduce((total, image) => total + (image.rect.width * image.rect.height >= 0.02 ? 3 : 1), 0), 0);
    let best: { left: Item[]; right: Item[]; spanning: Item[]; score: number } | undefined;
    for (let index = 1; index < edges.length; index++) {
        const x = (edges[index - 1] + edges[index]) / 2;
        const left = items.filter(item => item.rect.x + item.rect.width <= x - gutter / 2);
        const right = items.filter(item => item.rect.x >= x + gutter / 2);
        if (weight(left) < 3 || weight(right) < 3) { continue; }
        const a = Bounds(left.map(item => item.rect)), b = Bounds(right.map(item => item.rect));
        if (a.width < 0.09 || b.width < 0.09
            || Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) < height * 2) { continue; }
        const spanning = items.filter(item => !left.includes(item) && !right.includes(item));
        // A few spanning headings, figures or tables may interrupt otherwise continuous columns.
        if (spanning.length > Math.max(3, items.length * 0.15)) { continue; }
        const score = weight(left) + weight(right) - spanning.length * 4;
        if (!best || score > best.score) { best = { left, right, spanning, score }; }
    }
    if (best) {
        if (!best.spanning.length) {
            return [...Regions(best.left, height, horizontal), ...Regions(best.right, height, horizontal)];
        }
        const bands: { top: number; bottom: number }[] = [];
        for (const item of [...best.spanning].sort((a, b) => a.rect.y - b.rect.y)) {
            const last = bands.at(-1);
            if (last && item.rect.y <= last.bottom + height) { last.bottom = Math.max(last.bottom, item.rect.y + item.rect.height); }
            else { bands.push({ top: item.rect.y, bottom: item.rect.y + item.rect.height }); }
        }
        const remaining = new Set(items);
        const result: Item[][] = [];
        for (const band of bands) {
            const above = [...remaining].filter(item => item.rect.y + item.rect.height <= band.top);
            for (const item of above) { remaining.delete(item); }
            result.push(...Regions(above, height, horizontal));
            const across = [...remaining].filter(item => item.rect.y < band.bottom + height * 0.3);
            for (const item of across) { remaining.delete(item); }
            if (across.length) {
                result.push(...(across.length < items.length ? Regions(across, height, horizontal) : [across]));
            }
        }
        result.push(...Regions([...remaining], height, horizontal));
        return result;
    }
    const sorted = [...items].sort((a, b) => a.rect.y - b.rect.y);
    let bottom = sorted[0].rect.y + sorted[0].rect.height;
    const groups: Item[][] = [[sorted[0]]];
    for (const item of sorted.slice(1)) {
        if (item.rect.y - bottom > Math.max(height * 3, 0.035)) { groups.push([]); }
        groups.at(-1)!.push(item);
        bottom = Math.max(bottom, item.rect.y + item.rect.height);
    }
    return groups.length > 1 ? groups.flatMap(group => Regions(group, height, horizontal)) : [items];
}

/** Join heading fragments and nearby figure labels, without joining neighboring columns. */
function Coalesce(blocks: PdfLayoutBlock[], page_height: number): void {
    const small = (block: PdfLayoutBlock): boolean => !block.images.length && block.lines.length <= 2
        && block.lines.reduce((sum, line) => sum + line.runs.reduce((count, run) => count + run.text.length, 0), 0) <= 120;
    let changed = true;
    while (changed) {
        changed = false;
        for (let index = 0; index < blocks.length && !changed; index++) {
            for (let next = index + 1; next < blocks.length; next++) {
                const a = blocks[index], b = blocks[next];
                const insideImage = (figure: PdfLayoutBlock, labels: PdfLayoutBlock): boolean => !!labels.lines.length
                    && figure.images.some(image => labels.lines.filter(line => Overlap(image.rect, line.rect)
                        >= line.rect.width * line.rect.height * 0.65).length >= labels.lines.length * 0.7);
                const contained = insideImage(a, b) || insideImage(b, a);
                const upper = a.rect.y <= b.rect.y ? a : b, lower = upper === a ? b : a;
                const gap = lower.rect.y - upper.rect.y - upper.rect.height;
                const horizontal = Math.min(a.rect.x + a.rect.width, b.rect.x + b.rect.width) - Math.max(a.rect.x, b.rect.x);
                const aligned = horizontal >= Math.min(a.rect.width, b.rect.width) * 0.5 || Math.abs(a.rect.x - b.rect.x) < 0.02;
                const nearby = (small(a) || small(b)) && aligned
                    && gap >= -Math.min(a.rect.height, b.rect.height) * 0.2
                    && gap <= Math.min(0.04, Math.max(a.font_size, b.font_size) / page_height * 2.8);
                if (!contained && !nearby) { continue; }
                const rect = Bounds([a.rect, b.rect]);
                if (blocks.some(other => other !== a && other !== b
                    && Overlap(rect, other.rect) > other.rect.width * other.rect.height * 0.15
                    && Overlap(a.rect, other.rect) + Overlap(b.rect, other.rect) < other.rect.width * other.rect.height * 0.05)) { continue; }
                const lines = OrderPdfLines([...a.lines, ...b.lines]);
                blocks[index] = { rect, lines, images: [...a.images, ...b.images],
                    font_size: lines.length ? FontSize(lines) : a.font_size };
                blocks.splice(next, 1);
                changed = true;
                break;
            }
        }
    }
}

/** Recover coarse reading regions, rather than assigning a separate block to every line. */
export function PdfLayoutBlocks(page: PdfPage): PdfLayoutBlock[] {
    const font_size = FontSize(page.lines);
    const height = font_size / page.height, horizontal = font_size / page.width;
    const positioned = page.lines.filter(line => line.rect.width > 0 && line.rect.height > 0);
    const items = TextItems({ ...page, lines: positioned });
    const backgrounds: PdfImage[] = [];
    for (const image of page.images) {
        const covered = positioned.filter(line => Overlap(image.rect, line.rect) > line.rect.width * line.rect.height * 0.7);
        if (image.rect.width * image.rect.height > 0.5 && covered.length > positioned.length * 0.7 && positioned.length) {
            backgrounds.push(image);
        } else { items.push({ rect: image.rect, lines: [], images: [image] }); }
    }
    const blocks = Regions(items, height, horizontal).map(group => {
        const lines = OrderPdfLines(group.flatMap(item => item.lines));
        return { rect: Bounds(group.map(item => item.rect)), lines,
            images: group.flatMap(item => item.images), font_size: lines.length ? FontSize(lines) : font_size };
    });
    Coalesce(blocks, page.height);
    for (const [index, line] of page.lines.entries()) {
        if (positioned.includes(line)) { continue; }
        const previous = page.lines.slice(0, index).reverse().find(candidate => positioned.includes(candidate));
        const block = blocks.find(block => previous && block.lines.includes(previous))
            ?? [...blocks].sort((a, b) => b.lines.length - a.lines.length)[0];
        if (block) { block.lines.push(line); }
        else { blocks.push({ rect: { x: 0.08, y: 0.08, width: 0.84, height: 0.84 }, lines: [line], images: [], font_size }); }
    }
    // Broad raster backgrounds must not erase the gutters in the text layer.
    for (const image of backgrounds) {
        const containing = blocks.filter(block => Overlap(block.rect, image.rect) > block.rect.width * block.rect.height * 0.7);
        if (containing.length === 1) {
            containing[0].images.push(image);
            containing[0].rect = Bounds([containing[0].rect, image.rect]);
        } else {
            blocks.unshift({ rect: image.rect, lines: [], images: [image], font_size });
        }
    }
    return blocks;
}
