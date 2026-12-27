import type { ArticleDecoration, ArticleDecorationStyle } from './article';

function DefinedStyle(style: ArticleDecorationStyle): ArticleDecorationStyle {
    return Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined));
}

function StyleKey(decoration: ArticleDecoration): string {
    const properties = Object.entries(decoration.style).sort(([left], [right]) => left.localeCompare(right));
    return JSON.stringify([decoration.buildin ?? null, properties]);
}

/**
 * Keep the latest exact duplicate so later overrides retain their precedence.
 * Only adjacent layers with identical presets and overrides can be coalesced;
 * merging across another layer could change the result of an overlap.
 */
export function NormalizeDecorations(decorations: readonly ArticleDecoration[]): ArticleDecoration[] {
    const reversed: { decoration: ArticleDecoration; style_key: string; range_key: string }[] = [];
    const seen = new Set<string>();
    for (let index = decorations.length - 1; index >= 0; index--) {
        const source = decorations[index];
        if (!Number.isSafeInteger(source.start) || !Number.isSafeInteger(source.end) || source.start < 0 || source.end <= source.start) {
            continue;
        }
        const decoration: ArticleDecoration = { ...source, style: DefinedStyle(source.style) };
        const style_key = StyleKey(decoration);
        let range_key = JSON.stringify([decoration.start, decoration.end, style_key]);
        if (seen.has(range_key)) {
            continue;
        }
        while (reversed.length > 0) {
            const next = reversed[reversed.length - 1];
            if (next.style_key !== style_key || next.decoration.start > decoration.end || decoration.start > next.decoration.end) {
                break;
            }
            reversed.pop();
            seen.delete(next.range_key);
            decoration.start = Math.min(decoration.start, next.decoration.start);
            decoration.end = Math.max(decoration.end, next.decoration.end);
            range_key = JSON.stringify([decoration.start, decoration.end, style_key]);
            if (seen.has(range_key)) {
                break;
            }
        }
        if (!seen.has(range_key)) {
            seen.add(range_key);
            reversed.push({ decoration, style_key, range_key });
        }
    }
    return reversed.reverse().map(entry => entry.decoration);
}
