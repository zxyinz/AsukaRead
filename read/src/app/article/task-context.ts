import type { Article, ArticleSection } from './article';
import type { ArticleSession } from './article-session';
import { PdfDocumentSession } from './pdf/pdf-document';
import { BuildAnnotationMessage } from '../annotation/content';
import { ReadActiveFacts } from '../annotation/facts';
import { ReadAnnotationImages } from '../annotation/images';
import { GetParagraphs } from '../annotation/location';
import { entity_fields } from '../annotation/schema/common';
import type { AnnotationContent } from '../annotation/type/types';
import type { ReaderAgentRunner } from '../assistant/reader-agent-runner';
import common from '../assistant/prompt/common.md?raw';
import { Failure, Success, type Result } from '../common/result';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder, type Status } from '../common/status';
import { Agent } from '../generation/agent/agent';
import { AgentType } from '../generation/agent/agent-type';
import type { LLMConfig, LLMRoleConfig } from '../generation/interface/provider';
import type { LLMSkill } from '../generation/skill/llm-skill';
import type { LLMToolResponse } from '../generation/tool/llm-tool';
import { LLMToolbox } from '../generation/tool/llm-toolbox';
import { write_plugin_data_tool } from '../plugin/write-data.tool';
import { read_plugin_instance_tool } from '../plugin/read-instance.tool';
import { edit_plugin_instance_tool } from '../plugin/edit-instance.tool';
import { read_question_image_tool } from '../plugin/read-question-image.tool';
import type { PluginRegistry } from '../plugin/registry';
import { PluginName } from '../plugin/type';
import { QuestionSkills } from '../question/skill/question-skills';
import { ArticleTaskSkills } from './skill/task-skills';
import { read_task_facts_tool, read_task_page_tool, assign_article_task_tool } from './task-tools';
import type { AgentDebugScope } from '../viewer/assistant/debugger/type';

export interface ArticleTaskRun {
    article: Article;
    task_id: number;
    signal: AbortSignal;
    pages?: readonly ArticleSection[];
    scope?: AgentDebugScope;
}

/** 依据已保存的任务，按出题流程由协调者派发、工作者生成，再读取实际插件核对。 */
export class ArticleTaskContext {
    private readonly coordinator = new Agent('插件任务 · 协调者', { type: AgentType.COORDINATOR });
    private readonly worker = this.coordinator.Fork('插件任务 · 工作者', { type: AgentType.WORKER });
    private readonly pages: readonly ArticleSection[];
    protected readonly pdf_document?: PdfDocumentSession;
    private readonly input: string;
    private readonly is_questionnaire: boolean;
    private is_assigning_task = false;

    constructor(private readonly run: ArticleTaskRun, protected readonly articles: ArticleSession,
        protected readonly plugins: PluginRegistry, protected readonly runner: ReaderAgentRunner) {
        this.pages = run.pages ?? run.article.sections;
        this.pdf_document = run.article.format === 'pdf' && run.article.is_image_heavy
            ? new PdfDocumentSession(run.article.pdf!) : undefined;
        const task = articles.annotation_data().get(run.article.id)!.tasks[run.task_id];
        this.is_questionnaire = task.plugin_name === PluginName.QUESTIONNAIRE;
        this.input = JSON.stringify({ document: { name: run.article.name, format: run.article.format },
            ...(this.is_questionnaire ? { id: task.id, requirement: task.requirement } : { task }),
            pages: this.pages.map(page => ({ page_id: page.id, title: page.title })) });
    }

    private Skills(role: AgentType): LLMSkill[] {
        if (this.is_questionnaire) {
            return [...QuestionSkills(role), this.plugins.plugins().get(PluginName.QUESTIONNAIRE)!.skill];
        }
        return [...ArticleTaskSkills(role), ...this.plugins.skills()];
    }

    ReadFacts(subject: string | null) {
        const graph = this.articles.annotation_data().get(this.run.article.id)!.graph;
        const page_ids = new Set(this.pages.map(page => page.id));
        const last = this.pages.at(-1)!;
        const facts = ReadActiveFacts(graph, this.run.article.sections, { section_id: last.id, offset: last.content.length });
        return { facts: facts.filter(fact => (!this.is_questionnaire || fact.predicate !== entity_fields.plugin)
            && (subject === null || fact.subject === subject || fact.object === subject)
            && fact.metadata.ref.some(reference => page_ids.has(reference.page_id))) };
    }

    async ReadPage(page_id: string, signal: AbortSignal): Promise<LLMToolResponse> {
        const section = this.pages.find(page => page.id === page_id);
        if (!section) { return ErrorStatusBuilder(StatusCode.NOT_FOUND, '页面不在当前原文范围内。'); }
        const section_index = this.run.article.sections.indexOf(section);
        const paragraphs = GetParagraphs(section).map(paragraph => ({ page_id,
            location: { section_id: section_index + 1, paragraph_id: paragraph.paragraph_id },
            text: section.content.slice(paragraph.start, paragraph.end) }));
        const content: AnnotationContent = {
            paragraphs: paragraphs.length ? paragraphs : [{ page_id,
                location: { section_id: section_index + 1, paragraph_id: 1 }, text: '' }],
            end: { section_id: section.id, offset: section.content.length },
        };
        const attachments = await ReadAnnotationImages(this.run.article, content, signal, this.pdf_document);
        if (!attachments.ok) { return ErrorStatusBuilder(StatusCode.INTERNAL, attachments.error); }
        const message = BuildAnnotationMessage(this.run.article, content, this.pdf_document !== undefined);
        return { ...SuccessStatusBuilder({ page_id, title: section.title,
            images: section.images.map(image => ({
                reference: `article:${encodeURIComponent(section.id)}/${encodeURIComponent(image.id)}`,
                alt: image.alt, ...(image.caption ? { caption: image.caption } : {}),
            })),
            ...(this.pdf_document ? {} : { markdown: message.input }) }),
            content: [{ type: 'input_text', text: message.instructions }, ...attachments.value] };
    }

    async AssignTask(instruction: string, config: LLMConfig): Promise<Status<{ summary: string }>> {
        if (this.is_assigning_task) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '请等待当前工作者完成。'); }
        this.is_assigning_task = true;
        const result = await this.runner.Execute({ agent: this.worker, config, signal: this.run.signal,
            scope: this.run.scope,
            document: { id: this.run.article.id, name: this.run.article.name }, label: this.worker.name,
            input: `${this.input}\n\n协调者分配的任务：\n${instruction}`, instructions: common,
            toolbox: new LLMToolbox([read_task_facts_tool, read_task_page_tool, read_plugin_instance_tool, read_question_image_tool,
                write_plugin_data_tool, edit_plugin_instance_tool],
                { task: this, plugins: this.plugins, articles: this.articles, article_id: this.run.article.id, task_id: this.run.task_id },
                this.Skills(AgentType.WORKER)),
        });
        this.is_assigning_task = false;
        return result.ok ? SuccessStatusBuilder({ summary: result.value }) : ErrorStatusBuilder(StatusCode.INTERNAL, result.error);
    }

    async Create(config: LLMRoleConfig): Promise<Result<number>> {
        try {
            const result = await this.runner.Execute({ agent: this.coordinator, config: config.coordinator, signal: this.run.signal,
                scope: this.run.scope,
                document: { id: this.run.article.id, name: this.run.article.name }, label: this.coordinator.name,
                input: this.input, instructions: common,
                toolbox: new LLMToolbox([read_task_facts_tool, read_task_page_tool, read_plugin_instance_tool, read_question_image_tool, assign_article_task_tool],
                    { task: this, config, plugins: this.plugins, articles: this.articles, article_id: this.run.article.id, task_id: this.run.task_id },
                    this.Skills(AgentType.COORDINATOR)),
            });
            if (!result.ok) { return result; }
            const data = this.articles.annotation_data().get(this.run.article.id)!.tasks[this.run.task_id]?.data;
            return data === undefined ? Failure('本次未生成插件数据，可稍后继续。') : Success(this.run.task_id);
        } finally { this.pdf_document?.Destroy(); }
    }
}
