import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFWorker } from 'pdfjs-dist';
import { Failure, Success, type Result } from '../../common/result';
import { CreatePdfWorker, LoadPdfLibrary, PdfAssetUrl } from './pdf-library';

/** One original PDF and one worker are shared by every visible page in a reader. */
export class PdfDocumentSession {
    private promise?: Promise<Result<PDFDocumentProxy>>;
    private loading?: PDFDocumentLoadingTask;
    private pdf_worker?: PDFWorker;
    private worker?: Worker;
    private destroyed = false;

    constructor(private readonly source: ArrayBuffer) {}

    GetDocument(): Promise<Result<PDFDocumentProxy>> {
        if (this.destroyed) { return Promise.resolve(Failure('This PDF reader is closed.')); }
        if (this.promise) { return this.promise; }
        const promise = this.Load().then(result => {
            if (!result.ok && this.promise === promise) { this.promise = undefined; }
            return result;
        });
        this.promise = promise;
        return promise;
    }

    private async Load(): Promise<Result<PDFDocumentProxy>> {
        const library = await LoadPdfLibrary();
        if (!library.ok) { return library; }
        if (this.destroyed) { return Failure('This PDF reader is closed.'); }
        const worker = CreatePdfWorker();
        if (!worker.ok) { return worker; }
        this.worker = worker.value;
        const pdfjs = library.value;
        try {
            this.pdf_worker = pdfjs.PDFWorker.create({ port: this.worker, verbosity: 0 });
            this.loading = pdfjs.getDocument({
                // PDF.js transfers its input to the worker. Keep the original available for reopening.
                data: new Uint8Array(this.source.slice(0)),
                worker: this.pdf_worker,
                verbosity: 0,
                enableXfa: false,
                useWorkerFetch: false,
                disableWorkerRendering: true,
                cMapUrl: PdfAssetUrl('cmaps'),
                cMapPacked: true,
                standardFontDataUrl: PdfAssetUrl('standard_fonts'),
                wasmUrl: PdfAssetUrl('wasm'),
            });
            const document = await this.loading.promise;
            if (this.destroyed) { return Failure('This PDF reader is closed.'); }
            return Success(document);
        } catch (error) {
            this.Release();
            return Failure(error instanceof Error ? error.message : 'This PDF could not be opened. Please try again.');
        }
    }

    Destroy(): void {
        if (this.destroyed) { return; }
        this.destroyed = true;
        this.Release();
    }

    private Release(): void {
        const loading = this.loading;
        const pdf_worker = this.pdf_worker;
        const worker = this.worker;
        this.loading = undefined;
        this.pdf_worker = undefined;
        this.worker = undefined;
        const terminate = (): void => {
            pdf_worker?.destroy();
            worker?.terminate();
        };
        if (loading) { void loading.destroy().then(terminate, terminate); }
        else { terminate(); }
    }
}
