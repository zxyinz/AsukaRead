import { AfterViewInit, Component, ElementRef, inject, Input, OnChanges, OnDestroy, signal } from '@angular/core';
import type { ArticleRect, ArticleSection } from '../../article/article';
import { LocateReference } from '../../annotation/facts';
import type { SourceReference } from '../../annotation/schema/schema';

/** 将引用范围映射到当前页面的可见区域。 */
export function ReadSourceHighlightRects(section: ArticleSection, reference: SourceReference, container: HTMLElement): ArticleRect[] {
    const source = LocateReference(reference, [section]);
    if (!source) { return []; }
    const origin = container.getBoundingClientRect();
    const paper = container.querySelector<HTMLElement>('.pdf-paper');
    if (paper && section.pdf) {
        const bounds = paper.getBoundingClientRect();
        const crop_y = Number(paper.dataset['cropY'] ?? 0);
        const crop_height = Number(paper.dataset['cropHeight'] ?? 1);
        const crop_x = Number(paper.dataset['cropX'] ?? 0);
        const crop_width = Number(paper.dataset['cropWidth'] ?? 1);
        const areas = reference.rect ? [reference.rect] : section.pdf.source_spans
            .filter(span => span.start < source.end && span.end > source.start).flatMap(span => span.rects);
        if (!areas.length && !reference.start_context) { areas.push({ x: 0, y: 0, width: 1, height: 1 }); }
        return areas.flatMap(area => {
            const left = Math.max(area.x, crop_x), top = Math.max(area.y, crop_y);
            const right = Math.min(area.x + area.width, crop_x + crop_width);
            const bottom = Math.min(area.y + area.height, crop_y + crop_height);
            return right > left && bottom > top ? [{
                x: bounds.left - origin.left + (left - crop_x) / crop_width * bounds.width,
                y: bounds.top - origin.top + (top - crop_y) / crop_height * bounds.height,
                width: (right - left) / crop_width * bounds.width,
                height: (bottom - top) / crop_height * bounds.height,
            }] : [];
        });
    }
    const markdown_paper = container.querySelector<HTMLElement>('.pdf-markdown-paper');
    if (markdown_paper && reference.rect) {
        const bounds = markdown_paper.getBoundingClientRect();
        const area = reference.rect;
        return [{ x: bounds.left - origin.left + area.x * bounds.width,
            y: bounds.top - origin.top + area.y * bounds.height,
            width: area.width * bounds.width, height: area.height * bounds.height }];
    }
    const mapped = Array.from(container.querySelectorAll<HTMLElement>('[data-source-start][data-source-end]'))
        .filter(element => Number(element.dataset['sourceStart']) < source.end && Number(element.dataset['sourceEnd']) > source.start);
    const leaves = mapped.filter(element => !mapped.some(child => child !== element && element.contains(child)));
    const rects: ArticleRect[] = [];
    for (const element of leaves) {
        const start = Number(element.dataset['sourceStart']);
        const end = Number(element.dataset['sourceEnd']);
        const range = element.ownerDocument.createRange();
        range.selectNodeContents(element);
        if (element.textContent === section.content.slice(start, end)) {
            const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            let offset = start;
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const text = node as Text;
                const next = offset + text.length;
                if (offset <= source.start && source.start < next) { range.setStart(text, source.start - offset); }
                if (offset < source.end && source.end <= next) { range.setEnd(text, source.end - offset); }
                offset = next;
            }
        }
        const areas = Array.from(range.getClientRects());
        // 图片及公式没有可用的文本范围时，高亮对应内容块。
        if (!areas.length) { areas.push(element.getBoundingClientRect()); }
        rects.push(...areas.filter(area => area.width > 0 && area.height > 0).map(area => ({
            x: area.left - origin.left, y: area.top - origin.top, width: area.width, height: area.height,
        })));
    }
    return rects;
}

@Component({
    selector: 'source-highlight',
    template: `@for (rect of rects(); track $index) {
        <span [class.rect-outline]="!!reference.rect" [style.left.px]="rect.x" [style.top.px]="rect.y" [style.width.px]="rect.width" [style.height.px]="rect.height"></span>
    }`,
    styles: `
        :host { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
        span { position: absolute; border-radius: 2px; background: rgb(250 204 21 / 30%); box-shadow: 0 0 0 1px rgb(202 138 4 / 35%); }
        .rect-outline { box-sizing: border-box; border: 2px solid #ca8a04; border-radius: 0; background: transparent; box-shadow: none; }
    `,
    host: { 'aria-hidden': 'true' },
})
export class SourceHighlightComponent implements AfterViewInit, OnChanges, OnDestroy {
    @Input({ required: true }) section!: ArticleSection;
    @Input({ required: true }) reference!: SourceReference;
    protected readonly rects = signal<ArticleRect[]>([]);

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private resize?: ResizeObserver;
    private mutations?: MutationObserver;
    private frame?: number;

    ngAfterViewInit(): void {
        const container = this.host.nativeElement.parentElement!;
        this.resize = new ResizeObserver(() => this.Schedule());
        this.resize.observe(container);
        this.mutations = new MutationObserver(records => {
            if (records.some(record => !this.host.nativeElement.contains(record.target))) { this.Schedule(); }
        });
        this.mutations.observe(container, { childList: true, subtree: true, attributes: true, characterData: true });
        this.Schedule();
    }

    ngOnChanges(): void { this.Schedule(); }

    ngOnDestroy(): void {
        this.resize?.disconnect();
        this.mutations?.disconnect();
        if (this.frame !== undefined) { cancelAnimationFrame(this.frame); }
    }

    private Schedule(): void {
        if (this.frame !== undefined) { return; }
        this.frame = requestAnimationFrame(() => {
            this.frame = undefined;
            this.rects.set(ReadSourceHighlightRects(this.section, this.reference, this.host.nativeElement.parentElement!));
        });
    }
}
