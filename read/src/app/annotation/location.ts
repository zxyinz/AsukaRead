import type { ArticleSection } from '../article/article';
import type { AnnotationLocation } from './type/types';

export interface ParagraphRange {
    paragraph_id: number;
    /** Internal source offsets used by the reader, never sent as annotation coordinates. */
    start: number;
    end: number;
}

const paragraphs = new WeakMap<ArticleSection, { content: string; ranges: readonly ParagraphRange[] }>();

/** Assign stable one-based paragraph numbers from the complete chapter/page source. */
export function GetParagraphs(section: ArticleSection): readonly ParagraphRange[] {
    const cached = paragraphs.get(section);
    if (cached?.content === section.content) { return cached.ranges; }
    const ranges: ParagraphRange[] = [];
    let start = 0;
    const Add = (end: number, next: number): void => {
        const text = section.content.slice(start, end).trimEnd();
        if (text.trim()) {
            ranges.push({ paragraph_id: ranges.length + 1, start, end: start + text.length });
        }
        start = next;
    };
    // A single newline is a soft wrap, including a single CRLF pair.
    for (const separator of section.content.matchAll(/\r?\n[\t ]*\r?\n|\r[\t ]*\r/gu)) {
        Add(separator.index, separator.index + separator[0].length);
    }
    if (start < section.content.length) { Add(section.content.length, section.content.length); }
    paragraphs.set(section, { content: section.content, ranges });
    return ranges;
}

/** Map public chapter/page and paragraph coordinates back to the reader's source. */
export function ResolveAnnotationLocation(location: AnnotationLocation, sections: readonly ArticleSection[]):
    { section: ArticleSection; start: number; end: number } | undefined {
    if (!Number.isSafeInteger(location.section_id) || location.section_id < 1
        || !Number.isSafeInteger(location.paragraph_id) || location.paragraph_id < 1) { return undefined; }
    const section = sections[location.section_id - 1];
    if (!section) { return undefined; }
    const paragraphs = GetParagraphs(section);
    const paragraph = paragraphs[location.paragraph_id - 1];
    if (paragraph) { return { section, start: paragraph.start, end: paragraph.end }; }
    return section.pdf && !paragraphs.length && location.paragraph_id === 1
        ? { section, start: 0, end: section.content.length } : undefined;
}
