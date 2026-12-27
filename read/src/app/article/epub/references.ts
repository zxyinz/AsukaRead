import { MarkdownElement, MarkdownParser, type MarkdownParserExtension } from '../../viewer/markdown/markdown';
import type { ArticleSection, ArticleReference } from '../article';
import { MarkdownDecorations } from '../markdown-decoration';

/** Keep labels readable when navigation-only chapters have been excluded from the book. */
export function RemoveMissingChapterReferences(sections: ArticleSection[]): void {
    const retained = new Set(sections.map(section => section.id));
    for (const section of sections) {
        const references = new Map(section.references.map(reference => [reference.id, reference]));
        const removed = new Map(section.references.filter(reference => reference.target?.section_id !== undefined
            && !retained.has(reference.target.section_id)).map(reference => [reference.id, reference]));
        if (!removed.size) { continue; }
        const images = new Set(section.images.map(image => image.id));
        const expand = (source: string, resolving = new Set<string>()): string => {
            const replacements = new Map<MarkdownElement, ArticleReference>();
            const resources: MarkdownParserExtension = {
                inline(content, index) {
                    if (!content.startsWith('{{', index)) { return undefined; }
                    const match = /^\{\{(image|reference):([A-Za-z0-9_-]+)\}\}/u.exec(content.slice(index));
                    if (!match || !(match[1] === 'image' ? images : references).has(match[2])) { return undefined; }
                    const element = new MarkdownElement('text');
                    const reference = match[1] === 'reference' && removed.get(match[2]);
                    if (reference) { replacements.set(element, reference); }
                    return { length: match[0].length, element };
                },
            };
            const edits: { start: number; end: number; text: string }[] = [];
            const visit = (elements: readonly MarkdownElement[]): void => {
                for (const element of elements) {
                    const reference = replacements.get(element);
                    const start = element.source_ranges[0]?.start;
                    const end = element.source_ranges.at(-1)?.end;
                    if (reference && start !== undefined && end !== undefined) {
                        const text = resolving.has(reference.id) || resolving.size >= 32
                            ? '' : expand(reference.text, new Set([...resolving, reference.id]));
                        edits.push({ start, end, text });
                    }
                    visit(element.childs);
                }
            };
            visit(MarkdownParser(source, { track_source: true, extensions: [resources] }));
            edits.sort((left, right) => left.start - right.start);
            const output: string[] = [];
            let position = 0;
            for (const edit of edits) {
                output.push(source.slice(position, edit.start), edit.text);
                position = edit.end;
            }
            output.push(source.slice(position));
            return output.join('');
        };
        section.content = expand(section.content);
        section.references = section.references.filter(reference => !removed.has(reference.id));
        for (const reference of section.references) {
            reference.text = expand(reference.text);
        }
        section.decorations = MarkdownDecorations(section);
    }
}
