import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder } from '../common/status';
import type { LLMToolDefine } from '../generation/tool/llm-tool';
import { PluginName } from './type';
import type { PluginRuntime } from './write-data.tool';

export const read_plugin_instance_tool: LLMToolDefine<PluginRuntime> = {
    tool: {
        name: 'ReadPluginInstance', group: 'plugin', description: '读取插件实例当前的数据，供增量编辑前核对。',
        input_schema: {
            type: 'object', properties: { id: { type: 'integer', minimum: 1 } },
            required: ['id'], additionalProperties: false,
        },
    },
    callback: (parameters, runtime) => {
        const tasks = runtime.articles.annotation_data().get(runtime.article_id)?.tasks;
        const task = tasks?.[parameters.id];
        if (runtime.task_id !== undefined && tasks?.[runtime.task_id]?.plugin_name === PluginName.QUESTIONNAIRE) {
            if (task?.plugin_name !== PluginName.QUESTIONNAIRE) {
                return ErrorStatusBuilder(StatusCode.NOT_FOUND, '问卷不存在。');
            }
            const { id, data, answers, evaluation } = task;
            return SuccessStatusBuilder({ id, data, answers, evaluation });
        }
        if (!task) { return ErrorStatusBuilder(StatusCode.NOT_FOUND, '任务不存在。'); }
        return SuccessStatusBuilder(task);
    },
};
