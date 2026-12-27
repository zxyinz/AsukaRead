export interface PdfPage {
    page_number: number;
    /** Display dimensions at scale 1, including the PDF's page rotation. */
    width: number;
    height: number;
    /** Positioned extraction, in the rotated/cropped viewport's normalized coordinates. */
    lines: PdfTextLine[];
    links: PdfLink[];
    images: PdfImage[];
}

export interface PdfRect { x: number; y: number; width: number; height: number; }

export interface PdfTextRun {
    text: string;
    rect: PdfRect;
    font_size: number;
    bold?: boolean;
    italic?: boolean;
}

export interface PdfTextLine { runs: PdfTextRun[]; rect: PdfRect; }

export interface PdfLink {
    rect: PdfRect;
    url?: string;
    page_number?: number;
    title?: string;
}

/** The image is loaded by rendering this region of the retained original PDF. */
export interface PdfImage { id: string; rect: PdfRect; url?: string; }

export interface ParsedPdf {
    title?: string;
    author?: string;
    cover_url?: string;
    pages: PdfPage[];
}

export const max_pdf_bytes = 50 * 1024 * 1024;
export const max_pdf_pages = 1000;
export const max_pdf_characters = 5_000_000;
