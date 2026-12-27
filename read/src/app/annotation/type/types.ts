export interface TextPosition {
    section_id: string;
    offset: number;
}

/** 原文页或章节及其段落编号从 1 开始。 */
export interface AnnotationLocation {
    section_id: number;
    paragraph_id: number;
}

export interface AnnotationParagraph {
    page_id: string;
    location: AnnotationLocation;
    text: string;
}

/** 同一次输入只包含完整的段落。 */
export interface AnnotationContent {
    paragraphs: AnnotationParagraph[];
    end: TextPosition;
}
