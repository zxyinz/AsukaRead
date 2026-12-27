export interface ArticlePdfPage {
    page_number: number;
    width: number;
    height: number;
}

export interface ArticleAsset {
    id: string;
    mime_type: string;
}

/** Coordinates in the rotated, cropped PDF viewport, normalized to [0, 1], from the top left. */
export interface ArticleRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export type ArticleBuildinStyle =
    | 'title' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'normal'
    | 'bold' | 'italic' | 'underline' | 'strikethrough' | 'highlight'
    | 'inline_code' | 'code_block' | 'blockquote' | 'link' | 'table_header';

export interface ArticleDecorationStyle {
    font_size?: number;
    font_unit?: 'pt' | 'px' | 'em';
    color?: string;
    background_color?: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
}

export interface ArticleDecoration {
    /** UTF-16 offsets in content, using the half-open range [start, end). */
    start: number;
    end: number;
    /** Named preset; explicit style properties override its defaults. */
    buildin?: ArticleBuildinStyle;
    style: ArticleDecorationStyle;
}

export interface ArticleImage {
    /** 在原文页或章节内唯一，名称和替代文字不作为标识。 */
    id: string;
    alt: string;
    url?: string;
    asset?: ArticleAsset;
    title?: string;
    caption?: string;
}

export interface ArticleReference {
    id: string;
    text: string;
    url?: string;
    target?: { section_id?: string; page_number?: number };
    title?: string;
}

export interface ArticleExtra {
    id: string;
    kind: 'footnote' | 'caption' | 'sidebar' | 'unknown';
    content: string;
}

export interface ArticleSourceSpan {
    /** UTF-16 offsets in content, using the half-open range [start, end). */
    start: number;
    end: number;
    page_number: number;
    rects: ArticleRect[];
}

/** One coarse PDF layout region, referencing its Markdown in section.content. */
export interface ArticlePdfLayoutBlock {
    start: number;
    end: number;
    rect: ArticleRect;
    font_size: number;
}

export enum ArticleSectionType {
    PAGE = 'page',
    CHAPTER = 'chapter',
}

/** 一页 PDF 或一个正文章节。 */
export interface ArticleSection {
    id: string;
    type: ArticleSectionType;
    title?: string;
    /** Markdown in reading order for Markdown/PDF/EPUB articles; literal text for plain text articles. */
    content: string;
    /** PDF page furniture, kept separate from the body used for analysis. */
    header: string;
    footer: string;
    other: ArticleExtra[];
    decorations: ArticleDecoration[];
    images: ArticleImage[];
    references: ArticleReference[];
    pdf?: {
        page: ArticlePdfPage;
        source_spans: ArticleSourceSpan[];
        /** Placement metadata stays outside the Markdown sent for analysis. */
        layout_blocks: ArticlePdfLayoutBlock[];
    };
}

export interface Article {
    id: string;
    name: string;
    format: 'text' | 'markdown' | 'pdf' | 'epub';
    sections: ArticleSection[];
    is_image_heavy?: boolean;
    /** Original browser-owned bytes; copy before transferring to a PDF worker. */
    pdf?: ArrayBuffer;
    author?: string;
    subtitle?: string;
    /** Publication artwork kept outside the reading order. */
    cover?: ArticleImage;
}

