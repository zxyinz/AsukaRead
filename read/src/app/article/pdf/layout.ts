import type { PdfRect, PdfTextLine, PdfTextRun, PdfImage } from './type';
import { Failure, Success, type Result } from '../../common/result';

type Matrix = number[];
interface Viewport {
    width: number;
    height: number;
    convertToViewportPoint(x: number, y: number): number[];
}

export function MultiplyMatrix(a: Matrix, b: Matrix): Matrix {
    return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}

export function PdfRectangle(viewport: Viewport, points: readonly number[][]): PdfRect {
    const mapped = points.map(([x, y]) => viewport.convertToViewportPoint(x, y));
    const xs = mapped.map(point => point[0] / viewport.width);
    const ys = mapped.map(point => point[1] / viewport.height);
    const left = Math.max(0, Math.min(1, Math.min(...xs)));
    const top = Math.max(0, Math.min(1, Math.min(...ys)));
    return { x: left, y: top,
        width: Math.max(0, Math.min(1, Math.max(...xs)) - left),
        height: Math.max(0, Math.min(1, Math.max(...ys)) - top) };
}

function Union(rects: PdfRect[]): PdfRect {
    const x = Math.min(...rects.map(rect => rect.x));
    const y = Math.min(...rects.map(rect => rect.y));
    return { x, y, width: Math.max(...rects.map(rect => rect.x + rect.width)) - x,
        height: Math.max(...rects.map(rect => rect.y + rect.height)) - y };
}

/** Keep individual font runs so later escaping and placeholder replacement can retain ranges. */
export function ExtractPdfLines(items: readonly unknown[], styles: Record<string, { ascent?: number; fontFamily?: string }>,
    viewport: Viewport, remaining: number, font_names: Record<string, string> = {}): Result<PdfTextLine[]> {
    const lines: PdfTextLine[] = [];
    let runs: PdfTextRun[] = [];
    let characters = 0;
    const flush = (): void => {
        if (runs.some(run => run.text.trim())) { lines.push({ runs, rect: Union(runs.map(run => run.rect)) }); }
        runs = [];
    };
    for (const value of items) {
        if (!value || typeof value !== 'object' || !('str' in value)) { continue; }
        const item = value as { str: string; transform: number[]; width: number; height: number; fontName: string; hasEOL: boolean };
        const text = item.str.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, '');
        characters += text.length + 1;
        if (characters > remaining) {
            return Failure('This PDF exceeds the supported limit of 5 million extracted characters.');
        }
        const transform = item.transform;
        if (!transform || transform.length < 6 || !transform.every(Number.isFinite)) { continue; }
        const height = Math.max(Math.hypot(transform[2], transform[3]), Math.abs(item.height), 1);
        const width_axis = Math.max(Math.hypot(transform[0], transform[1]), 1);
        const ux = transform[0] / width_axis, uy = transform[1] / width_axis;
        const vx = transform[2] / height, vy = transform[3] / height;
        const ascent = Math.max(0.5, Math.min(1.2, styles[item.fontName]?.ascent ?? 0.8));
        const point = (along: number, up: number): number[] => [transform[4] + ux * along + vx * up,
            transform[5] + uy * along + vy * up];
        const rect = PdfRectangle(viewport, [point(0, height * ascent), point(item.width, height * ascent),
            point(0, -height * (1 - ascent)), point(item.width, -height * (1 - ascent))]);
        const previous = runs.at(-1);
        if (previous && (Math.abs(rect.y - previous.rect.y) > Math.max(rect.height, previous.rect.height) * 0.5
            || rect.x - previous.rect.x - previous.rect.width > 0.08
            || rect.x + rect.width < previous.rect.x - 0.02)) { flush(); }
        const last = runs.at(-1);
        if (last && !/\s$/u.test(last.text) && !/^\s/u.test(text)
            && rect.x - last.rect.x - last.rect.width > Math.max(rect.height, last.rect.height) * 0.15) {
            last.text += ' ';
        }
        const font = `${font_names[item.fontName] ?? ''} ${styles[item.fontName]?.fontFamily ?? ''}`;
        runs.push({ text, rect, font_size: height,
            ...(/bold|black|heavy|demi/iu.test(font) ? { bold: true } : {}),
            ...(/italic|oblique/iu.test(font) ? { italic: true } : {}) });
        if (item.hasEOL) { flush(); }
    }
    flush();
    return Success(OrderPdfLines(lines));
}

/** Infer two clearly separated columns; spanning headings divide the page into independent bands. */
export function OrderPdfLines(lines: PdfTextLine[]): PdfTextLine[] {
    const sorted = [...lines].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
    const result: PdfTextLine[] = [];
    let band: PdfTextLine[] = [];
    const flush = (): void => {
        const left = band.filter(line => line.rect.x + line.rect.width <= 0.51);
        const right = band.filter(line => line.rect.x >= 0.51);
        if (left.length >= 2 && right.length >= 2 && left.length + right.length === band.length
            && Math.max(...left.map(line => line.rect.x + line.rect.width)) + 0.02 <= Math.min(...right.map(line => line.rect.x))) {
            result.push(...left, ...right);
        } else { result.push(...band); }
        band = [];
    };
    for (const line of sorted) {
        if (line.rect.x < 0.51 && line.rect.x + line.rect.width > 0.51) {
            flush();
            result.push(line);
        } else { band.push(line); }
    }
    flush();
    return result;
}

/** Read image placement rather than decoded pixels: assets are crops of the original source. */
export function ExtractPdfImages(operators: { fnArray: number[]; argsArray: unknown[][] },
    ops: Record<string, number>, viewport: Viewport, page_number: number): PdfImage[] {
    const images: PdfImage[] = [];
    let matrix = [1, 0, 0, 1, 0, 0];
    const stack: Matrix[] = [];
    const readMatrix = (value: unknown): number[] | undefined => {
        if (!value || typeof value !== 'object' || !('length' in value) || value.length !== 6) { return undefined; }
        const result = Array.from(value as ArrayLike<number>);
        return result.every(Number.isFinite) ? result : undefined;
    };
    const add = (placement = matrix): void => {
        const point = (x: number, y: number): number[] => [placement[0] * x + placement[2] * y + placement[4],
            placement[1] * x + placement[3] * y + placement[5]];
        const rect = PdfRectangle(viewport, [point(0, 0), point(1, 0), point(0, 1), point(1, 1)]);
        if (rect.width * viewport.width < 2 || rect.height * viewport.height < 2) { return; }
        if (images.length >= 2000) { return; }
        images.push({ id: `pdf-page-${page_number}-image-${images.length + 1}`, rect });
    };
    for (let index = 0; index < operators.fnArray.length; index++) {
        const operation = operators.fnArray[index];
        const args = operators.argsArray[index] ?? [];
        if (operation === ops['save']) { stack.push([...matrix]); }
        else if (operation === ops['restore']) { matrix = stack.pop() ?? matrix; }
        else if (operation === ops['transform']) {
            const transform = readMatrix(args);
            if (transform) { matrix = MultiplyMatrix(matrix, transform); }
        }
        else if (operation === ops['paintFormXObjectBegin']) {
            stack.push([...matrix]);
            const transform = readMatrix(args[0]);
            if (transform) { matrix = MultiplyMatrix(matrix, transform); }
        } else if (operation === ops['paintFormXObjectEnd']) { matrix = stack.pop() ?? matrix; }
        else if (operation === ops['paintImageXObject'] || operation === ops['paintInlineImageXObject']
            || operation === ops['paintImageMaskXObject']) { add(); }
        else if (operation === ops['paintImageXObjectRepeat']) {
            const positions = args[3] as number[];
            for (let at = 0; at < positions.length; at += 2) {
                add(MultiplyMatrix(matrix, [args[1] as number, 0, 0, args[2] as number, positions[at], positions[at + 1]]));
            }
        } else if (operation === ops['paintImageMaskXObjectRepeat']) {
            const positions = args[5] as number[];
            for (let at = 0; at < positions.length; at += 2) {
                add(MultiplyMatrix(matrix, [args[1] as number, args[2] as number, args[3] as number,
                    args[4] as number, positions[at], positions[at + 1]]));
            }
        } else if (operation === ops['paintInlineImageXObjectGroup'] || operation === ops['paintImageMaskXObjectGroup']) {
            const entries = (operation === ops['paintInlineImageXObjectGroup'] ? args[1] : args[0]) as { transform: number[] }[];
            for (const entry of entries) add(MultiplyMatrix(matrix, entry.transform));
        } else if (operation === ops['beginGroup']) {
            // PDF.js uses group.matrix for clipping; the following form operation applies it.
            stack.push([...matrix]);
        } else if (operation === ops['endGroup']) { matrix = stack.pop() ?? matrix; }
    }
    return images;
}
