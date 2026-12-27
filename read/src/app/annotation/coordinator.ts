import type { ReaderAgentRunner } from '../assistant/reader-agent-runner';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder, type Status } from '../common/status';
import type { Agent } from '../generation/agent/agent';
import type { LLMConfig } from '../generation/interface/provider';
import type { LLMSkill } from '../generation/skill/llm-skill';
import { LLMToolbox } from '../generation/tool/llm-toolbox';
import type { ArticleSession } from '../article/article-session';
import { AnnotationToolContext, type AnnotationRuntime } from './annotation-tool-context';
import type { Article } from '../article/article';
import type { PdfDocumentSession } from '../article/pdf/pdf-document';
import type { AgentDebugScope } from '../viewer/assistant/debugger/type';
import type { AnnotationSchema } from './schema/schema';
import type { AnnotationContent } from './type/types';
import { BuildAnnotationMessage, SelectAnnotationContent, type AnnotationTaskSource } from './content';
import { ReadAnnotationImages } from './images';
import { read_facts_tool } from './tool/read-facts.tool';
import { CreateWriteFactsTool } from './tool/write-facts.tool';

interface AnnotationWorkerTask {
    agent: Agent;
    runner: ReaderAgentRunner;
    document: { id: string; name: string };
    article: Article;
    content: AnnotationContent;
    schema: AnnotationSchema;
    pdf_document?: PdfDocumentSession;
    scope: AgentDebugScope;
    instructions: string;
    skills: readonly LLMSkill[];
    signal: AbortSignal;
}

export interface AnnotationCoordinatorRuntime extends AnnotationRuntime {
    coordinator: AnnotationCoordinatorContext;
    config: LLMConfig;
}

/** 将协调者分配的任务交给工作者，所有三元组立即写入同一图谱。 */
export class AnnotationCoordinatorContext {
    private is_assigning_task = false;

    private async RunTask(instruction: string, sources: readonly AnnotationTaskSource[], config: LLMConfig): Promise<Status<{ summary: string }>> {
        const task = this.task;
        const content = SelectAnnotationContent(task.content, sources, task.pdf_document !== undefined);
        if (!content.ok) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, content.error); }
        const attachments = await ReadAnnotationImages(task.article, content.value, task.signal, task.pdf_document);
        if (!attachments.ok) { return ErrorStatusBuilder(StatusCode.INTERNAL, attachments.error); }
        const message = BuildAnnotationMessage(task.article, content.value, task.pdf_document !== undefined);
        const facts = new AnnotationToolContext(task.article, content.value, this.articles, task.schema);
        await task.agent.WaitForIdle();
        const input = `协调者分配的任务：\n${instruction}\n\n本任务所选原文：\n${message.input}`;
        const result = await task.runner.Execute({
            agent: task.agent, config, signal: task.signal,
            document: task.document, label: task.agent.name,
            input, scope: task.scope,
            attachments: attachments.value,
            instructions: `${task.instructions}\n\n${message.instructions}`,
            toolbox: new LLMToolbox([read_facts_tool, CreateWriteFactsTool(task.pdf_document !== undefined)],
                { facts }, task.skills),
        });
        if (!result.ok) { return ErrorStatusBuilder(StatusCode.INTERNAL, result.error); }
        return SuccessStatusBuilder({ summary: result.value });
    }

    constructor(readonly articles: ArticleSession, private readonly task: AnnotationWorkerTask) {}

    /** 执行一个任务，拒绝在工作者完成前继续派发。 */
    async AssignTask(instruction: string, sources: readonly AnnotationTaskSource[], config: LLMConfig): Promise<Status<{ summary: string }>> {
        if (this.is_assigning_task) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT,
                'Only assign one task at a time. Wait for its result, verify it with ReadFacts, then assign the next task.');
        }
        this.is_assigning_task = true;
        const result = await this.RunTask(instruction, sources, config);
        this.is_assigning_task = false;
        return result;
    }
}
