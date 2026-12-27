import { AfterViewChecked, AfterViewInit, ChangeDetectorRef, Component, ElementRef, inject, Input, OnChanges, OnDestroy, QueryList, ViewChild, ViewChildren, ViewEncapsulation } from '@angular/core';
import type { ArticlePdfLayoutBlock, ArticleSection } from '../../article/article';
import type { MarkdownElement } from '../markdown/markdown';
import { MarkdownRendererComponent } from '../markdown/markdown-renderer';
import { MarkdownTheme } from '../markdown/markdown-theme';
import { ArticleMarkdown } from './article-markdown';

interface RenderedBlock {
    source: ArticlePdfLayoutBlock;
    elements: MarkdownElement[];
}

/** Markdown regions retain their page placement, while their text keeps the section's source offsets. */
@Component({
    selector: 'article-pdf-markdown-page',
    imports: [MarkdownRendererComponent],
    templateUrl: './pdf-markdown-page.html',
    styleUrl: './pdf-markdown-page.scss',
    encapsulation: ViewEncapsulation.None,
    host: { class: 'article-pdf-markdown-page' },
})
export class ArticlePdfMarkdownPageComponent implements OnChanges, AfterViewInit, AfterViewChecked, OnDestroy {
    @Input({ required: true }) section!: ArticleSection;
    @Input() theme = new MarkdownTheme();
    @ViewChild('paper', { static: true }) private paper!: ElementRef<HTMLElement>;
    @ViewChildren('block_content', { read: ElementRef }) private block_contents?: QueryList<ElementRef<HTMLElement>>;

    protected blocks: RenderedBlock[] = [];
    protected near_viewport = false;
    protected scale = 1;
    protected get page() { return this.section.pdf!.page; }

    private readonly change_detector = inject(ChangeDetectorRef);
    private intersection?: IntersectionObserver;
    private resize?: ResizeObserver;
    private readonly observed_contents = new Set<HTMLElement>();
    private prepared = false;

    ngOnChanges(): void {
        this.blocks = [];
        this.prepared = false;
        if (this.near_viewport) { this.PrepareBlocks(); }
    }

    ngAfterViewInit(): void {
        this.intersection = new IntersectionObserver(entries => {
            this.near_viewport = entries.some(entry => entry.isIntersecting);
            if (this.near_viewport) { this.PrepareBlocks(); }
            this.change_detector.markForCheck();
        }, { rootMargin: '800px 0px' });
        this.intersection.observe(this.paper.nativeElement);
        this.resize = new ResizeObserver(entries => {
            for (const entry of entries) {
                if (entry.target === this.paper.nativeElement) {
                    this.scale = entry.contentRect.width / this.page.width;
                    this.change_detector.markForCheck();
                } else { this.FitBlock(entry.target as HTMLElement); }
            }
        });
        this.resize.observe(this.paper.nativeElement);
    }

    ngAfterViewChecked(): void {
        const current = new Set(this.block_contents?.map(content => content.nativeElement) ?? []);
        for (const content of this.observed_contents) {
            if (!current.has(content)) {
                this.resize?.unobserve(content);
                this.observed_contents.delete(content);
            }
        }
        for (const content of current) {
            if (this.observed_contents.has(content)) { continue; }
            this.observed_contents.add(content);
            this.resize?.observe(content);
            this.FitBlock(content);
        }
    }

    ngOnDestroy(): void {
        this.intersection?.disconnect();
        this.resize?.disconnect();
    }

    private PrepareBlocks(): void {
        if (this.prepared) { return; }
        this.blocks = this.section.pdf!.layout_blocks.map(source => {
            const elements = ArticleMarkdown({ ...this.section, content: this.section.content.slice(source.start, source.end) });
            const offset = (nodes: readonly MarkdownElement[]): void => {
                for (const node of nodes) {
                    node.source_ranges = node.source_ranges.map(range => ({ start: range.start + source.start, end: range.end + source.start }));
                    offset(node.childs);
                }
            };
            offset(elements);
            return { source, elements };
        });
        this.prepared = true;
    }

    private FitBlock(content: HTMLElement): void {
        const block = content.parentElement!;
        const scale = Math.min(1, block.clientWidth / Math.max(1, content.scrollWidth), block.clientHeight / Math.max(1, content.scrollHeight));
        content.style.transform = `scale(${scale})`;
    }
}
