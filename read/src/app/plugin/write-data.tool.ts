import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder } from '../common/status';
import type { LLMToolDefine } from '../generation/tool/llm-tool';
import { ValidateSchema } from '../generation/tool/llm-tool-schema';
import type { ArticleSession } from '../article/article-session';
import type { PluginRegistry } from './registry';

export interface PluginRuntime {
    plugins: PluginRegistry;
    articles: ArticleSession;
    article_id: string;
    task_id?: number;
}

export const write_plugin_data_tool: LLMToolDefine<PluginRuntime> = {
    tool: {
        name: 'WritePluginData', group: 'plugin',
        description: '为当前文章的已有任务写入插件数据；插件类型由任务决定。',
        input_schema: {
            type: 'object', properties: {
                id: { type: 'integer', minimum: 1 },
                data: { type: 'object', description: '对应插件 skill 中定义的完整数据块。' },
            }, required: ['id', 'data'], additionalProperties: false,
        },
    },
    callback: (parameters, runtime) => {
        if (runtime.task_id !== undefined && parameters.id !== runtime.task_id) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '只能生成当前任务的插件数据。');
        }
        const task = runtime.articles.annotation_data().get(runtime.article_id)?.tasks[parameters.id];
        const plugin = task && runtime.plugins.plugins().get(task.plugin_name);
        if (!plugin) { return ErrorStatusBuilder(StatusCode.NOT_FOUND, '任务或插件不存在。'); }
        const errors = ValidateSchema(plugin.data_schema, parameters.data, 'data');
        if (errors.length) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, errors.join('\n')); }
        const result = runtime.articles.UpdatePluginInstance(runtime.article_id, parameters.id, parameters.data);
        if (!result.ok) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, result.error); }
        return SuccessStatusBuilder({ id: result.value });
    },
};
