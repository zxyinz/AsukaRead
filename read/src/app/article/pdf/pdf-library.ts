import type * as PdfJs from 'pdfjs-dist';
import { Failure, Success, type Result } from '../../common/result';

export type PdfJsModule = typeof PdfJs;

let library: Promise<Result<PdfJsModule>> | undefined;

/** Keep the PDF implementation outside the ordinary Markdown reader's initial bundle. */
export function LoadPdfLibrary(): Promise<Result<PdfJsModule>> {
    library ??= import('pdfjs-dist').then(pdfjs => Success(pdfjs), () => {
        library = undefined;
        return Failure('The PDF reader could not be loaded. Please try again.');
    });
    return library;
}

export function CreatePdfWorker(): Result<Worker> {
    try {
        return Success(new Worker(new URL('./pdf.worker', import.meta.url), { type: 'module' }));
    } catch {
        return Failure('The PDF worker could not be started. Please try again.');
    }
}

/** PDF resources are bundled alongside the standalone reader. */
export function PdfAssetUrl(directory: string): string {
    return new URL(`pdfjs/${directory}/`, document.baseURI).href;
}
