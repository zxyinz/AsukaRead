import { computed, inject, Injectable, signal, type OnDestroy } from '@angular/core';
import type { Article } from '../article/article';
import { ArticleSession } from '../article/article-session';
import { PdfDocumentSession } from '../article/pdf/pdf-document';
import { ReaderAgentRunner } from '../assistant/reader-agent-runner';
import { Agent } from '../generation/agent/agent';
import { AgentType } from '../generation/agent/agent-type';
import { LLMToolbox } from '../generation/tool/llm-toolbox';
import { ArticleTaskContext } from '../article/task-context';
import { CreatePaperReadingTasks } from './paper-reading-tasks';
import { PluginRegistry } from '../plugin/registry';
import { PluginName } from '../plugin/type';
import { LLMSettings } from '../server/llm/llm-settings';
import { IsLLMConfigured } from '../server/llm/provider';
import { Success, type Result } from '../common/result';
import { annotation_configs, AnnotationScope, AnnotationProcessKind, CollectEntityTypes, type AnnotationConfig } from './annotation-config';
import { ArticleAnalysisStatus, type ArticleAnalysisMetadata } from './analysis-metadata';
import { AnnotationToolContext } from './annotation-tool-context';
import { AnnotationCoordinatorContext } from './coordinator';
import { ClassifyArticle } from './classification';
import { BuildAnnotationBatches, BuildAnnotationMessage, NextContentPosition } from './content';
import { ReadAnnotationImages } from './images';
import { GetParagraphs } from './location';
import { BuildReaderInstructions } from './instructions';
import { ReadEntities, ReadEntityTypes } from './entities';
import { ReaderSkills } from './skill/reader-skills';
import { read_facts_tool } from './tool/read-facts.tool';
import { CreateAssignTaskTool } from './tool/assign-task.tool';
import { DocumentType } from './type/document-type';
import type { AnnotationContent, TextPosition } from './type/types';
import { CommonEntityType } from './schema/common';
import type { EntityType } from './schema/schema';
import type { AgentDebugScope } from '../viewer/assistant/debugger/type';

interface AnnotationProcessState {
    batches: readonly AnnotationContent[];
    attempts: Map<number, number>;
    completed_batches: Set<number>;
    failures: Map<number, string>;
    updating: boolean;
}

interface ArticleAnnotationState {
    processes: Record<string, AnnotationProcessState>;
    document_type?: DocumentType;
    has_started: boolean;
    error: string;
}

/** 按书籍保留分析阶段的进度，所有批注从该书图谱读取。 */
@Injectable({ providedIn: 'root' })
export class AnnotationSession implements OnDestroy {
    private readonly articles = inject(ArticleSession);
    private readonly settings = inject(LLMSettings);
    private readonly runner = inject(ReaderAgentRunner);
    private readonly plugins = inject(PluginRegistry);
    private readonly current_processes = signal<Record<string, AnnotationProcessState>>({});
    private readonly current_document_type = signal<DocumentType | undefined>(undefined);
    private readonly currently_classifying = signal(false);
    private readonly current_error = signal('');
    private readonly saved_articles = new WeakMap<Article, ArticleAnnotationState>();
    private readonly article = signal(this.articles.article());
    private controller?: AbortController;
    private has_started = false;

    readonly classifying = computed(() => this.articles.article() === this.article() && this.currently_classifying());
    readonly document_type = computed(() => {
        const article = this.articles.article();
        return this.Snapshot(article)?.document_type ?? this.articles.annotation_data().get(article.id)?.document_type;
    });
    readonly panel_types = computed<readonly EntityType[]>(() => {
        const article = this.articles.article();
        const data = this.articles.annotation_data().get(article.id);
        const present = data ? ReadEntityTypes(data.graph, article.sections) : [];
        if (!present.length) { return []; }
        const type = this.document_type();
        return type ? [...new Set([...present, ...CollectEntityTypes(annotation_configs[type])])].filter(type => type !== CommonEntityType.ARTICLE) : present;
    });

    private Snapshot(article: Article): ArticleAnnotationState | undefined {
        if (article === this.article()) {
            return { processes: this.current_processes(),
                document_type: this.current_document_type(), has_started: this.has_started, error: this.current_error() };
        }
        return this.saved_articles.get(article);
    }

    private UseArticle(article: Article): void {
        if (article === this.article()) { return; }
        this.Cancel();
        const previous = this.article();
        this.saved_articles.set(previous, this.Snapshot(previous)!);
        const saved = this.saved_articles.get(article);
        this.article.set(article);
        this.current_processes.set(saved?.processes ?? {});
        this.current_document_type.set(saved?.document_type);
        this.current_error.set(saved?.error ?? '');
        this.has_started = saved?.has_started ?? false;
    }

    private IsActive(article: Article, signal: AbortSignal): boolean {
        return !signal.aborted && this.controller?.signal === signal && this.article() === article;
    }

    /** 按依赖顺序处理各阶段的全部批次，失败不阻止后续任务。 */
    private async Annotate(article: Article, config: AnnotationConfig, signal: AbortSignal): Promise<void> {
        const page_images = article.format === 'pdf' && article.is_image_heavy === true;
        const pdf_document = page_images ? new PdfDocumentSession(article.pdf!) : undefined;
        try {
            const coordinator_config = this.settings.coordinator();
            const worker_config = this.settings.worker();
            const pending = [...config.processes];
            const finished = new Set<string>();
            while (pending.length) {
                if (!this.IsActive(article, signal)) { return; }
                const ready_index = pending.findIndex(process => process.dependencies.every(name => finished.has(name)));
                if (ready_index < 0) {
                    this.current_error.set(`分析阶段存在缺失或循环依赖：${pending.map(process => process.name).join('、')}。`);
                    return;
                }
                const process = pending.splice(ready_index, 1)[0];
                const state = this.current_processes()[process.name];
                if (process.kind !== AnnotationProcessKind.ANALYSIS) {
                    state.updating = true;
                    this.current_processes.update(states => ({ ...states }));
                    const errors: string[] = [];
                    if (process.kind === AnnotationProcessKind.PAPER_READING_TASKS) {
                        const result = CreatePaperReadingTasks(article, this.articles);
                        if (!result.ok) { errors.push(result.error); }
                    } else {
                        const tasks = Object.values(this.articles.annotation_data().get(article.id)!.tasks)
                            .filter(task => task.plugin_name !== PluginName.QUESTIONNAIRE);
                        for (const [task_index, task] of tasks.entries()) {
                            if (!this.IsActive(article, signal)) { return; }
                            if (task.data !== undefined) { continue; }
                            const attempt = (state.attempts.get(task.id) ?? 0) + 1;
                            state.attempts.set(task.id, attempt);
                            const scope: AgentDebugScope = { process_name: process.name,
                                batch_number: task_index + 1, batch_count: tasks.length, attempt };
                            const context = new ArticleTaskContext({ article, task_id: task.id, signal, scope }, this.articles, this.plugins, this.runner);
                            const result = await context.Create({ coordinator: coordinator_config, worker: worker_config });
                            if (!result.ok) { errors.push(`任务 ${task.id}：${result.error}`); }
                        }
                    }
                    if (!this.IsActive(article, signal)) { return; }
                    state.updating = false;
                    if (errors.length) {
                        state.failures.set(0, errors.join('\n'));
                        state.completed_batches.delete(0);
                    } else {
                        state.failures.clear();
                        state.completed_batches.add(0);
                    }
                    this.current_processes.update(states => ({ ...states }));
                    finished.add(process.name);
                    continue;
                }
                for (const [batch_index, content] of state.batches.entries()) {
                    if (!this.IsActive(article, signal)) { return; }
                    if (state.completed_batches.has(batch_index)) { continue; }
                    const message = BuildAnnotationMessage(article, content, page_images);
                    state.updating = true;
                    this.current_processes.update(states => ({ ...states }));
                    const attachments = await ReadAnnotationImages(article, content, signal, pdf_document);
                    if (!this.IsActive(article, signal)) { return; }
                    if (!attachments.ok) {
                        state.failures.set(batch_index, attachments.error);
                        state.updating = false;
                        this.current_processes.update(states => ({ ...states }));
                        continue;
                    }
                    const coordinator_skills = ReaderSkills(config.type, AgentType.COORDINATOR, page_images);
                    const worker_skills = ReaderSkills(config.type, AgentType.WORKER, page_images);
                    const attempt = (state.attempts.get(batch_index) ?? 0) + 1;
                    state.attempts.set(batch_index, attempt);
                    const scope: AgentDebugScope = { process_name: process.name,
                        batch_number: batch_index + 1, batch_count: state.batches.length, attempt };
                    const label = `${process.name} · 批次 ${scope.batch_number}/${scope.batch_count} · 第 ${attempt} 次`;
                    const coordinator = new Agent(`${label} · 协调者`, { type: AgentType.COORDINATOR });
                    const worker = coordinator.Fork(`${label} · 工作者`, { type: AgentType.WORKER });
                    const facts = new AnnotationToolContext(article, content, this.articles, config.schema);
                    const instructions = BuildReaderInstructions(config, process);
                    const context = new AnnotationCoordinatorContext(this.articles, {
                        agent: worker, runner: this.runner,
                        document: { id: article.id, name: article.name }, signal,
                        article, content, schema: config.schema, pdf_document, scope,
                        instructions, skills: worker_skills,
                    });
                    if (!this.IsActive(article, signal)) { return; }
                    const result = await this.runner.Execute({
                        config: coordinator_config, agent: coordinator, signal, scope,
                        document: { id: article.id, name: article.name }, label: coordinator.name,
                        input: message.input,
                        attachments: attachments.value,
                        instructions: `${instructions}\n\n${message.instructions}`,
                        toolbox: new LLMToolbox([read_facts_tool, CreateAssignTaskTool(page_images)],
                            { coordinator: context, config: worker_config, facts }, coordinator_skills),
                    });
                    if (!this.IsActive(article, signal)) { return; }
                    if (result.ok) {
                        state.completed_batches.add(batch_index);
                        state.failures.delete(batch_index);
                    } else {
                        state.failures.set(batch_index, result.error);
                    }
                    state.updating = false;
                    this.current_processes.update(states => ({ ...states }));
                }
                finished.add(process.name);
            }
        } finally { pdf_document?.Destroy(); }
    }

    /** 从配置和各阶段实际完成的批次生成书库任务信息。 */
    Metadata(article: Article): ArticleAnalysisMetadata {
        const snapshot = this.Snapshot(article);
        const document_type = snapshot?.document_type ?? this.articles.annotation_data().get(article.id)?.document_type;
        const config = document_type ? annotation_configs[document_type] : undefined;
        const processes = config?.processes.filter(process => snapshot?.processes[process.name]).map(process => {
            const state = snapshot?.processes[process.name];
            return { name: process.name,
                progress: state ? (state.batches.length ? Math.floor(state.completed_batches.size / state.batches.length * 100) : 100) : 0,
                updating: state?.updating ?? false,
                error: [...state?.failures.entries() ?? []].map(([index, error]) => `批次 ${index + 1}：${error}`).join('\n') };
        }) ?? [];
        const is_classifying = article === this.article() && this.currently_classifying();
        const is_running = is_classifying || processes.some(process => process.updating);
        const error = [snapshot?.error ?? '', ...processes.filter(process => process.error)
            .map(process => `${process.name}：${process.error}`)].filter(Boolean).join('\n');
        const progress = processes.length ? Math.floor(processes.reduce((sum, process) => sum + process.progress, 0) / processes.length) : 0;
        const completed_processes = processes.filter(process => process.progress === 100).length;
        let status = snapshot?.has_started ? ArticleAnalysisStatus.PAUSED : ArticleAnalysisStatus.NOT_STARTED;
        if (is_classifying) { status = ArticleAnalysisStatus.CLASSIFYING; }
        else if (is_running) { status = ArticleAnalysisStatus.ANALYZING; }
        else if (error) { status = ArticleAnalysisStatus.FAILED; }
        else if (progress === 100) { status = ArticleAnalysisStatus.COMPLETED; }
        return { status, is_running, document_type, progress, completed_processes,
            has_content: article.format === 'pdf' && article.sections.length > 0
                || article.sections.some(section => section.content.length > 0), error, processes };
    }

    /** 返回产生指定批注类型的阶段状态。 */
    Status(type: EntityType): { updating: boolean; error: string } {
        const snapshot = this.Snapshot(this.articles.article());
        const config = snapshot?.document_type ? annotation_configs[snapshot.document_type] : undefined;
        const states = config?.processes.filter(process => process.entity_types.includes(type))
            .map(process => snapshot!.processes[process.name]) ?? [];
        return { updating: states.some(state => state.updating),
            error: states.flatMap(state => [...state.failures.values()]).join('\n') };
    }

    Visible(type: EntityType, position?: TextPosition, chapter_id = position?.section_id) {
        const article = this.articles.article();
        const data = this.articles.annotation_data().get(article.id);
        if (!data || !this.panel_types().includes(type)) { return []; }
        const last = article.sections.at(-1);
        const endpoint = position ?? (data.is_pre_generated && last
            ? { section_id: last.id, offset: last.content.length } : undefined);
        if (!endpoint) { return []; }
        const config = annotation_configs[this.document_type() ?? DocumentType.OTHER];
        return ReadEntities(data.graph, article.sections, config.schema, type, endpoint, chapter_id, data.is_pre_generated);
    }

    /** 分析各配置阶段；续跑时仅处理未完成或失败的批次。 */
    async Analyze(article: Article): Promise<void> {
        this.UseArticle(article);
        if (this.controller) { return; }
        const last = article.sections.at(-1);
        if (!last) { return; }
        this.has_started = true;
        this.current_error.set('');
        const has_coordinator = IsLLMConfigured(this.settings.coordinator());
        const has_worker = IsLLMConfigured(this.settings.worker());
        if (!has_coordinator || !has_worker) {
            this.current_error.set('请在系统设置中配置协调者和工作者模型。');
            return;
        }
        const controller = new AbortController();
        this.controller = controller;
        let type = this.current_document_type();
        if (!type) {
            const endpoint = NextContentPosition(article.sections, undefined, 100, false);
            if (!endpoint.ok) {
                this.current_error.set(endpoint.error);
                this.controller = undefined;
                return;
            }
            let input = '';
            if (endpoint.value) {
                const section_index = article.sections.findIndex(section => section.id === endpoint.value!.section_id);
                const sample = BuildAnnotationBatches(article.sections, section_index, undefined, endpoint.value, AnnotationScope.ARTICLE);
                if (!sample.ok) {
                    this.current_error.set(sample.error);
                    this.controller = undefined;
                    return;
                }
                if (sample.value.length) { input = BuildAnnotationMessage(article, sample.value[0]).input; }
            }
            if (!input && article.format !== 'pdf') { this.controller = undefined; return; }
            this.currently_classifying.set(true);
            const classification = await ClassifyArticle(article.name, input, controller.signal);
            if (!this.IsActive(article, controller.signal)) { return; }
            this.currently_classifying.set(false);
            if (!classification.ok) {
                this.current_error.set(classification.error);
                this.controller = undefined;
                return;
            }
            type = classification.value;
            this.articles.UpdateAnnotationData(article.id, {
                ...this.articles.annotation_data().get(article.id)!,
                document_type: type,
            });
            const processes: Record<string, AnnotationProcessState> = {};
            for (const process of annotation_configs[type].processes) {
                const pages_per_batch = process.scope === AnnotationScope.ARTICLE ? article.sections.length : process.pages_per_batch ?? 1;
                const batches = process.kind !== AnnotationProcessKind.ANALYSIS
                    ? Success([{ paragraphs: [], end: { section_id: last.id, offset: last.content.length } }])
                    : article.format === 'pdf' && article.is_image_heavy
                    ? Success(Array.from({ length: Math.ceil(article.sections.length / pages_per_batch) }, (_, batch_index): AnnotationContent => {
                        const start = batch_index * pages_per_batch;
                        const sections = article.sections.slice(start, start + pages_per_batch);
                        const last_page = sections.at(-1)!;
                        return { paragraphs: sections.flatMap((section, index) => {
                            const paragraphs = GetParagraphs(section).map(paragraph => ({ page_id: section.id,
                                location: { section_id: start + index + 1, paragraph_id: paragraph.paragraph_id },
                                text: section.content.slice(paragraph.start, paragraph.end),
                            }));
                            return paragraphs.length ? paragraphs : [{ page_id: section.id,
                                location: { section_id: start + index + 1, paragraph_id: 1 }, text: '' }];
                        }), end: { section_id: last_page.id, offset: last_page.content.length } };
                    }))
                    : BuildAnnotationBatches(article.sections, article.sections.length - 1, undefined,
                        { section_id: last.id, offset: last.content.length }, process.scope, pages_per_batch);
                if (!batches.ok) {
                    this.current_error.set(`${process.name}：${batches.error}`);
                    this.controller = undefined;
                    return;
                }
                processes[process.name] = { batches: batches.value, attempts: new Map(),
                    completed_batches: new Set<number>(), failures: new Map<number, string>(), updating: false };
            }
            this.current_processes.set(processes);
            this.current_document_type.set(type);
        }
        await this.Annotate(article, annotation_configs[type], controller.signal);
        if (this.controller === controller) { this.controller = undefined; }
    }

    /** 清空指定书籍的三元组、插件任务和分析进度，允许从头重新分析。 */
    ResetTriples(article: Article): Result<void> {
        const data = this.articles.annotation_data().get(article.id);
        const result = this.articles.UpdateAnnotationData(article.id, {
            graph: { triples: [] }, tasks: {}, next_task_id: data?.next_task_id ?? 1, document_type: data?.document_type,
            recommendations: data?.recommendations,
        });
        if (!result.ok) { return result; }
        if (article === this.article()) {
            this.Cancel();
            this.current_processes.set({});
            this.current_document_type.set(undefined);
            this.current_error.set('');
            this.has_started = false;
        }
        this.saved_articles.delete(article);
        return result;
    }

    Cancel(): void {
        this.controller?.abort();
        this.controller = undefined;
        this.currently_classifying.set(false);
        this.current_processes.update(states => {
            for (const state of Object.values(states)) { state.updating = false; }
            return { ...states };
        });
    }

    ngOnDestroy(): void { this.Cancel(); }
}
