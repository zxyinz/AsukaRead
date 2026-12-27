import { SuccessStatusBuilder } from '../common/status';
import type { LLMRoleConfig } from '../generation/interface/provider';
import type { LLMToolDefine } from '../generation/tool/llm-tool';
import type { PluginRuntime } from '../plugin/write-data.tool';
import type { ArticleTaskContext } from './task-context';

export interface ArticleTaskRuntime extends PluginRuntime {
    task: ArticleTaskContext;
}

export const read_task_facts_tool: LLMToolDefine<ArticleTaskRuntime> = {
    tool: {
        name: 'ReadFacts', group: 'article-task', description: '读取原文范围内的有效三元组，subject 为 null 时读取全部。',
        input_schema: { type: 'object', properties: { subject: { type: ['string', 'null'] } }, required: ['subject'], additionalProperties: false },
    },
    callback: (parameters, runtime) => SuccessStatusBuilder(runtime.task.ReadFacts(parameters.subject)),
};

export const read_task_page_tool: LLMToolDefine<ArticleTaskRuntime> = {
    tool: {
        name: 'ReadPage', group: 'article-task', description: '按需读取原文页或章节，图片密集型 PDF 返回截图。',
        input_schema: { type: 'object', properties: { page_id: { type: 'string' } }, required: ['page_id'], additionalProperties: false },
    },
    callback: (parameters, runtime, context) => runtime.task.ReadPage(parameters.page_id, context.signal),
};

export const assign_article_task_tool: LLMToolDefine<ArticleTaskRuntime & { config: LLMRoleConfig }> = {
    tool: {
        name: 'AssignTask', group: 'article-task', description: '向工作者分配一项生成或修订任务，等待返回并读取实际插件后再继续。',
        input_schema: { type: 'object', properties: { instruction: { type: 'string', minLength: 1 } }, required: ['instruction'], additionalProperties: false },
    },
    callback: (parameters, runtime) => runtime.task.AssignTask(parameters.instruction, runtime.config.worker),
};
