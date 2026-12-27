import { MarkdownElement, MarkdownParser, type MarkdownElementType, type MarkdownParserExtension } from '../viewer/markdown/markdown';
import type { ArticleBuildinStyle, ArticleDecoration, ArticleImage, ArticleReference } from './article';
import { NormalizeDecorations } from './article-decoration';

const markdown_styles: Partial<Record<MarkdownElementType, ArticleBuildinStyle>> = {
    H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h4', H5: 'h5', H6: 'h6',
    paragraph: 'normal', list_item: 'normal', table_cell: 'normal',
    bold: 'bold', italic: 'italic', strikethrough: 'strikethrough', highlight: 'highlight',
    inline_code: 'inline_code', code_block: 'code_block', blockquote: 'blockquote',
    url: 'link', table_header: 'table_header',
};

interface MarkdownSource {
    content: string;
    images: ArticleImage[];
    references: ArticleReference[];
}

/** 标记正文中各类样式所在的范围。 */
export function MarkdownDecorations(section: MarkdownSource): ArticleDecoration[] {
    const images = new Set(section.images.map(image => image.id));
    const references = new Set(section.references.map(reference => reference.id));
    const resources: MarkdownParserExtension = {
        inline(content, index) {
            if (!content.startsWith('{{', index)) {
                return undefined;
            }
            const match = /^\{\{(image|reference):([A-Za-z0-9_-]+)\}\}/u.exec(content.slice(index));
            if (!match || !(match[1] === 'image' ? images : references).has(match[2])) {
                return undefined;
            }
            return { length: match[0].length, element: new MarkdownElement(match[1] === 'image' ? 'image' : 'url') };
        },
    };
    const decorations: ArticleDecoration[] = [];
    const visit = (elements: readonly MarkdownElement[]): void => {
        for (const element of elements) {
            const buildin = markdown_styles[element.type];
            if (buildin) {
                for (const range of element.source_ranges) {
                    decorations.push({ ...range, buildin, style: {} });
                }
            }
            visit(element.childs);
        }
    };
    visit(MarkdownParser(section.content, { track_source: true, extensions: [resources] }));
    return NormalizeDecorations(decorations);
}
