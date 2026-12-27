import { UiText } from '../settings/ui-text';
import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, inject, Input, OnChanges, OnDestroy, SimpleChanges, ViewChild, ViewEncapsulation } from '@angular/core';
import type { PDFPageProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import type { ArticlePdfPage, ArticleRect } from '../../article/article';
import { PdfDocumentSession } from '../../article/pdf/pdf-document';
import { LoadPdfLibrary } from '../../article/pdf/pdf-library';

const max_canvas_pixels = 8_000_000;

/** Original PDF graphics plus an aligned text layer, rendered only near the viewport. */
@Component({
    selector: 'article-pdf-page',
    templateUrl: './pdf-page.html',
    styleUrl: './pdf-page.scss',
    encapsulation: ViewEncapsulation.None,
    host: { class: 'article-pdf-page' },
})
export class ArticlePdfPageComponent implements OnChanges, AfterViewInit, OnDestroy {
    protected readonly ui = UiText;
    @Input({ required: true }) document!: PdfDocumentSession;
    @Input({ required: true }) page!: ArticlePdfPage;
    @Input() fit: 'page' | 'content' = 'page';
    @Input() viewportHeight = 0;
    @Input() contentBounds?: ArticleRect;
    @Input() is_thumbnail = false;
    @ViewChild('canvas', { static: true }) private canvas!: ElementRef<HTMLCanvasElement>;
    @ViewChild('text_layer', { static: true }) private text_layer!: ElementRef<HTMLElement>;

    protected loading = false;
    protected rendered = false;
    protected error = '';

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly change_detector = inject(ChangeDetectorRef);
    private intersection?: IntersectionObserver;
    private resize?: ResizeObserver;
    private render_task?: RenderTask;
    private text_task?: TextLayer;
    private page_proxy?: PDFPageProxy;
    private near_viewport = false;
    private initialized = false;
    private destroyed = false;
    private generation = 0;
    private rendered_width = 0;

    protected get aspect_ratio(): string {
        const bounds = this.Bounds();
        return `${this.page.width * bounds.width} / ${this.page.height * bounds.height}`;
    }

    protected get paper_max_width(): number | undefined {
        return this.fit === 'page' && this.viewportHeight > 0
            ? this.viewportHeight * this.page.width / this.page.height : undefined;
    }

    protected get crop_bounds(): ArticleRect { return this.Bounds(); }

    ngOnChanges(changes: SimpleChanges): void {
        if (!this.initialized || !changes['document'] && !changes['page'] && !changes['fit']
            && !changes['viewportHeight'] && !changes['contentBounds'] && !changes['is_thumbnail']) { return; }
        this.ReleasePage();
        if (this.near_viewport) { void this.Render(); }
    }

    ngAfterViewInit(): void {
        this.initialized = true;
        this.intersection = new IntersectionObserver(entries => {
            this.near_viewport = entries.some(entry => entry.isIntersecting);
            if (this.near_viewport) { void this.Render(); }
            else { this.ReleasePage(); }
        }, { rootMargin: '800px 0px' });
        this.intersection.observe(this.host.nativeElement);
        this.resize = new ResizeObserver(() => {
            if (!this.near_viewport || Math.abs(this.Width() - this.rendered_width) < 1) { return; }
            this.ReleasePage();
            void this.Render();
        });
        this.resize.observe(this.host.nativeElement);
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.intersection?.disconnect();
        this.resize?.disconnect();
        this.ReleasePage();
    }

    protected Retry(): void {
        this.ReleasePage();
        void this.Render();
    }

    private Width(): number {
        return this.host.nativeElement.getBoundingClientRect().width;
    }

    private Bounds(): ArticleRect {
        if (this.fit !== 'content' || !this.contentBounds) { return { x: 0, y: 0, width: 1, height: 1 }; }
        const bounds = this.contentBounds;
        const x = Math.max(0, bounds.x - 0.02);
        const y = Math.max(0, bounds.y - 0.02);
        return { x, y, width: Math.min(1, bounds.x + bounds.width + 0.02) - x,
            height: Math.min(1, bounds.y + bounds.height + 0.02) - y };
    }

    private Active(generation: number): boolean {
        return !this.destroyed && this.near_viewport && generation === this.generation;
    }

    private async Render(): Promise<void> {
        const width = this.Width();
        if (this.destroyed || !this.document || !this.page || width <= 0 || this.loading || this.rendered) { return; }
        const generation = ++this.generation;
        this.rendered_width = width;
        this.loading = true;
        this.error = '';
        this.change_detector.markForCheck();
        try {
            const [loaded, library] = await Promise.all([this.document.GetDocument(), LoadPdfLibrary()]);
            if (!this.Active(generation)) { return; }
            if (!loaded.ok) { this.error = loaded.error; return; }
            if (!library.ok) { this.error = library.error; return; }
            const document = loaded.value;
            const pdfjs = library.value;
            const page = await document.getPage(this.page.page_number);
            if (!this.Active(generation)) { page.cleanup(); return; }
            this.page_proxy = page;
            const bounds = this.Bounds();
            const original = page.getViewport({ scale: 1 });
            const paper_width = Math.min(width, this.paper_max_width ?? width);
            const viewport = page.getViewport({ scale: paper_width / (original.width * bounds.width) });
            const crop_width = viewport.width * bounds.width;
            const crop_height = viewport.height * bounds.height;
            const pixel_ratio = Math.min(globalThis.devicePixelRatio || 1, 2,
                Math.sqrt(max_canvas_pixels / (crop_width * crop_height)));
            const canvas = this.canvas.nativeElement;
            canvas.width = Math.max(1, Math.floor(crop_width * pixel_ratio));
            canvas.height = Math.max(1, Math.floor(crop_height * pixel_ratio));
            const layer = this.text_layer.nativeElement;
            layer.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));
            layer.style.left = `${-bounds.x * viewport.width}px`;
            layer.style.top = `${-bounds.y * viewport.height}px`;
            this.render_task = page.render({ canvas, viewport,
                transform: [pixel_ratio, 0, 0, pixel_ratio,
                    -bounds.x * viewport.width * pixel_ratio, -bounds.y * viewport.height * pixel_ratio],
                background: '#ffffff',
            });
            await this.render_task.promise;
            if (!this.Active(generation)) { return; }
            this.rendered = true;
            if (this.is_thumbnail) { return; }
            // Text extraction must not discard successfully rendered images or page graphics.
            try {
                const text = await page.getTextContent();
                if (!this.Active(generation)) { return; }
                this.text_task = new pdfjs.TextLayer({ textContentSource: text, container: layer, viewport });
                await this.text_task.render();
            } catch {
                if (!this.Active(generation)) { return; }
                layer.replaceChildren();
            }
        } catch (error) {
            if (this.Active(generation)) {
                const message = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/u, '') : '';
                this.error = message || '无法显示此 PDF 页面。';
            }
        } finally {
            if (generation === this.generation) {
                this.loading = false;
                if (!this.destroyed) { this.change_detector.markForCheck(); }
            }
        }
    }

    private ReleasePage(): void {
        ++this.generation;
        const render = this.render_task;
        const page = this.page_proxy;
        this.render_task = undefined;
        this.page_proxy = undefined;
        render?.cancel();
        this.text_task?.cancel();
        this.text_task = undefined;
        if (page) {
            if (render) { void render.promise.catch(() => {}).finally(() => page.cleanup()); }
            else { page.cleanup(); }
        }
        if (this.canvas) {
            this.canvas.nativeElement.width = 0;
            this.canvas.nativeElement.height = 0;
        }
        this.text_layer?.nativeElement.replaceChildren();
        this.loading = false;
        this.rendered = false;
        this.rendered_width = 0;
        if (!this.destroyed) { this.change_detector.markForCheck(); }
    }
}
