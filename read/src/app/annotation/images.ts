import type { Article, ArticleImage } from '../article/article';
import type { PdfDocumentSession } from '../article/pdf/pdf-document';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { Failure, Success, type Result } from '../common/result';
import type { LLMInputContent } from '../generation/interface/content';
import type { AnnotationContent } from './type/types';

const max_image_edge = 1600;
const max_page_edge = 2048;

function ReadImage(source: string, signal: AbortSignal): Promise<Result<HTMLImageElement>> {
    return new Promise(resolve => {
        if (signal.aborted) { resolve(Failure('Image read cancelled.')); return; }
        const image = new Image();
        const finish = (result: Result<HTMLImageElement>): void => {
            signal.removeEventListener('abort', abort);
            image.onload = image.onerror = null;
            resolve(result);
        };
        const abort = (): void => {
            finish(Failure('Image read cancelled.'));
            image.src = '';
        };
        image.crossOrigin = 'anonymous';
        image.onload = () => finish(image.naturalWidth && image.naturalHeight
            ? Success(image) : Failure('The article image is empty.'));
        image.onerror = () => finish(Failure('The article image could not be loaded.'));
        signal.addEventListener('abort', abort, { once: true });
        image.src = source;
    });
}

/** Convert the current batch's document images to model inputs. */
export async function ReadAnnotationImages(article: Article, content: AnnotationContent, signal: AbortSignal,
    pdf_document?: PdfDocumentSession): Promise<Result<LLMInputContent[]>> {
    const attachments: LLMInputContent[] = [];
    const pages = new Set(content.paragraphs.map(paragraph => paragraph.page_id));
    if (signal.aborted) { return Failure('Image read cancelled.'); }
    const pdf = pdf_document ? await pdf_document.GetDocument() : undefined;
    if (pdf && !pdf.ok) { return pdf; }
    for (const page_id of pages) {
        if (signal.aborted) { return Failure('Image read cancelled.'); }
        const section = article.sections.find(section => section.id === page_id);
        if (!section) { return Failure('The image source no longer belongs to this article.'); }
        if (pdf?.ok) {
            const image = await EncodePdfPage(pdf.value, section.pdf!.page.page_number, signal);
            if (!image.ok) { return image; }
            attachments.push({ type: 'input_text', text: `page_id=${JSON.stringify(page_id)} 的完整 PDF 页面截图` },
                { type: 'input_image', image_url: image.value, detail: 'high' });
            continue;
        }
        let text = content.paragraphs.filter(paragraph => paragraph.page_id === page_id)
            .map(paragraph => paragraph.text).join('\n');
        text = text.replace(/\{\{reference:([^{}\s]+)\}\}/gu,
            (token, id: string) => section.references.find(reference => reference.id === id)?.text ?? token);
        const ids = new Set(section.images.filter(image => text.includes(`{{image:${image.id}}}`)
            || text.includes(`(image:${image.id})`)).map(image => image.id));
        for (const id of ids) {
            const source = section.images.find(image => image.id === id);
            if (!source) { return Failure(`The article image ${id} has no readable source.`); }
            if (!source.url) { return Failure(`The article image ${id} has no readable source.`); }
            const image = await EncodeImage(source, signal);
            if (!image.ok) { return image; }
            attachments.push({ type: 'input_text', text: `page_id=${JSON.stringify(page_id)} 的图片 image:${id}`
                + (source.caption ? `，图注：${source.caption}` : source.alt ? `，替代文字：${source.alt}` : '') },
                { type: 'input_image', image_url: image.value, detail: 'high' });
        }
    }
    return Success(attachments);
}

async function EncodePdfPage(pdf: PDFDocumentProxy, page_number: number, signal: AbortSignal): Promise<Result<string>> {
    let page: PDFPageProxy | undefined;
    let canvas: HTMLCanvasElement | undefined;
    let task: RenderTask | undefined;
    const abort = (): void => task?.cancel();
    try {
        page = await pdf.getPage(page_number);
        if (signal.aborted) { return Failure('Image read cancelled.'); }
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: max_page_edge / Math.max(size.width, size.height) });
        canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        task = page.render({ canvas, viewport, background: '#ffffff' });
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) { task.cancel(); }
        await task.promise;
        if (signal.aborted) { return Failure('Image read cancelled.'); }
        return Success(canvas.toDataURL('image/jpeg', 0.9));
    } catch {
        return Failure(signal.aborted ? 'Image read cancelled.' : 'The PDF page could not be rendered.');
    } finally {
        signal.removeEventListener('abort', abort);
        if (canvas) { canvas.width = canvas.height = 0; }
        page?.cleanup();
    }
}

export async function EncodeImage(source: ArticleImage, signal: AbortSignal): Promise<Result<string>> {
    const loaded = await ReadImage(source.url!, signal);
    if (!loaded.ok) { return loaded; }
    const image = loaded.value;
    const scale = Math.min(1, max_image_edge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    try {
        if (signal.aborted) { return Failure('Image read cancelled.'); }
        const context = canvas.getContext('2d');
        if (!context) { return Failure('The article image could not be prepared.'); }
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return Success(canvas.toDataURL('image/jpeg', 0.9));
    } catch {
        return Failure('The article image could not be read. Check that its source permits image access.');
    } finally {
        canvas.width = canvas.height = 0;
    }
}
