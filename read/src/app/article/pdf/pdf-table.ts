import type { ArticleRect, ArticleSection } from '../article';

export interface PdfTableRun { start: number; end: number; text: string; rect: ArticleRect; }
export interface PdfTableCell { column: number; colspan: number; runs: PdfTableRun[]; }
export interface PdfTableBlock {
    start: number;
    end: number;
    columns: number;
    header_rows: number;
    rows: PdfTableCell[][];
}
interface Cell { left: number; right: number; runs: PdfTableRun[]; }
interface Row { y: number; runs: PdfTableRun[]; cells: Cell[]; }
const cache = new WeakMap<ArticleSection, PdfTableBlock[]>();

function Plain(text: string): string { return text.replace(/\\([\\`*_{}\[\]()#+\-.!|~=$<>])/gu, '$1'); }

function Cells(runs: readonly PdfTableRun[], gap: number): Cell[] {
    const cells: Cell[] = [];
    for (const run of [...runs].sort((a, b) => a.rect.x - b.rect.x)) {
        const last = cells.at(-1);
        if (last && run.rect.x - last.right < gap) {
            last.runs.push(run);
            last.right = Math.max(last.right, run.rect.x + run.rect.width);
        } else { cells.push({ left: run.rect.x, right: run.rect.x + run.rect.width, runs: [run] }); }
    }
    return cells;
}

/** 从重复的行列对齐恢复表格；正文保持不变，输出仍引用原始字符范围。 */
export function PdfTableBlocks(section: ArticleSection): PdfTableBlock[] {
    const cached = cache.get(section);
    if (cached) { return cached; }
    const blocks = DetectTables(section);
    cache.set(section, blocks);
    return blocks;
}

function DetectTables(section: ArticleSection): PdfTableBlock[] {
    if (!section.pdf) { return []; }
    const runs = section.pdf.source_spans.flatMap(span => span.rects.length === 1
        ? [{ start: span.start, end: span.end, text: section.content.slice(span.start, span.end), rect: span.rects[0] }] : [])
        .filter(run => run.text.trim() && !run.text.includes('{{image:') && run.rect.height > 0);
    if (runs.length < 6) { return []; }
    const heights = new Map<number, number>();
    for (const run of runs) {
        const key = Math.round(run.rect.height * 10000) / 10000;
        heights.set(key, (heights.get(key) ?? 0) + run.text.length);
    }
    const height = [...heights].sort((a, b) => b[1] - a[1])[0][0];
    const horizontal = height * section.pdf.page.height / section.pdf.page.width;
    const rows: Row[] = [];
    const small: PdfTableRun[] = [];
    for (const run of [...runs].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)) {
        if (run.rect.height < height * 0.85) { small.push(run); continue; }
        const center = run.rect.y + run.rect.height / 2;
        const row = rows.find(row => Math.abs(row.y - center) < height * 0.34);
        if (row) { row.runs.push(run); }
        else { rows.push({ y: center, runs: [run], cells: [] }); }
    }
    for (const run of small) {
        const center = run.rect.y + run.rect.height / 2;
        const nearest = [...rows].sort((a, b) => Math.abs(a.y - center) - Math.abs(b.y - center))[0];
        if (nearest && Math.abs(nearest.y - center) < height * 0.85) { nearest.runs.push(run); }
    }
    rows.sort((a, b) => a.y - b.y);
    for (const row of rows) { row.cells = Cells(row.runs, horizontal * 0.8); }
    const blocks: PdfTableBlock[] = [];
    for (let index = 0; index < rows.length; index++) {
        if (rows[index].cells.length < 2) { continue; }
        const group: Row[] = [rows[index]];
        let last = index;
        for (let next = index + 1; next < rows.length; next++) {
            if (rows[next].y - rows[next - 1].y > height * 3.6) { break; }
            if (rows[next].cells.length < 2) {
                const continuation = rows[next + 1]?.cells.length >= 2
                    && rows[next + 1].y - rows[next].y < height * 2.5;
                if (!continuation) { break; }
            }
            group.push(rows[next]);
            last = next;
        }
        if (group.length < 3) { continue; }
        const numeric = (row: Row): boolean => row.cells.some(cell => {
            const text = Plain(cell.runs.map(run => run.text).join('')).trim();
            return /^[+−-]?\d|^O\s*\(/u.test(text);
        });
        const source_start = Math.min(...group.flatMap(row => row.runs.map(run => run.start)));
        const caption = /(?:^|\n)(?:Table|表)\s*(?:\d+|[IVX]+)\s*[:.：]/imu
            .test(section.content.slice(Math.max(0, source_start - 800), source_start));
        if (group.filter(numeric).length < 2 && !caption) { continue; }
        const seed = [...group].sort((a, b) => b.cells.length - a.cells.length)[0];
        const centers = seed.cells.map(cell => (cell.left + cell.right) / 2);
        if (centers.length < 2 || centers.length > 24) { continue; }
        const first_data = group.findIndex(numeric);
        const header_rows = Math.min(4, Math.max(0, first_data));
        const mapped: PdfTableCell[][] = [];
        let aligned = 0, count = 0;
        for (const row of group) {
            const cells: PdfTableCell[] = [];
            for (const cell of row.cells) {
                const center = (cell.left + cell.right) / 2;
                let column = 0, colspan = 1, score = Infinity;
                for (let col = 0; col < centers.length; col++) {
                    const distance = Math.abs(center - centers[col]);
                    if (distance < score) { column = col; colspan = 1; score = distance; }
                    for (let span = 2; span <= 3 && col + span <= centers.length; span++) {
                        if (cell.left < centers[col] - horizontal * 3 || cell.right > centers[col + span - 1] + horizontal * 3) { continue; }
                        const middle = (centers[col] + centers[col + span - 1]) / 2;
                        const distance = Math.abs(center - middle) + horizontal * 0.15 * (span - 1);
                        if (distance < score) { column = col; colspan = span; score = distance; }
                    }
                }
                const covered = centers.flatMap((center, col) => center >= cell.left && center <= cell.right ? [col] : []);
                if (covered.length > 1) {
                    const first = covered[0], final = covered.at(-1)!;
                    const occupied = row.cells.some(other => other !== cell
                        && (other.left + other.right) / 2 >= centers[first] && (other.left + other.right) / 2 <= centers[final]);
                    if (!occupied) { column = first; colspan = final - first + 1; score = 0; }
                }
                const collision = cells.some(existing => column < existing.column + existing.colspan && column + colspan > existing.column);
                if (collision) { continue; }
                cells.push({ column, colspan, runs: cell.runs });
                if (score < horizontal * 1.5) { aligned++; }
                count++;
            }
            mapped.push(cells.sort((a, b) => a.column - b.column));
        }
        if (!count || aligned / count < 0.7 || mapped.some(row => row.length === 0)) { continue; }
        for (let row = mapped.length - 1; row > header_rows; row--) {
            const only = mapped[row][0];
            if (mapped[row].length !== 1 || numeric(group[row])) { continue; }
            const previous = mapped[row - 1];
            if (previous.some(cell => only.column < cell.column + cell.colspan && only.column + only.colspan > cell.column)) { continue; }
            previous.push(only);
            previous.sort((a, b) => a.column - b.column);
            mapped.splice(row, 1);
        }
        const source = group.flatMap(row => row.runs);
        const retained = new Set(mapped.flatMap(row => row.flatMap(cell => cell.runs)));
        if (source.some(run => !retained.has(run))) { continue; }
        const start = Math.min(...source.map(run => run.start));
        const end = Math.max(...source.map(run => run.end));
        if (section.content.slice(start, end).includes('{{image:')) { continue; }
        // A source interval must not silently consume unrelated text from another column.
        if (runs.some(run => run.start >= start && run.end <= end && !source.includes(run))) { continue; }
        blocks.push({ start, end, columns: centers.length, header_rows, rows: mapped });
        index = last;
    }
    return blocks;
}
