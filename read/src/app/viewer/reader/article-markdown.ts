import { MarkdownElement, MarkdownInlineParser, MarkdownParser, type MarkdownParserExtension, type MarkdownParserOptions } from '../markdown/markdown';
import type { Article, ArticleSection } from '../../article/article';

function TitleText(element: MarkdownElement): string | undefined {
    if (element.type === 'text' || element.type === 'inline_code') {
        return element.content;
    }
    if (element.type === 'line_break') {
        return ' ';
    }
    if (!['paragraph', 'bold', 'italic', 'strikethrough', 'highlight', 'url'].includes(element.type)) {
        return undefined;
    }
    let text = '';
    for (const child of element.childs) {
        const content = TitleText(child);
        if (content === undefined) {
            return undefined;
        }
        text += content;
    }
    return text;
}

function VisibleElement(element: MarkdownElement): boolean {
    if (element.type === 'line_break') {
        return false;
    }
    if (element.type === 'text') {
        return !!element.content.trim();
    }
    if (element.type === 'paragraph') {
        return element.childs.some(VisibleElement);
    }
    return true;
}

/** Display the structured EPUB chapter title without repeating its original body heading. */
export function ArticleBodyElements(format: Article['format'], elements: readonly MarkdownElement[], title?: string): MarkdownElement[] {
    if (format !== 'epub' || !title?.trim()) {
        return [...elements];
    }
    const opening_index = elements.findIndex(VisibleElement);
    const opening = elements[opening_index];
    if (!opening) {
        return [...elements];
    }
    const normalize = (text: string): string => text.replace(/\s+/gu, ' ').trim();
    const text = opening.type === 'paragraph' ? TitleText(opening) : undefined;
    const has_title = /^H[1-6]$/u.test(opening.type) || text !== undefined && normalize(text) === normalize(title);
    return elements.filter((_, index) => !has_title || index !== opening_index);
}

/** Resolve only article-owned resource tokens, leaving authored code and unknown tokens literal. */
export function ArticleMarkdown(section: ArticleSection, options: Pick<MarkdownParserOptions, 'soft_line_breaks'> = {}): MarkdownElement[] {
    const images = new Map(section.images.map(image => [image.id, image]));
    const references = new Map(section.references.map(reference => [reference.id, reference]));
    const resolving = new Set<string>();
    const extension: MarkdownParserExtension = {
        inline(content, index) {
            if (!content.startsWith('{{', index)) { return undefined; }
            const match = /^\{\{(image|reference):([A-Za-z0-9_-]+)\}\}/u.exec(content.slice(index));
            if (!match || resolving.has(match[0]) || resolving.size >= 32) { return undefined; }
            if (match[1] === 'image') {
                const image = images.get(match[2]);
                if (!image) { return undefined; }
                return { length: match[0].length, element: image.url !== undefined
                    ? new MarkdownElement('image', image.alt, [], { source: image.url, alternative: image.alt })
                    : new MarkdownElement('text', image.caption || image.alt || '[Image]') };
            }
            const reference = references.get(match[2]);
            if (!reference) { return undefined; }
            resolving.add(match[0]);
            const children = MarkdownInlineParser(reference.text, { extensions: [extension] });
            resolving.delete(match[0]);
            const href = reference.url ?? (reference.target?.section_id ? `#${reference.target.section_id}`
                : reference.target?.page_number ? `#page-${reference.target.page_number}` : undefined);
            return { length: match[0].length, element: href !== undefined
                ? new MarkdownElement('url', reference.text, children, { href })
                : new MarkdownElement('text', reference.text) };
        },
    };
    const elements = MarkdownParser(section.content, { ...options, extensions: [extension], track_source: true });
    const resolve = (nodes: readonly MarkdownElement[]): void => {
        for (const node of nodes) {
            if (node.type === 'image' && node.attributes.source?.startsWith('image:')) {
                const image = images.get(node.attributes.source.slice(6));
                if (image?.url) { node.attributes.source = image.url; }
            }
            resolve(node.childs);
        }
    };
    resolve(elements);
    return elements;
}
