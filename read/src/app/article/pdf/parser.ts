import type { PDFDocumentLoadingTask, PDFWorker } from 'pdfjs-dist';
import { CreatePdfWorker, LoadPdfLibrary, PdfAssetUrl } from './pdf-library';
import { Failure, Success, type Result } from '../../common/result';
import { max_pdf_bytes, max_pdf_characters, max_pdf_pages, type ParsedPdf, type PdfPage, type PdfLink } from './type';
import { ExtractPdfImages, ExtractPdfLines, PdfRectangle } from './layout';

const pdf_cover_width = 600;

function MetadataText(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const text = value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').replace(/\s+/gu, ' ').trim();
    return text && !/^(?:untitled|unknown|none|anonymous)$/iu.test(text) ? text : undefined;
}

/** Optional PDF.js extraction can fail while the original page remains renderable. */
async function OptionalPdfValue<T>(operation: () => Promise<T>): Promise<T | undefined> {
    try {
        return await operation();
    } catch {
        return undefined;
    }
}

/** Parse page geometry and optional readable text without altering the original PDF source. */
export async function ParsePdf(data: ArrayBuffer): Promise<Result<ParsedPdf>> {
    if (!data.byteLength) {
        return Failure('The PDF file is empty.');
    }
    if (data.byteLength > max_pdf_bytes) {
        return Failure('PDF files must be 50 MB or smaller.');
    }
    let worker: Worker | undefined;
    let pdf_worker: PDFWorker | undefined;
    let loading: PDFDocumentLoadingTask | undefined;
    try {
        const library = await LoadPdfLibrary();
        if (!library.ok) {
            return library;
        }
        const pdfjs = library.value;
        const created_worker = CreatePdfWorker();
        if (!created_worker.ok) {
            return created_worker;
        }
        worker = created_worker.value;
        pdf_worker = pdfjs.PDFWorker.create({ port: worker, verbosity: 0 });
        loading = pdfjs.getDocument({
            data: new Uint8Array(data.slice(0)),
            worker: pdf_worker,
            verbosity: 0,
            disableFontFace: true,
            // PDF.js otherwise clears font data after binding, including bold/italic getters.
            fontExtraProperties: true,
            useSystemFonts: false,
            useWorkerFetch: false,
            enableXfa: false,
            disableWorkerRendering: true,
            cMapPacked: true,
            cMapUrl: PdfAssetUrl('cmaps'),
            standardFontDataUrl: PdfAssetUrl('standard_fonts'),
            wasmUrl: PdfAssetUrl('wasm'),
            stopAtErrors: true,
        });
        const document = await loading.promise;
        if (document.numPages > max_pdf_pages) {
            return Failure('PDF files must contain 1000 pages or fewer.');
        }
        const parsed: ParsedPdf = { pages: [] };
        const metadata = await OptionalPdfValue(() => document.getMetadata());
        if (metadata) {
            const info = metadata.info as Record<string, unknown>;
            const title = MetadataText(info['Title']) ?? MetadataText(metadata.metadata?.get('dc:title'));
            const author = MetadataText(info['Author']) ?? MetadataText(metadata.metadata?.get('dc:creator'));
            if (title) {
                parsed.title = title;
            }
            if (author) {
                parsed.author = author;
            }
        }
        let characters = 0;
        for (let number = 1; number <= document.numPages; number++) {
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            const page = await document.getPage(number);
            try {
                const viewport = page.getViewport({ scale: 1 });
                if (!Number.isFinite(viewport.width) || !Number.isFinite(viewport.height)
                    || viewport.width <= 0 || viewport.height <= 0) {
                    return Failure('This PDF contains an invalid page size.');
                }
                const extracted: PdfPage = { page_number: number, width: viewport.width, height: viewport.height,
                    lines: [], links: [], images: [] };
                extracted.images = await OptionalPdfValue(async () => {
                    const operators = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
                    return ExtractPdfImages(operators, pdfjs.OPS, viewport, number);
                }) ?? [];
                for (const image of extracted.images) {
                    await new Promise<void>(resolve => setTimeout(resolve, 0));
                    const width = image.rect.width * viewport.width;
                    const height = image.rect.height * viewport.height;
                    const image_viewport = page.getViewport({ scale: Math.min(2, 1600 / Math.max(width, height)) });
                    const canvas = globalThis.document.createElement('canvas');
                    canvas.width = Math.max(1, Math.floor(image.rect.width * image_viewport.width));
                    canvas.height = Math.max(1, Math.floor(image.rect.height * image_viewport.height));
                    try {
                        await page.render({ canvas, viewport: image_viewport, background: '#ffffff',
                            transform: [1, 0, 0, 1, -image.rect.x * image_viewport.width, -image.rect.y * image_viewport.height] }).promise;
                        image.url = canvas.toDataURL('image/jpeg', 0.9);
                    } finally { canvas.width = canvas.height = 0; }
                }
                const content = await OptionalPdfValue(() => page.getTextContent());
                if (content) {
                    const font_names = await OptionalPdfValue(async () => {
                        const names: Record<string, string> = {};
                        for (const name of Object.keys(content.styles)) {
                            if (!page.commonObjs.has(name)) {
                                continue;
                            }
                            const font = page.commonObjs.get(name) as { name?: string; bold?: boolean; black?: boolean; italic?: boolean };
                            // FontFaceObject exposes style getters rather than the original font name.
                            names[name] = [font.name ?? '', font.bold ? 'bold' : '', font.black ? 'black' : '',
                                font.italic ? 'italic' : ''].join(' ');
                        }
                        return names;
                    }) ?? {};
                    const lines = ExtractPdfLines(content.items, content.styles, viewport, max_pdf_characters - characters, font_names);
                    if (!lines.ok) {
                        return lines;
                    }
                    extracted.lines = lines.value;
                    const page_characters = extracted.lines.reduce((count, line) => count
                        + line.runs.reduce((length, run) => length + run.text.length, 0) + 1, 0);
                    if (page_characters > max_pdf_characters - characters) {
                        return Failure('This PDF exceeds the supported limit of 5 million extracted characters.');
                    }
                    characters += page_characters;
                }
                const annotations = await OptionalPdfValue(() => page.getAnnotations());
                for (const annotation of annotations ?? []) {
                    if (annotation.subtype !== 'Link' || !Array.isArray(annotation.rect)) {
                        continue;
                    }
                    const [x1, y1, x2, y2] = annotation.rect as number[];
                    const link: PdfLink = { rect: PdfRectangle(viewport, [[x1, y1], [x2, y2]]) };
                    if (typeof annotation.url === 'string') {
                        link.url = annotation.url;
                    } else if (annotation.dest) {
                        const destination_page = await OptionalPdfValue(async () => {
                            const destination = typeof annotation.dest === 'string'
                                ? await document.getDestination(annotation.dest) : annotation.dest;
                            if (!Array.isArray(destination) || !destination.length) {
                                return undefined;
                            }
                            return typeof destination[0] === 'number' ? destination[0] + 1
                                : (await document.getPageIndex(destination[0])) + 1;
                        });
                        if (destination_page !== undefined) {
                            link.page_number = destination_page;
                        }
                    }
                    if (link.url || link.page_number) {
                        extracted.links.push(link);
                    }
                }
                if (number === 1) {
                    const cover_viewport = page.getViewport({ scale: pdf_cover_width / viewport.width });
                    const canvas = globalThis.document.createElement('canvas');
                    canvas.width = Math.ceil(cover_viewport.width);
                    canvas.height = Math.ceil(cover_viewport.height);
                    await page.render({ canvas, viewport: cover_viewport, background: '#ffffff' }).promise;
                    parsed.cover_url = canvas.toDataURL('image/png');
                }
                parsed.pages.push(extracted);
            } finally {
                page.cleanup();
            }
        }
        return Success(parsed);
    } catch (error) {
        if (error instanceof Error && error.name === 'PasswordException') {
            return Failure('This PDF is password protected. Import an unlocked copy.');
        }
        return Failure('This PDF could not be read. It may be damaged or unsupported.');
    } finally {
        // Failed PDF.js cleanup must not replace a useful import result or validation message.
        await OptionalPdfValue(async () => loading?.destroy());
        pdf_worker?.destroy();
        worker?.terminate();
    }
}
