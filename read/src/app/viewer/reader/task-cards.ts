import { Component, computed, ElementRef, inject, input, QueryList, signal, ViewChildren } from '@angular/core';
import type { ArticleRect, ArticleSection } from '../../article/article';
import { ArticleSession } from '../../article/article-session';
import { FactPosition, ReadActiveFacts } from '../../annotation/facts';
import { PluginRendererComponent } from '../../plugin/plugin-renderer';
import { PluginRegistry } from '../../plugin/registry';
import { PluginName } from '../../plugin/type';
import { UiText } from '../settings/ui-text';
import { IconComponent } from '../ui/icon';

let next_task_cards_id = 0;

@Component({
    selector: 'article-task-cards',
    imports: [PluginRendererComponent, IconComponent],
    template: `
        @for (card of cards(); track card.task.id) {
            @let is_pinned = !unpinned_tasks().has(card.task.id);
            @let is_expanded = is_pinned || hovered_task() === card.task.id || focused_task() === card.task.id;
            <section #card_element class="task-card" [class.collapsed]="!is_expanded" [attr.data-offset]="card.offset"
                (mouseenter)="hovered_task.set(card.task.id)" (mouseleave)="hovered_task.set(undefined)"
                (focusin)="FocusTask($event, card.task.id)" (focusout)="LeaveTaskFocus($event)">
                <header class="task-card-heading">
                    <span>{{ card.task.data?.title ?? ui(plugins.plugins().get(card.task.plugin_name)?.skill?.name ?? card.task.plugin_name) }}</span>
                    <button type="button" class="task-card-pin" [class.pinned]="is_pinned" [attr.aria-pressed]="is_pinned"
                        [attr.aria-expanded]="is_expanded" [attr.aria-controls]="content_id + '-' + card.task.id"
                        [title]="ui(is_pinned ? '取消固定' : '固定')" [attr.aria-label]="ui(is_pinned ? '取消固定' : '固定')"
                        (click)="TogglePin(card.task.id)">
                        <icon [size]="16" color="currentColor" aria-hidden="true">push_pin</icon>
                    </button>
                </header>
                <div class="task-card-reveal" [id]="content_id + '-' + card.task.id" [inert]="!is_expanded">
                    <div class="task-card-clip">
                        <div class="task-card-content" [class.full-bleed]="card.full_bleed">
                            @if (card.task.data !== undefined) {
                                <plugin-renderer [task_id]="card.task.id" />
                            } @else {
                                <p role="status">{{ ui('等待生成插件内容') }}</p>
                            }
                        </div>
                    </div>
                </div>
            </section>
        }
    `,
    styles: `
        :host { position: absolute; inset: 0; pointer-events: none; z-index: 3; opacity: 1; visibility: visible; transition: opacity 160ms ease, visibility 0s; }
        :host(.plugins-hidden) { opacity: 0; visibility: hidden; transition: opacity 160ms ease, visibility 0s 160ms; }
        .task-card { position: absolute; box-sizing: border-box; width: var(--task-card-width, 440px); pointer-events: auto; border-radius: 16px; background: var(--viewer-surface, #fff); color: var(--viewer-text, #222); box-shadow: 0 8px 28px rgb(0 0 0 / 12%), 0 2px 6px rgb(0 0 0 / 6%); font-size: 13px; transition: width 200ms ease; animation: card-appear 200ms ease; }
        .task-card.collapsed { width: min(140px, var(--task-card-width, 440px)); }
        .task-card-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px 8px 12px; white-space: nowrap; }
        .task-card-heading > span { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
        .task-card-pin { display: grid; place-items: center; flex: none; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--viewer-muted); cursor: pointer; transition: color 160ms ease, background 160ms ease; }
        .task-card-pin.pinned { color: var(--viewer-accent, #287b46); }
        .task-card-pin:hover { color: var(--viewer-focus); }
        .task-card-pin:focus-visible { outline: 2px solid var(--viewer-focus); outline-offset: 2px; }
        .task-card-reveal { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 200ms ease, opacity 160ms ease; }
        .collapsed .task-card-reveal { grid-template-rows: 0fr; opacity: 0; }
        .task-card-clip { min-height: 0; overflow: hidden; }
        .task-card-content { max-height: 60vh; overflow: auto; padding: 0 14px 14px; }
        .task-card-content.full-bleed { padding: 0; border-radius: 0 0 16px 16px; max-height: calc(100dvh - 110px); }
        .full-bleed plugin-renderer { display: block; }
        @keyframes card-appear { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
        @media (prefers-reduced-motion: reduce) {
            :host, :host(.plugins-hidden) { transition: none; }
            .task-card, .task-card-pin, .task-card-reveal { transition: none; animation: none; }
        }
    `,
})
export class ArticleTaskCardsComponent {
    private readonly articles = inject(ArticleSession);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    @ViewChildren('card_element', { read: ElementRef }) private card_elements?: QueryList<ElementRef<HTMLElement>>;
    readonly section = input.required<ArticleSection>();
    readonly start = input.required<number>();
    readonly end = input.required<number>();
    protected readonly ui = UiText;
    protected readonly plugins = inject(PluginRegistry);
    protected readonly content_id = `task-content-${++next_task_cards_id}`;
    protected readonly unpinned_tasks = signal<ReadonlySet<number>>(new Set());
    protected readonly hovered_task = signal<number | undefined>(undefined);
    protected readonly focused_task = signal<number | undefined>(undefined);
    protected readonly cards = computed(() => {
        const article = this.articles.article();
        const data = this.articles.annotation_data().get(article.id);
        if (!data) { return []; }
        return ReadActiveFacts(data.graph, article.sections).flatMap(triple => {
            if (triple.subject !== 'article' || triple.predicate !== '插件') { return []; }
            const task = data.tasks[Number(triple.object)];
            const source = FactPosition(triple, article.sections);
            const page = article.sections[source.section_index];
            const is_in_fragment = source.start >= this.start()
                && (source.start < this.end() || source.start === this.end() && this.end() === this.section().content.length);
            if (!task || page.id !== this.section().id || !is_in_fragment) { return []; }
            const full_bleed = task.plugin_name === PluginName.MAP
                || (task.plugin_name === PluginName.SCRIPT_UI && !!task.data && 'use_three' in task.data && !!task.data.use_three);
            return [{ task, offset: source.start, rect: source.rect, full_bleed }];
        }).sort((left, right) => left.offset - right.offset || left.task.id - right.task.id);
    });

    private AnchorPosition(offset: number, area: ArticleRect | undefined, paper: DOMRect) {
        const parent = this.host.nativeElement.parentElement!;
        const bounds = parent.getBoundingClientRect();
        const pdf = parent.querySelector<HTMLElement>('.pdf-paper');
        const section = this.section();
        if (area || pdf && section.pdf) {
            const span = section.pdf?.source_spans.find(span => span.start <= offset && offset < span.end);
            let rect = area;
            if (!rect && span) {
                // PDF 的一个段落可能跨行，按文字宽度定位偏移量所在的文字块。
                const width = span.rects.reduce((sum, part) => sum + part.width, 0);
                let remaining = width * (offset - span.start) / (span.end - span.start);
                for (const part of span.rects) {
                    rect = part;
                    remaining -= part.width;
                    if (remaining <= 0) { break; }
                }
            }
            if (rect) {
                const crop = pdf?.dataset;
                const x = (rect.x + rect.width / 2 - Number(crop?.['cropX'] ?? 0)) / Number(crop?.['cropWidth'] ?? 1);
                const y = (rect.y - Number(crop?.['cropY'] ?? 0)) / Number(crop?.['cropHeight'] ?? 1);
                return { x, top: paper.top - bounds.top + y * paper.height };
            }
        }
        const nodes = parent.querySelectorAll<HTMLElement>('[data-source-start][data-source-end]');
        for (const node of nodes) {
            if (node.closest('article-task-cards')) { continue; }
            const start = Number(node.dataset['sourceStart']);
            const end = Number(node.dataset['sourceEnd']);
            if (start <= offset && offset < end && !node.querySelector('[data-source-start][data-source-end]')) {
                let rect = node.getBoundingClientRect();
                const text = node.firstChild;
                if (text instanceof Text && text.length === end - start) {
                    const range = document.createRange();
                    range.setStart(text, offset - start);
                    range.setEnd(text, offset - start + 1);
                    rect = range.getBoundingClientRect();
                }
                const x = (rect.left + rect.width / 2 - paper.left) / paper.width;
                return { x, top: rect.top - bounds.top };
            }
        }
        const top = (offset - this.start()) / Math.max(1, this.end() - this.start()) * parent.clientHeight;
        return { x: 0.5, top };
    }

    protected TogglePin(task_id: number): void {
        const unpinned = new Set(this.unpinned_tasks());
        if (unpinned.has(task_id)) { unpinned.delete(task_id); }
        else { unpinned.add(task_id); }
        this.unpinned_tasks.set(unpinned);
    }

    protected LeaveTaskFocus(event: FocusEvent): void {
        const card = event.currentTarget as HTMLElement;
        const next = event.relatedTarget as Node | null;
        if (!next || !card.contains(next)) { this.focused_task.set(undefined); }
    }

    protected FocusTask(event: FocusEvent, task_id: number): void {
        const target = event.target as HTMLElement;
        if (target.matches(':focus-visible')) { this.focused_task.set(task_id); }
    }

    LayoutElements(): HTMLElement[] {
        if (!this.card_elements?.length) { return []; }
        const parent = this.host.nativeElement.parentElement!;
        const paper = parent.querySelector<HTMLElement>('.pdf-paper, .pdf-markdown-paper');
        const elements = this.card_elements.map(element => element.nativeElement);
        elements.push(parent);
        if (paper) { elements.push(paper); }
        return elements;
    }

    PositionCards(viewport: DOMRect, occupied: DOMRect[]): void {
        if (!this.card_elements?.length) { return; }
        const parent = this.host.nativeElement.parentElement!;
        const bounds = parent.getBoundingClientRect();
        const paper = (parent.querySelector<HTMLElement>('.pdf-paper, .pdf-markdown-paper') ?? parent).getBoundingClientRect();
        const card_width = Math.min(440, viewport.width - 24);
        this.host.nativeElement.style.setProperty('--task-card-width', `${card_width}px`);
        const left_edge = Math.min(viewport.right - 12, Math.max(paper.left - 12, viewport.left + 12 + card_width));
        const right_edge = Math.max(viewport.left + 12, Math.min(paper.right + 12, viewport.right - 12 - card_width));

        this.card_elements.forEach((element, index) => {
            const card = element.nativeElement;
            const item = this.cards()[index];
            const anchor = this.AnchorPosition(item.offset, item.rect, paper);
            const { width, height } = card.getBoundingClientRect();
            const anchor_top = bounds.top + Math.max(0, Math.min(anchor.top, parent.clientHeight - height));
            let left_top = anchor_top;
            let right_top = anchor_top;
            // 用同一视口坐标避让跨页卡片，窄屏下左右两列也可能相交。
            for (const rect of occupied) {
                if (rect.left < left_edge + 12 && rect.right + 12 > left_edge - width) {
                    left_top = Math.max(left_top, rect.bottom + 12);
                }
                if (rect.left < right_edge + width + 12 && rect.right + 12 > right_edge) {
                    right_top = Math.max(right_top, rect.bottom + 12);
                }
            }
            const centered = Math.abs(anchor.x - 0.5) * paper.width < 1;
            const prefer_left = left_top === right_top ? paper.left - viewport.left > viewport.right - paper.right : left_top < right_top;
            const use_left = centered ? prefer_left : anchor.x < 0.5;
            const top = use_left ? left_top : right_top;
            card.style.right = use_left ? `${bounds.right - left_edge}px` : 'auto';
            card.style.left = use_left ? 'auto' : `${right_edge - bounds.left}px`;
            card.style.top = `${top - bounds.top}px`;
            occupied.push(new DOMRect(use_left ? left_edge - width : right_edge, top, width, height));
        });
    }
}
