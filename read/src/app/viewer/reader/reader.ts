import { NgTemplateOutlet } from '@angular/common';
import { UiText } from '../settings/ui-text';
import { AfterViewChecked, AfterViewInit, ChangeDetectorRef, Component, effect, ElementRef, inject, OnDestroy, QueryList, signal, untracked, ViewChild, ViewChildren } from '@angular/core';
import { MarkdownTheme } from '../markdown/markdown-theme';
import type { MarkdownElement } from '../markdown/markdown';
import { IconComponent } from '../ui/icon';
import { ToolbarButtonComponent } from '../ui/toolbar';
import { NavgationBarComponent } from '../ui/navgation';
import { MenuItem } from '../ui/menu';
import { MarkdownRendererComponent } from '../markdown/markdown-renderer';
import { ArticleSectionType, type ArticleSection, type Article, type ArticleRect } from '../../article/article';
import { ArticleSession } from '../../article/article-session';
import { PdfDocumentSession } from '../../article/pdf/pdf-document';
import { ArticlePdfPageComponent } from './pdf-page';
import { ArticlePdfMarkdownPageComponent } from './pdf-markdown-page';
import { annotation_icons, AnnotationPanelComponent } from '../annotation/annotation-panel';
import type { ArticleRecommendation } from '../../annotation/type/annotation';
import { AnnotationSession } from '../../annotation/annotation-session';
import { TriplePanelComponent } from '../annotation/triple-panel';
import { TaskPanelComponent } from '../annotation/task-panel';
import { ArticleAnalysisStatus } from '../../annotation/analysis-metadata';
import { annotation_configs } from '../../annotation/annotation-config';
import { ReadArticlePosition } from '../annotation/reading-position';
import { ResolveAnnotationLocation } from '../../annotation/location';
import type { AnnotationLocation, TextPosition } from '../../annotation/type/types';
import type { EntityType, SourceReference } from '../../annotation/schema/schema';
import { LocateReference } from '../../annotation/facts';
import { SourceHighlightComponent } from './source-highlight';
import { CommonEntityType, entity_fields } from '../../annotation/schema/common';
import { ToolSettingsComponent } from '../ui/tool-settings';
import { ReadingProgressComponent } from './reading-progress';
import { VirtualArticle } from './virtual-article';
import { AgentDebuggerComponent } from '../assistant/debugger/agent-debugger';
import { QuestionPanelComponent } from './question-panel';
import { ArticleTaskCardsComponent } from './task-cards';

interface ReaderEntry {
    id: string;
    section: ArticleSection;
    index: number;
    start: number;
    end: number;
    first: boolean;
    elements: MarkdownElement[];
    content_bounds?: ArticleRect;
    virtual_index?: number;
}

interface ReaderState {
    selected_section_id?: string;
    library_open: boolean;
    contents_open: boolean;
    annotations_open: boolean;
    entity_type: EntityType;
    system_config_open: boolean;
    agent_debugger_open: boolean;
}

let next_viewer_id = 0;

@Component({
    selector: 'article-reader',
    imports: [NgTemplateOutlet, IconComponent, ToolbarButtonComponent, NavgationBarComponent, MarkdownRendererComponent, ArticlePdfPageComponent, ArticlePdfMarkdownPageComponent, AnnotationPanelComponent, ToolSettingsComponent, ReadingProgressComponent, AgentDebuggerComponent, TriplePanelComponent, TaskPanelComponent, QuestionPanelComponent, ArticleTaskCardsComponent, SourceHighlightComponent],
    templateUrl: './reader.html',
    styleUrl: './reader.scss',
})
export class ReaderComponent implements AfterViewInit, AfterViewChecked, OnDestroy {
    protected readonly ui = UiText;
    private readonly session = inject(ArticleSession);
    protected readonly annotation_session = inject(AnnotationSession);

    protected get title(): string { return this.session.article().name; }
    protected get subtitle(): string { return this.session.article().subtitle ?? ''; }
    protected get author(): string { return this.session.article().author ?? ''; }
    protected get sections(): readonly ArticleSection[] { return this.session.article().sections; }
    protected get format(): Article['format'] { return this.session.article().format; }
    protected get pdf(): ArrayBuffer | undefined { return this.session.article().pdf; }
    protected get library_entries() { return this.session.library_entries(); }
    protected get current_article_id(): string { return this.session.article().id; }
    protected get current_article(): Article { return this.session.article(); }

    @ViewChild('reading_viewport') private reading_viewport?: ElementRef<HTMLElement>;
    @ViewChild('reading_page') private reading_page?: ElementRef<HTMLElement>;
    @ViewChild('reading_toolbar') private reading_toolbar?: ElementRef<HTMLElement>;
    @ViewChild('virtual_content') private virtual_content?: ElementRef<HTMLElement>;
    @ViewChild('contents_toggle', { read: ElementRef }) private contents_toggle?: ElementRef<HTMLElement>;
    @ViewChild('annotations_toggle', { read: ElementRef }) private annotations_toggle?: ElementRef<HTMLElement>;
    @ViewChildren(ArticleTaskCardsComponent) private task_cards?: QueryList<ArticleTaskCardsComponent>;
    @ViewChildren('article_section', { read: ElementRef }) private article_sections?: QueryList<ElementRef<HTMLElement>>;

    protected readonly contents_id = `article-contents-${++next_viewer_id}`;
    protected readonly library_id = `article-library-${next_viewer_id}`;
    protected readonly annotations_id = `article-annotations-${next_viewer_id}`;
    protected readonly reading_viewport_id = `article-reading-${next_viewer_id}`;
    protected readonly system_config_id = `reader-settings-${next_viewer_id}`;
    protected readonly triple_article = signal<Article | undefined>(undefined);
    protected readonly triple_panel_id = `reader-triples-${next_viewer_id}`;
    protected readonly task_article = signal<Article | undefined>(undefined);
    protected readonly task_panel_id = `reader-tasks-${next_viewer_id}`;
    protected readonly agent_debugger_id = `reader-debugger-${next_viewer_id}`;
    protected readonly question_panel_id = `reader-questions-${next_viewer_id}`;
    protected readonly graph_panel_id = `reader-graph-${next_viewer_id}`;
    protected readonly is_graph_panel_open = signal(false);
    protected readonly is_question_panel_open = signal(false);
    protected readonly is_question_feedback_visible = signal(false);
    protected readonly evidence_reference = signal<SourceReference | undefined>(undefined);
    protected readonly is_plugins_visible = signal(true);
    protected readonly is_selecting_question_range = signal(false);
    protected readonly question_first_section = signal(1);
    protected readonly question_last_section = signal(1);
    protected readonly theme = new MarkdownTheme({
        color: 'var(--viewer-text)', heading_color: 'var(--viewer-text)',
        quote_border_color: 'var(--viewer-accent-muted)',
    });
    protected readonly reading_state: ReaderState = {
        library_open: true, contents_open: false, annotations_open: false, entity_type: CommonEntityType.PERSON, system_config_open: false,
        agent_debugger_open: false,
    };
    protected debugger_article?: Article;
    protected selected_section?: ArticleSection;
    protected selected_index = -1;
    protected rendered_sections: ReaderEntry[] = [];
    protected virtual_before = 0;
    protected virtual_after = 0;
    protected view_mode: 'pdf' | 'markdown' = 'pdf';
    protected pdf_fit: 'page' | 'content' = 'page';
    protected pdf_viewport_height = 0;
    protected end_clearance = 128;
    protected readonly reader_font_size = 18;
    protected import_error = '';
    protected readonly annotation_data = this.session.annotation_data;
    protected readonly adding_recommendations = new Set<string>();
    protected drag_depth = 0;
    protected reading_progress = 0;
    protected reading_scrollable = false;
    protected readonly reading_position = signal<TextPosition | undefined>(undefined);
    protected pdf_document?: PdfDocumentSession;
    protected readonly library_item = Object.assign(new MenuItem(), { id: 'library', name: '书库', icon: 'newsstand' });
    protected readonly contents_item = Object.assign(new MenuItem(), { id: 'contents', name: '页码', icon: 'article' });
    protected readonly open_pdf_item = Object.assign(new MenuItem(), { id: 'open-article', name: '打开文章', icon: 'upload_file', selectable: false });
    protected readonly system_config_item = Object.assign(new MenuItem(), { id: 'system-config', name: '系统设置', icon: 'settings' });
    protected readonly contents_navigation = [this.library_item, this.contents_item];
    protected readonly file_navigation = [this.open_pdf_item, this.system_config_item];
    private readonly annotation_items = Object.fromEntries(Object.entries(annotation_icons).map(([type, icon]) =>
        [type, Object.assign(new MenuItem(), { id: type, name: type, icon })])) as Record<EntityType, MenuItem>;
    protected annotations_navigation: MenuItem[] = [];
    protected readonly reading_tools = [Object.assign(new MenuItem(), {
        id: 'view-graph', name: '查看图谱', icon: 'hub',
    }), Object.assign(new MenuItem(), {
        id: 'create-question', name: '题目', icon: 'quiz',
    })];

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly change_detector = inject(ChangeDetectorRef);
    private pending_scroll?: number;
    private pending_section?: { uuid: string; behavior: ScrollBehavior };
    private pending_focus?: 'library' | 'contents' | 'annotations' | 'system-config' | 'reading';
    private pending_location?: AnnotationLocation;
    private pending_reference?: SourceReference;
    private reading_update_frame?: number;
    private reading_update_queued = false;
    private resize_observer?: ResizeObserver;
    private progress_update_queued = false;
    private destroyed = false;
    private virtual_article?: VirtualArticle;
    private virtual_range = { start: 0, end: 0 };
    private virtual_update_frame?: number;
    private virtual_update_queued = false;
    private readonly observed_fragments = new Set<HTMLElement>();
    private pending_virtual_scroll?: { index: number; fraction: number; progress?: number };
    private pending_virtual_anchor?: { index: number; offset: number };
    private virtual_anchor?: { index: number; offset: number; scroll_top: number };
    private observed_reading_page?: HTMLElement;

    protected readonly annotation_configs = annotation_configs;
    protected readonly analysis_status = ArticleAnalysisStatus;
    protected readonly analysis_status_labels: Record<ArticleAnalysisStatus, string> = {
        [ArticleAnalysisStatus.NOT_STARTED]: '未分析',
        [ArticleAnalysisStatus.CLASSIFYING]: '正在分类',
        [ArticleAnalysisStatus.ANALYZING]: '分析中',
        [ArticleAnalysisStatus.PAUSED]: '已暂停',
        [ArticleAnalysisStatus.COMPLETED]: '分析完成',
        [ArticleAnalysisStatus.FAILED]: '分析失败',
    };
    protected readonly analysis_action_labels: Record<ArticleAnalysisStatus, string> = {
        [ArticleAnalysisStatus.NOT_STARTED]: '分析',
        [ArticleAnalysisStatus.CLASSIFYING]: '暂停',
        [ArticleAnalysisStatus.ANALYZING]: '暂停',
        [ArticleAnalysisStatus.PAUSED]: '继续分析',
        [ArticleAnalysisStatus.COMPLETED]: '已完成',
        [ArticleAnalysisStatus.FAILED]: '重试分析',
    };

    protected get navigation_label(): string { return this.sections[0]?.type === ArticleSectionType.CHAPTER ? UiText('章节列表') : UiText('页码'); }
    protected get section_label(): string { return this.sections[0]?.type === ArticleSectionType.CHAPTER ? UiText('章节') : UiText('页'); }
    protected get reading_progress_percent(): number { return Math.round(this.reading_progress * 100); }
    protected get virtualized(): boolean { return !!this.virtual_article && !this.pdf_document; }
    protected get can_move_previous(): boolean { return this.selected_index > 0; }
    protected get can_move_next(): boolean { return this.selected_index >= 0 && this.selected_index < this.sections.length - 1; }
    protected get page_position_label(): string { return `${this.selected_index + 1} / ${this.sections.length}`; }
    protected get by_chapter(): boolean { return this.sections[0]?.type === ArticleSectionType.CHAPTER; }
    protected get is_selecting_pages(): boolean { return this.is_selecting_question_range() && this.pdf_document !== undefined; }
    protected get visible_sections(): ReaderEntry[] {
        if (this.virtualized) {
            const model = this.virtual_article!;
            return model.fragments.slice(this.virtual_range.start, this.virtual_range.end).map((fragment, offset) => {
                const virtual_index = this.virtual_range.start + offset;
                return { ...fragment, virtual_index, elements: this.format === 'text'
                    ? [] : model.Elements(virtual_index) };
            });
        }
        return this.rendered_sections;
    }
    protected get annotation_label(): string { return UiText(this.reading_state.entity_type); }
    protected get annotation_ready(): boolean { return this.annotation_session.panel_types().length > 0; }

    constructor() {
        void this.session.initialization.then(result => {
            if (this.destroyed) {
                return;
            }
            if (!result.ok) {
                this.import_error = result.error;
            }
            this.change_detector.markForCheck();
        });

        effect(() => {
            const article = this.session.article();
            untracked(() => this.ShowArticle(article));
        });
        effect(() => {
            const types = this.annotation_ready ? this.annotation_session.panel_types() : [];
            this.annotations_navigation = types.map(type => this.annotation_items[type]);
            if (!types.length) { this.reading_state.annotations_open = false; }
            if (!types.includes(this.reading_state.entity_type) && types.length) { this.reading_state.entity_type = types[0]; }
            this.UpdateNavigation();
            this.change_detector.markForCheck();
        });
    }

    private ShowArticle(article: Article): void {
        this.is_graph_panel_open.set(false);
        this.evidence_reference.set(undefined);
        this.is_question_panel_open.set(false);
        this.is_question_feedback_visible.set(false);
        this.is_selecting_question_range.set(false);
        this.reading_state.annotations_open = false;
        this.pdf_document?.Destroy();
        this.pdf_document = article.pdf ? new PdfDocumentSession(article.pdf) : undefined;
        this.view_mode = 'pdf';
        this.pdf_fit = 'page';
        this.reading_state.selected_section_id = article.sections[0]?.id;
        this.pending_scroll = 0;
        this.pending_section = undefined;
        this.pending_location = undefined;
        this.pending_virtual_scroll = undefined;
        this.pending_virtual_anchor = undefined;
        this.virtual_anchor = undefined;
        this.reading_position.set(undefined);
        this.virtual_article = article.pdf ? undefined : new VirtualArticle(article);
        this.rendered_sections = article.pdf ? article.sections.map((section, index) => {
            let bounds: ArticleRect | undefined;
            for (const span of section.pdf?.source_spans ?? []) {
                if (span.page_number !== section.pdf?.page.page_number) { continue; }
                for (const rect of span.rects) {
                    if (!bounds) { bounds = { ...rect }; continue; }
                    const right = Math.max(bounds.x + bounds.width, rect.x + rect.width);
                    const bottom = Math.max(bounds.y + bounds.height, rect.y + rect.height);
                    bounds.x = Math.min(bounds.x, rect.x);
                    bounds.y = Math.min(bounds.y, rect.y);
                    bounds.width = right - bounds.x;
                    bounds.height = bottom - bounds.y;
                }
            }
            return { id: section.id, section, index, start: 0, end: section.content.length,
                first: true, elements: [], content_bounds: bounds };
        }) : [];
        this.PrepareSelection();
        this.SetVirtualWindow(0);
        this.QueueProgressUpdate();
    }

    ngAfterViewInit(): void {
        this.resize_observer = new ResizeObserver(() => {
            this.PositionTaskCards();
            const progress_changed = this.UpdateReadingProgress();
            const viewport_changed = this.UpdatePdfViewportHeight();
            if (progress_changed || viewport_changed) { this.change_detector.markForCheck(); }
            this.QueueVirtualUpdate();
            this.QueueReadingPosition();
        });
        this.resize_observer.observe(this.host.nativeElement);
        if (this.reading_viewport) { this.resize_observer.observe(this.reading_viewport.nativeElement); }
        if (this.reading_toolbar) { this.resize_observer.observe(this.reading_toolbar.nativeElement); }
        this.QueueProgressUpdate();
        this.ObserveVirtualFragments();
        this.QueueVirtualUpdate();
        this.QueueReadingPosition();
    }

    ngAfterViewChecked(): void {
        const viewport = this.reading_viewport?.nativeElement;
        if (!viewport) { return; }
        this.UpdateNavigationTriggers();
        this.ObserveVirtualFragments();
        this.PositionTaskCards();
        if (this.pending_virtual_anchor) {
            const anchor = this.pending_virtual_anchor;
            this.pending_virtual_anchor = undefined;
            const target = this.article_sections?.find(section => Number(section.nativeElement.dataset['virtualIndex']) === anchor.index)?.nativeElement;
            if (target) { viewport.scrollTop += target.getBoundingClientRect().top - viewport.getBoundingClientRect().top + anchor.offset; }
        }
        if (this.pending_virtual_scroll) {
            const seek = this.pending_virtual_scroll;
            const target = this.article_sections?.find(section => Number(section.nativeElement.dataset['virtualIndex']) === seek.index)?.nativeElement;
            if (target) {
                this.pending_virtual_scroll = undefined;
                const rect = target.getBoundingClientRect();
                viewport.scrollTop = seek.progress === 0 ? 0 : seek.progress === 1
                    ? Math.max(0, viewport.scrollHeight - viewport.clientHeight)
                    : Math.max(0, viewport.scrollTop + rect.top - viewport.getBoundingClientRect().top + rect.height * seek.fraction);
                this.QueueProgressUpdate();
            }
        }
        if (this.pending_location) {
            const location = this.pending_location;
            this.pending_location = undefined;
            this.pending_section = undefined;
            this.pending_scroll = undefined;
            this.ScrollToLocation(location, viewport, this.pending_reference);
            this.pending_reference = undefined;
        } else if (this.pending_section) {
            const { uuid, behavior } = this.pending_section;
            this.pending_section = undefined;
            this.pending_scroll = undefined;
            const target = this.article_sections?.find(section => section.nativeElement.dataset['sectionUuid'] === uuid)?.nativeElement;
            if (target) {
                const top = Math.max(0, viewport.scrollTop + target.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 24);
                viewport.scrollTo({ top, behavior });
            }
        } else if (this.pending_scroll !== undefined) {
            viewport.scrollTop = this.pending_scroll;
            this.pending_scroll = undefined;
        }
        if (this.pending_focus) {
            this.ApplyPendingFocus(viewport);
        }
        this.RememberVirtualAnchor();
        this.QueueVirtualUpdate();
        this.QueueReadingPosition();
    }

    private ApplyPendingFocus(viewport: HTMLElement): void {
        const toggle = this.pending_focus === 'annotations' ? this.annotations_toggle
            : this.pending_focus === 'reading' ? undefined : this.contents_toggle;
        const item_id = this.pending_focus === 'annotations' ? this.reading_state.entity_type : this.pending_focus;
        (toggle?.nativeElement.querySelector<HTMLElement>(`button[data-nav-item-id="${item_id}"]`) ?? viewport).focus({ preventScroll: true });
        this.pending_focus = undefined;
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.pdf_document?.Destroy();
        this.resize_observer?.disconnect();
        if (this.reading_update_frame !== undefined) { cancelAnimationFrame(this.reading_update_frame); }
        if (this.virtual_update_frame !== undefined) { cancelAnimationFrame(this.virtual_update_frame); }
    }

    protected DragEnter(event: DragEvent): void {
        if (!this.IsFileDrag(event)) { return; }
        event.preventDefault();
        event.stopPropagation();
        ++this.drag_depth;
    }

    protected SelectLeftNavigation(item: MenuItem, input: HTMLInputElement): void {
        if (item.id === 'library') { this.ToggleLibrary(); }
        else if (item.id === 'contents') { this.ToggleContents(); }
        else if (item.id === 'open-article') { input.click(); }
        else if (item.id === 'system-config') { this.ToggleSystemConfig(); }
    }

    protected SelectRightNavigation(item: MenuItem): void {
        if (item.id === 'view-graph') { this.ToggleGraph(); return; }
        if (item.id === 'create-question') { this.ToggleQuestions(); return; }
        const type = this.annotation_session.panel_types().find(type => type === item.id);
        if (type) { this.ToggleAnnotations(type); }
    }

    protected AnalyzeLibraryArticle(article: Article): void {
        if (this.annotation_session.Metadata(article).is_running) {
            this.annotation_session.Cancel();
            return;
        }
        void this.annotation_session.Analyze(article);
    }

    protected DragOver(event: DragEvent): void {
        if (!this.IsFileDrag(event)) { return; }
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) { event.dataTransfer.dropEffect = 'copy'; }
    }

    protected DragLeave(event: DragEvent): void {
        if (!this.drag_depth) { return; }
        event.preventDefault();
        event.stopPropagation();
        this.drag_depth = Math.max(0, this.drag_depth - 1);
    }

    protected async DropArticle(event: DragEvent): Promise<void> {
        event.preventDefault();
        event.stopPropagation();
        this.drag_depth = 0;
        await this.ImportFiles(Array.from(event.dataTransfer?.files ?? []));
    }

    protected async ChooseArticle(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const files = Array.from(input.files ?? []);
        input.value = '';
        await this.ImportFiles(files);
    }

    private IsFileDrag(event: DragEvent): boolean {
        return Array.from(event.dataTransfer?.types ?? []).includes('Files');
    }

    private async ImportFiles(files: readonly File[]): Promise<void> {
        if (this.destroyed || !files.length) { return; }
        this.import_error = '';
        if (files.length !== 1) {
            this.import_error = '请一次选择一篇文章。';
            this.change_detector.markForCheck();
            return;
        }
        this.UpdateNavigation();
        this.change_detector.markForCheck();
        try {
            const result = await this.session.ImportFile(files[0]);
            if (!this.destroyed && !result.ok) { this.import_error = result.error; }
            else if (!this.destroyed && result.ok) {
                this.reading_state.library_open = false;
                this.CloseLibraryPanels();
                this.pending_focus = 'reading';
            }
        } catch {
            if (!this.destroyed) { this.import_error = '无法导入文章，请重试。'; }
        } finally {
            if (!this.destroyed) {
                this.UpdateNavigation();
                this.change_detector.markForCheck();
            }
        }
    }

    protected Recommend(_article: Article): void {}

    protected SlideRecommendation(list: HTMLElement, direction: number): void {
        const step = list.children[1].getBoundingClientRect().left - list.children[0].getBoundingClientRect().left;
        const end = list.scrollWidth - list.clientWidth;
        const next = list.scrollLeft + direction * step;
        list.scrollTo({ left: next < -1 ? end : next > end + 1 ? 0 : next });
    }

    protected InLibrary(name: string): boolean {
        return this.session.articles().some(article => article.name === name);
    }

    protected async AddRecommendation(item: ArticleRecommendation): Promise<void> {
        this.import_error = '';
        this.adding_recommendations.add(item.url);
        try {
            const response = await fetch(item.url);
            if (!response.ok) {
                this.import_error = '无法导入文章，请重试。';
                return;
            }
            const file = new File([await response.blob()], `${item.name}.pdf`, { type: 'application/pdf' });
            const result = await this.session.ImportFile(file, item);
            if (!result.ok) { this.import_error = result.error; }
        } catch {
            this.import_error = '无法导入文章，请重试。';
        } finally {
            this.adding_recommendations.delete(item.url);
            this.change_detector.markForCheck();
        }
    }

    protected ToggleLibrary(): void {
        this.reading_state.library_open = !this.reading_state.library_open;
        if (this.reading_state.library_open) {
            this.reading_state.agent_debugger_open = false;
            this.reading_state.contents_open = false;
            this.reading_state.system_config_open = false;
            this.reading_state.annotations_open = false;
        } else {
            this.CloseLibraryPanels();
            this.pending_focus = 'library';
        }
        this.UpdateNavigation();
    }

    private CloseLibraryPanels(): void {
        this.triple_article.set(undefined);
        this.task_article.set(undefined);
        this.debugger_article = undefined;
        this.reading_state.agent_debugger_open = false;
        this.reading_state.system_config_open = false;
    }

    protected OpenLibraryArticle(article: Article): void {
        if (!this.session.OpenArticle(article.id)) { return; }
        this.import_error = '';
        this.reading_state.library_open = false;
        this.CloseLibraryPanels();
        this.reading_state.contents_open = false;
        this.pending_focus = 'reading';
        this.UpdateNavigation();
    }

    protected HasLibraryAnalysisData(article: Article): boolean {
        const data = this.session.annotation_data().get(article.id);
        const identity_fields = [entity_fields.type, entity_fields.name, entity_fields.description];
        return !!data && (Object.keys(data.tasks).length > 0 || data.graph.triples.some(triple =>
            triple.subject !== 'article' || !identity_fields.includes(triple.predicate)));
    }

    protected ResetLibraryTriples(article: Article): void {
        const result = this.annotation_session.ResetTriples(article);
        this.import_error = result.ok ? '' : result.error;
        this.UpdateNavigation();
    }

    protected DeleteLibraryArticle(article: Article): void {
        if (this.annotation_session.Metadata(article).is_running) {
            this.annotation_session.Cancel();
        }
        if (!this.session.DeleteArticle(article.id)) {
            return;
        }
        if (this.triple_article()?.id === article.id) { this.triple_article.set(undefined); }
        if (this.task_article()?.id === article.id) { this.task_article.set(undefined); }
        this.import_error = '';
        this.UpdateNavigation();
    }

    protected ToggleContents(): void {
        this.reading_state.contents_open = !this.reading_state.contents_open;
        if (this.reading_state.contents_open) {
            this.reading_state.library_open = false;
            this.CloseLibraryPanels();
        }
        if (!this.reading_state.contents_open) { this.pending_focus = 'contents'; }
        this.UpdateNavigation();
    }

    protected SetQuestionRangeSelection(is_selecting: boolean): void {
        this.is_selecting_question_range.set(is_selecting);
        this.KeepCurrentSection();
    }

    protected ToggleQuestions(): void {
        this.evidence_reference.set(undefined);
        this.is_question_panel_open.update(open => !open);
        this.is_question_feedback_visible.set(false);
        if (this.is_question_panel_open()) {
            this.is_graph_panel_open.set(false);
            this.question_first_section.set(1);
            this.question_last_section.set(this.selected_index + 1);
            this.reading_state.annotations_open = false;
        }
        this.SetQuestionRangeSelection(this.is_question_panel_open());
        this.UpdateNavigation();
    }

    protected ToggleGraph(): void {
        this.evidence_reference.set(undefined);
        const is_open = !this.is_graph_panel_open();
        if (is_open) {
            if (this.is_question_panel_open()) { this.ToggleQuestions(); }
            this.reading_state.annotations_open = false;
        }
        this.is_graph_panel_open.set(is_open);
        this.KeepCurrentSection();
        this.UpdateNavigation();
    }

    protected ToggleAnnotations(type: EntityType = this.reading_state.entity_type): void {
        if (!this.annotation_ready || !this.annotation_session.panel_types().includes(type)) { return; }
        const closing = this.reading_state.annotations_open && this.reading_state.entity_type === type;
        this.reading_state.entity_type = type;
        this.reading_state.annotations_open = !closing;
        if (this.reading_state.annotations_open) {
            if (this.is_graph_panel_open()) { this.ToggleGraph(); }
            if (this.is_question_panel_open()) { this.ToggleQuestions(); }
            this.reading_state.system_config_open = false;
            this.reading_state.agent_debugger_open = false;
        }
        if (!this.reading_state.annotations_open) { this.pending_focus = 'annotations'; }
        this.UpdateNavigation();
    }

    protected ToggleSystemConfig(): void {
        this.reading_state.system_config_open = !this.reading_state.system_config_open;
        this.UpdateNavigation();
    }

    protected ToggleTriples(article: Article): void {
        this.task_article.set(undefined);
        this.triple_article.update(current => current?.id === article.id ? undefined : article);
    }

    protected ToggleTasks(article: Article): void {
        this.triple_article.set(undefined);
        this.task_article.update(current => current?.id === article.id ? undefined : article);
    }

    protected ToggleAgentDebugger(article?: Article): void {
        if (article) {
            this.debugger_article = article;
        }
        this.reading_state.agent_debugger_open = !this.reading_state.agent_debugger_open;
        if (this.reading_state.agent_debugger_open) {
            this.reading_state.library_open = false;
            this.reading_state.contents_open = false;
            this.reading_state.annotations_open = false;
            this.reading_state.system_config_open = false;
        } else {
            this.reading_state.library_open = true;
            this.pending_focus = 'library';
        }
        this.UpdateNavigation();
    }

    protected ClosePanels(event?: Event): void {
        if (this.task_article()) {
            event?.stopPropagation();
            this.task_article.set(undefined);
            return;
        }
        if (this.triple_article()) {
            event?.stopPropagation();
            this.triple_article.set(undefined);
            return;
        }
        if (this.is_graph_panel_open()) {
            event?.stopPropagation();
            this.ToggleGraph();
            return;
        }
        if (this.is_question_panel_open()) {
            event?.stopPropagation();
            this.ToggleQuestions();
            return;
        }
        if (this.reading_state.agent_debugger_open) {
            event?.stopPropagation();
            this.ToggleAgentDebugger();
            return;
        }
        if (!this.reading_state.library_open && !this.reading_state.contents_open && !this.reading_state.annotations_open
            && !this.reading_state.system_config_open && !this.reading_state.agent_debugger_open) { return; }
        event?.stopPropagation();
        const active = this.host.nativeElement.ownerDocument.activeElement;
        if (active?.closest('.system-config-panel') || active?.closest('[data-nav-item-id="system-config"]')) { this.pending_focus = 'system-config'; }
        else if (active?.closest('.library-view') || active?.closest('[data-nav-item-id="library"]')) { this.pending_focus = 'library'; }
        else if (active?.closest('.contents-panel, .contents-rail')) { this.pending_focus = 'contents'; }
        else if (active?.closest('.annotations-panel, .annotations-rail')) { this.pending_focus = 'annotations'; }
        else { this.pending_focus = 'reading'; }
        this.reading_state.library_open = false;
        this.reading_state.contents_open = false;
        this.reading_state.annotations_open = false;
        this.reading_state.system_config_open = false;
        this.reading_state.agent_debugger_open = false;
        this.UpdateNavigation();
    }

    protected SelectSection(section: ArticleSection): void {
        this.reading_state.selected_section_id = section.id;
        this.PrepareSelection();
        this.pending_scroll = undefined;
        if (this.virtualized) {
            this.RequestVirtualScroll(this.virtual_article!.FragmentAt(section.id), 0);
            this.pending_section = undefined;
        } else { this.pending_section = { uuid: section.id, behavior: 'smooth' }; }
        this.pending_focus = 'reading';
        this.QueueProgressUpdate();
    }

    protected MoveSection(offset: number): void {
        const section = this.sections[this.selected_index + offset];
        if (section) { this.SelectSection(section); }
    }

    protected FollowEvidence(reference: SourceReference): void {
        const source = LocateReference(reference, this.sections);
        if (!source) { return; }
        this.evidence_reference.set(reference);
        this.FollowAnnotation(source.start_location, reference);
    }

    protected FollowAnnotation(location: AnnotationLocation, reference?: SourceReference): void {
        this.pending_reference = reference;
        const evidence = reference ? LocateReference(reference, this.sections) : undefined;
        const source = evidence ? { ...evidence, section: this.sections[evidence.section_index]! }
            : ResolveAnnotationLocation(location, this.sections);
        if (!source) { return; }
        const { section, start, end } = source;
        this.SelectSection(section);
        if (this.virtualized) {
            this.RequestVirtualScroll(this.virtual_article!.FragmentAt(section.id, Math.max(start, end - 1)), 0);
            this.pending_virtual_scroll = undefined;
        }
        this.pending_location = location;
    }

    protected FollowReference(event: MouseEvent): void {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) { return; }
        const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
        const href = link?.getAttribute('href');
        if (!href?.startsWith('#')) { return; }
        const section = this.sections.find(section => `#${section.id}` === href);
        if (!section) { return; }
        event.preventDefault();
        this.SelectSection(section);
    }

    protected SetViewMode(mode: 'pdf' | 'markdown'): void {
        if (this.view_mode === mode) { return; }
        this.pending_virtual_scroll = undefined;
        this.pending_virtual_anchor = undefined;
        this.view_mode = mode;
        this.KeepCurrentSection();
    }

    protected SetPdfFit(fit: 'page' | 'content'): void {
        if (this.pdf_fit === fit) { return; }
        this.pdf_fit = fit;
        this.KeepCurrentSection();
    }

    private KeepCurrentSection(): void {
        this.pending_scroll = undefined;
        if (this.virtualized && this.selected_section) {
            const position = this.reading_position();
            const index = this.virtual_article!.FragmentAt(this.selected_section.id,
                position?.section_id === this.selected_section.id ? position.offset : 0);
            this.RequestVirtualScroll(index, 0);
            this.pending_section = undefined;
            return;
        }
        if (this.selected_section) { this.pending_section = { uuid: this.selected_section.id, behavior: 'auto' }; }
        this.QueueProgressUpdate();
    }

    private UpdatePdfViewportHeight(): boolean {
        const viewport = this.reading_viewport?.nativeElement;
        const toolbar_height = this.reading_toolbar?.nativeElement.getBoundingClientRect().height ?? 48;
        const height = viewport ? Math.max(0, viewport.clientHeight - toolbar_height - 72) : 0;
        // Let the last line of the article scroll past the one-third reading boundary.
        const clearance = Math.max(toolbar_height + 48, Math.ceil((viewport?.clientHeight ?? 0) * 2 / 3) + 24);
        if (height === this.pdf_viewport_height && clearance === this.end_clearance) { return false; }
        this.pdf_viewport_height = height;
        this.end_clearance = clearance;
        return true;
    }

    protected OnScroll(): void {
        const viewport = this.reading_viewport?.nativeElement;
        if (!viewport) { return; }
        this.RememberVirtualAnchor();
        this.UpdateReadingProgress();
        this.SyncVisibleSection(viewport);
        this.QueueVirtualUpdate();
        this.QueueReadingPosition();
    }

    protected SeekReadingProgress(fraction: number): void {
        const viewport = this.reading_viewport?.nativeElement;
        if (!viewport || !Number.isFinite(fraction)) { return; }
        const progress = Math.max(0, Math.min(1, fraction));
        if (this.virtualized && this.virtual_article!.fragments.length) {
            const target = this.virtual_article!.Locate(progress);
            const fragment = this.virtual_article!.fragments[target.index];
            this.reading_state.selected_section_id = fragment.section.id;
            this.PrepareSelection();
            this.pending_location = undefined;
            this.pending_section = undefined;
            this.pending_scroll = undefined;
            this.RequestVirtualScroll(target.index, target.fraction, progress);
            this.reading_progress = progress;
            return;
        }
        viewport.scrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight) * progress;
        this.OnScroll();
    }

    private QueueReadingPosition(): void {
        if (this.destroyed || this.reading_update_queued) { return; }
        this.reading_update_queued = true;
        const update = (): void => {
            this.reading_update_frame = undefined;
            this.reading_update_queued = false;
            if (!this.destroyed) { this.UpdateReadingPosition(); }
        };
        if (typeof requestAnimationFrame === 'function') { this.reading_update_frame = requestAnimationFrame(update); }
        else { queueMicrotask(update); }
    }

    private UpdateReadingPosition(): void {
        if (this.is_selecting_pages) { return; }
        const viewport = this.reading_viewport?.nativeElement;
        if (!viewport) { return; }
        const position = ReadArticlePosition(viewport, this.article_sections?.map(section => section.nativeElement) ?? [], this.sections);
        const previous = this.reading_position();
        if (position?.section_id !== previous?.section_id || position?.offset !== previous?.offset) { this.reading_position.set(position); }
    }

    private ScrollToLocation(location: AnnotationLocation, viewport: HTMLElement, reference?: SourceReference): void {
        const evidence = reference ? LocateReference(reference, this.sections) : undefined;
        const source = evidence ? { ...evidence, section: this.sections[evidence.section_index]! }
            : ResolveAnnotationLocation(location, this.sections);
        if (!source) { return; }
        const { section, start, end } = source;
        const at = Math.max(start, end - 1);
        const rendered_section = this.article_sections?.find(entry => {
            const element = entry.nativeElement;
            return element.dataset['sectionUuid'] === section.id && (!this.virtualized
                || Number(element.dataset['sourceStart']) <= at && Number(element.dataset['sourceEnd']) > at);
        })?.nativeElement;
        if (!rendered_section) { return; }
        let bottom = rendered_section.getBoundingClientRect().top;
        const paper = rendered_section.querySelector<HTMLElement>('.pdf-paper');
        if (reference?.rect) {
            const page = paper ?? rendered_section.querySelector<HTMLElement>('.pdf-markdown-paper');
            if (page) {
                const rect = page.getBoundingClientRect();
                const y = reference.rect.y + reference.rect.height;
                bottom = rect.top + (y - Number(page.dataset['cropY'] ?? 0)) / Number(page.dataset['cropHeight'] ?? 1) * rect.height;
            }
        } else if (paper && section.pdf) {
            const span = section.pdf.source_spans.find(span => span.start < end && span.end >= end);
            if (span?.rects.length) {
                const rect = paper.getBoundingClientRect();
                const y = Math.max(...span.rects.map(rect => rect.y + rect.height));
                bottom = rect.top + (y - Number(paper.dataset['cropY'] ?? 0)) / Number(paper.dataset['cropHeight'] ?? 1) * rect.height;
            }
        } else {
            const mapped = Array.from(rendered_section.querySelectorAll<HTMLElement>('[data-source-start][data-source-end]'))
                .filter(element => Number(element.dataset['sourceStart']) <= at && Number(element.dataset['sourceEnd']) > at)
                .sort((left, right) => (Number(left.dataset['sourceEnd']) - Number(left.dataset['sourceStart']))
                    - (Number(right.dataset['sourceEnd']) - Number(right.dataset['sourceStart'])))[0];
            if (mapped) {
                bottom = mapped.getBoundingClientRect().bottom;
                const start = Number(mapped.dataset['sourceStart']);
                const end = Number(mapped.dataset['sourceEnd']);
                if (mapped.textContent === section.content.slice(start, end)) {
                    const walker = mapped.ownerDocument.createTreeWalker(mapped, 4);
                    let remaining = at - start;
                    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                        const text = node as Text;
                        if (remaining >= text.length) { remaining -= text.length; continue; }
                        const range = mapped.ownerDocument.createRange();
                        range.setStart(text, remaining);
                        range.setEnd(text, Math.min(text.length, remaining + 1));
                        if (typeof range.getBoundingClientRect === 'function') { bottom = range.getBoundingClientRect().bottom; }
                        break;
                    }
                }
            } else {
                // A distant page has a measured sheet before its lazy Markdown children exist.
                const markdown_paper = rendered_section.querySelector<HTMLElement>('.pdf-markdown-paper');
                const block = section.pdf?.layout_blocks.find(block => block.start <= at && at < block.end);
                if (markdown_paper && block) {
                    const rect = markdown_paper.getBoundingClientRect();
                    bottom = rect.top + (block.rect.y + block.rect.height) * rect.height;
                }
            }
        }
        viewport.scrollTo({ top: Math.max(0, viewport.scrollTop + bottom - viewport.getBoundingClientRect().top - viewport.clientHeight / 3 + 2),
            behavior: this.virtualized ? 'auto' : 'smooth' });
    }

    private VirtualBounds(): { start: number; end: number } {
        return { start: 0, end: this.virtual_article!.fragments.length };
    }

    private VirtualContentTop(viewport: HTMLElement): number {
        return this.virtual_content ? viewport.scrollTop + this.virtual_content.nativeElement.getBoundingClientRect().top
            - viewport.getBoundingClientRect().top : 0;
    }

    /** Source progress follows the visible fragment, independently of estimated spacer heights. */
    private VirtualPoint(): { index: number; fraction: number } | undefined {
        const model = this.virtual_article;
        const viewport = this.reading_viewport?.nativeElement;
        if (!model || !viewport || !model.fragments.length) { return undefined; }
        const top = viewport.getBoundingClientRect().top;
        for (const section of this.article_sections ?? []) {
            const element = section.nativeElement;
            const index = Number(element.dataset['virtualIndex']);
            const rect = element.getBoundingClientRect();
            if (!Number.isInteger(index) || rect.height <= 0 || rect.bottom <= top) { continue; }
            if (rect.top > top) {
                if (index === 0 && viewport.scrollTop <= this.VirtualContentTop(viewport)) { return { index: 0, fraction: 0 }; }
                break;
            }
            return { index, fraction: Math.max(0, Math.min(1, (top - rect.top) / rect.height)) };
        }
        const bounds = this.VirtualBounds();
        const offset = Math.max(0, viewport.scrollTop - this.VirtualContentTop(viewport)) + model.offset(bounds.start);
        const index = Math.max(bounds.start, Math.min(bounds.end - 1, model.IndexAt(offset)));
        return { index, fraction: Math.max(0, Math.min(1, (offset - model.offset(index)) / model.height(index))) };
    }

    private SetVirtualWindow(top?: number): boolean {
        if (!this.virtualized) { this.virtual_before = this.virtual_after = 0; return false; }
        const model = this.virtual_article!;
        const viewport = this.reading_viewport?.nativeElement;
        const bounds = this.VirtualBounds();
        const base = model.offset(bounds.start);
        const offset = top ?? base + Math.max(0, (viewport?.scrollTop ?? 0) - (viewport ? this.VirtualContentTop(viewport) : 0));
        const range = model.Window(offset, viewport?.clientHeight || 800);
        const before = model.offset(range.start) - base;
        const after = model.offset(bounds.end) - model.offset(range.end);
        const changed = range.start !== this.virtual_range.start || range.end !== this.virtual_range.end
            || Math.abs(before - this.virtual_before) > 0.5 || Math.abs(after - this.virtual_after) > 0.5;
        this.virtual_range = range;
        this.virtual_before = before;
        this.virtual_after = after;
        return changed;
    }

    private RequestVirtualScroll(index: number, fraction: number, progress?: number): void {
        const model = this.virtual_article;
        if (!model || index < 0 || index >= model.fragments.length) { return; }
        this.pending_virtual_anchor = undefined;
        this.virtual_anchor = undefined;
        this.pending_virtual_scroll = { index, fraction, progress };
        this.SetVirtualWindow(model.offset(index) + model.height(index) * fraction);
        this.QueueVirtualUpdate();
    }

    private RememberVirtualAnchor(): void {
        const viewport = this.reading_viewport?.nativeElement;
        if (!this.virtualized || !viewport || this.pending_virtual_scroll) { return; }
        if (this.virtual_anchor && Math.abs(this.virtual_anchor.scroll_top - viewport.scrollTop) < 0.5) { return; }
        const top = viewport.getBoundingClientRect().top;
        const element = this.article_sections?.find(section => section.nativeElement.getBoundingClientRect().bottom > top)?.nativeElement;
        if (!element || element.getBoundingClientRect().height <= 0) { return; }
        if (element.getBoundingClientRect().top > top && viewport.scrollTop > this.VirtualContentTop(viewport)) {
            this.virtual_anchor = undefined;
            return;
        }
        this.virtual_anchor = { index: Number(element.dataset['virtualIndex']),
            offset: top - element.getBoundingClientRect().top, scroll_top: viewport.scrollTop };
    }

    private PositionTaskCards(): void {
        const viewport = this.reading_viewport?.nativeElement.getBoundingClientRect();
        if (!viewport) { return; }
        const occupied: DOMRect[] = [];
        this.task_cards?.forEach(group => group.PositionCards(viewport, occupied));
    }

    private ObserveVirtualFragments(): void {
        if (!this.resize_observer) { return; }
        const page = this.reading_page?.nativeElement;
        if (page !== this.observed_reading_page) {
            if (this.observed_reading_page) { this.resize_observer.unobserve(this.observed_reading_page); }
            if (page) { this.resize_observer.observe(page); }
            this.observed_reading_page = page;
        }
        const current = new Set(this.virtualized ? this.article_sections?.map(section => section.nativeElement) ?? [] : []);
        this.task_cards?.forEach(group => {
            for (const element of group.LayoutElements()) { current.add(element); }
        });
        for (const element of this.observed_fragments) {
            if (!current.has(element)) { this.resize_observer.unobserve(element); this.observed_fragments.delete(element); }
        }
        for (const element of current) {
            if (!this.observed_fragments.has(element)) { this.resize_observer.observe(element); this.observed_fragments.add(element); }
        }
    }

    private QueueVirtualUpdate(): void {
        if (!this.virtualized || this.destroyed || this.virtual_update_queued) { return; }
        this.virtual_update_queued = true;
        const update = (): void => {
            this.virtual_update_queued = false;
            this.virtual_update_frame = undefined;
            if (!this.destroyed) { this.UpdateVirtualWindow(); }
        };
        if (typeof requestAnimationFrame === 'function') { this.virtual_update_frame = requestAnimationFrame(update); }
        else { queueMicrotask(update); }
    }

    private UpdateVirtualWindow(): void {
        const model = this.virtual_article;
        const viewport = this.reading_viewport?.nativeElement;
        if (!this.virtualized || !model || !viewport || viewport.clientHeight <= 0 || this.reading_state.library_open) { return; }
        const top = viewport.getBoundingClientRect().top;
        const anchor = this.article_sections?.find(section => section.nativeElement.getBoundingClientRect().bottom > top)?.nativeElement;
        // Image loads and reflow can move an earlier fragment without a scroll event.
        const remembered = this.virtual_anchor && Math.abs(this.virtual_anchor.scroll_top - viewport.scrollTop) < 0.5
            ? this.virtual_anchor : undefined;
        const anchor_index = remembered?.index ?? (anchor ? Number(anchor.dataset['virtualIndex']) : -1);
        const anchor_offset = remembered?.offset ?? (anchor ? top - anchor.getBoundingClientRect().top : 0);
        let measured = model.SetWidth(this.virtual_content?.nativeElement.clientWidth || 640);
        for (const section of this.article_sections ?? []) {
            const index = Number(section.nativeElement.dataset['virtualIndex']);
            const height = section.nativeElement.getBoundingClientRect().height;
            if (Number.isInteger(index) && height > 0) { measured = model.Measure(index, height) || measured; }
        }
        const anchored = measured && anchor_index >= 0 && !this.pending_virtual_scroll && !this.pending_location && this.pending_scroll === undefined;
        const window_changed = this.SetVirtualWindow(anchored ? model.offset(anchor_index) + anchor_offset : undefined);
        if (anchored) { this.pending_virtual_anchor = { index: anchor_index, offset: anchor_offset }; }
        const progress_changed = this.UpdateReadingProgress();
        if (measured || window_changed || progress_changed) { this.change_detector.markForCheck(); }
    }

    private PrepareSelection(): void {
        this.selected_index = this.sections.findIndex(section => section.id === this.reading_state.selected_section_id);
        this.selected_section = this.sections[this.selected_index];
        this.UpdateNavigation();
    }

    private UpdateNavigation(): void {
        const toggle = (open: boolean, label: string) => `${UiText(open ? '隐藏' : '显示')} ${UiText(label).toLowerCase()}`;
        this.library_item.tooltip = toggle(this.reading_state.library_open, this.library_item.name);
        this.contents_item.name = toggle(this.reading_state.contents_open, this.navigation_label);
        this.contents_item.tooltip = this.sections.length
            ? `${this.contents_item.name} · ${this.section_label} ${this.selected_index + 1} / ${this.sections.length}` : this.contents_item.name;
        for (const item of this.annotations_navigation) {
            const active = this.reading_state.annotations_open && this.reading_state.entity_type === item.id;
            item.tooltip = toggle(active, item.name);
        }
        this.system_config_item.tooltip = toggle(this.reading_state.system_config_open, this.system_config_item.name);
    }

    private UpdateNavigationTriggers(): void {
        for (const [toggle, item_id, id, expanded] of [
            [this.contents_toggle, 'library', this.library_id, this.reading_state.library_open],
            [this.contents_toggle, 'contents', this.contents_id, this.reading_state.contents_open],
            [this.contents_toggle, 'system-config', this.system_config_id, this.reading_state.system_config_open],
            [this.annotations_toggle, 'create-question', this.question_panel_id, this.is_question_panel_open()],
            [this.annotations_toggle, 'view-graph', this.graph_panel_id, this.is_graph_panel_open()],
            ...this.annotations_navigation.map(item => [this.annotations_toggle, item.id, this.annotations_id,
                this.reading_state.annotations_open && this.reading_state.entity_type === item.id] as const),
        ] as const) {
            const button = toggle?.nativeElement.querySelector(`button[data-nav-item-id="${item_id}"]`);
            button?.setAttribute('aria-controls', id);
            button?.setAttribute('aria-expanded', String(expanded));
        }
    }

    private UpdateReadingProgress(): boolean {
        const viewport = this.reading_viewport?.nativeElement;
        if (this.virtualized) {
            const model = this.virtual_article!;
            const point = this.VirtualPoint();
            const bounds = this.VirtualBounds();
            const at_end = !!viewport && viewport.clientHeight > 0 && viewport.scrollHeight > 0
                && (viewport.scrollHeight <= viewport.clientHeight || viewport.scrollTop > 0 && viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2);
            const progress = !viewport || viewport.clientHeight <= 0 || !point ? 0
                : at_end ? model.ProgressAt(Math.max(bounds.start, bounds.end - 1), 1)
                : model.ProgressAt(point.index, point.fraction);
            const scrollable = !!viewport && viewport.clientHeight > 0 && model.fragments.length > 0
                && (model.fragments.length > 1 || viewport.scrollHeight > viewport.clientHeight);
            if (progress === this.reading_progress && scrollable === this.reading_scrollable) { return false; }
            this.reading_progress = progress;
            this.reading_scrollable = scrollable;
            return true;
        }
        const distance = viewport ? viewport.scrollHeight - viewport.clientHeight : 0;
        const page_progress = !viewport || viewport.clientHeight <= 0 || !this.sections.length
            ? 0 : distance <= 0 ? 1 : Math.max(0, Math.min(1, viewport.scrollTop / distance));
        const progress = page_progress;
        const scrollable = !!viewport && viewport.clientHeight > 0 && this.sections.length > 0
            && distance > 0;
        if (progress === this.reading_progress && scrollable === this.reading_scrollable) { return false; }
        this.reading_progress = progress;
        this.reading_scrollable = scrollable;
        return true;
    }

    private QueueProgressUpdate(): void {
        if (this.progress_update_queued) { return; }
        this.progress_update_queued = true;
        queueMicrotask(() => {
            this.progress_update_queued = false;
            if (!this.destroyed && this.UpdateReadingProgress()) { this.change_detector.markForCheck(); }
        });
    }

    private SyncVisibleSection(viewport: HTMLElement): void {
        if (this.is_selecting_pages) { return; }
        if (this.pending_virtual_scroll || this.pending_section || this.pending_location || this.pending_scroll !== undefined) { return; }
        if (this.virtualized) {
            const point = this.VirtualPoint();
            const section = point && this.virtual_article!.fragments[point.index]?.section;
            if (section && section.id !== this.reading_state.selected_section_id) {
                this.reading_state.selected_section_id = section.id;
                this.PrepareSelection();
            }
            return;
        }
        const sections = this.article_sections?.toArray() ?? [];
        if (!sections.length) { return; }
        const boundary = viewport.getBoundingClientRect().top + 32;
        let active = sections[0];
        if (viewport.scrollTop > 0 && viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2) {
            active = sections[sections.length - 1];
        } else {
            for (const section of sections) {
                if (section.nativeElement.getBoundingClientRect().top > boundary) { break; }
                active = section;
            }
        }
        const uuid = active.nativeElement.dataset['sectionUuid'];
        if (uuid === this.reading_state.selected_section_id) { return; }
        this.reading_state.selected_section_id = uuid;
        this.PrepareSelection();
    }
}
