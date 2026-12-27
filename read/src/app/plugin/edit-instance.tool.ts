import { Failure, Success, type Result } from '../common/result';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder } from '../common/status';
import type { LLMToolDefine } from '../generation/tool/llm-tool';
import { ValidateSchema } from '../generation/tool/llm-tool-schema';
import type { PluginRuntime } from './write-data.tool';
import { PluginEditOperation, type PluginData, type PluginEdit, type PluginName } from './type';

/** 修改指定值，支持追加内容和精确替换文本片段。 */
function EditValue(value: unknown, edit: PluginEdit): Result<unknown> {
    if (edit.op === PluginEditOperation.SET) { return Success(edit.value); }
    if (edit.op === PluginEditOperation.APPEND) {
        if (Array.isArray(value)) { return Success([...value, edit.value]); }
        if (typeof value === 'string' && typeof edit.value === 'string') { return Success(value + edit.value); }
        return Failure('append 只能用于数组或字符串。');
    }
    if (edit.op === PluginEditOperation.REPLACE_TEXT && typeof value === 'string') {
        const old_text = edit.old_text!;
        const start = value.indexOf(old_text);
        const has_unique_match = start >= 0 && value.indexOf(old_text, start + 1) === -1;
        if (!has_unique_match) { return Failure('old_text 必须在目标字符串中唯一匹配。'); }
        return Success(value.slice(0, start) + edit.new_text! + value.slice(start + old_text.length));
    }
    return Failure('此操作不能用于目标值。');
}

/** 沿数据路径编辑，保留未修改内容，失败时不改变原实例。 */
function EditPath(data: unknown, path: readonly string[], edit: PluginEdit): Result<unknown> {
    if (!path.length) { return EditValue(data, edit); }
    if (!data || typeof data !== 'object') { return Failure('编辑路径未指向有效的数据字段。'); }
    const key = path[0];
    const source = data as Record<string, unknown>;
    const is_setting_field = path.length === 1 && edit.op === PluginEditOperation.SET;
    if (Array.isArray(data)) {
        const index = Number(key);
        const is_array_index = Number.isSafeInteger(index) && index >= 0 && String(index) === key;
        const is_in_bounds = index < data.length || index === data.length && is_setting_field;
        if (!is_array_index || !is_in_bounds) { return Failure('数组路径必须使用有效的从零开始的索引。'); }
    } else if (!Object.hasOwn(data, key) && !is_setting_field) { return Failure('编辑路径不存在。'); }

    const next = Array.isArray(data) ? [...data] : { ...data };
    if (path.length === 1 && edit.op === PluginEditOperation.REMOVE) {
        if (Array.isArray(next)) { next.splice(Number(key), 1); }
        else { delete (next as Record<string, unknown>)[key]; }
        return Success(next);
    }
    const result = EditPath(source[key], path.slice(1), edit);
    if (!result.ok) { return result; }
    Object.defineProperty(next, key, { value: result.value, enumerable: true, writable: true, configurable: true });
    return Success(next);
}

const edit_properties = {
    path: { type: 'string', description: 'JSON Pointer 路径，例如 /questions/0/content 或 /text；空字符串表示整个数据块。' },
};

export const edit_plugin_instance_tool: LLMToolDefine<PluginRuntime> = {
    tool: {
        name: 'EditPluginInstance', group: 'plugin', description: '按路径增量设置字段、追加数组项或文本、删除内容、替换文本片段；无需重发完整实例。整批成功后保存。',
        input_schema: {
            type: 'object', properties: {
                id: { type: 'integer', minimum: 1 },
                edits: { type: 'array', minItems: 1, items: { anyOf: [
                    {
                        type: 'object', properties: { ...edit_properties,
                            op: { enum: [PluginEditOperation.SET, PluginEditOperation.APPEND] }, value: {} },
                        required: ['op', 'path', 'value'], additionalProperties: false,
                    },
                    {
                        type: 'object', properties: { ...edit_properties, op: { enum: [PluginEditOperation.REMOVE] } },
                        required: ['op', 'path'], additionalProperties: false,
                    },
                    {
                        type: 'object', properties: { ...edit_properties, op: { enum: [PluginEditOperation.REPLACE_TEXT] },
                            old_text: { type: 'string', minLength: 1 }, new_text: { type: 'string' } },
                        required: ['op', 'path', 'old_text', 'new_text'], additionalProperties: false,
                    },
                ] } },
            },
            required: ['id', 'edits'], additionalProperties: false,
        },
    },
    callback: (parameters, runtime) => {
        if (runtime.task_id !== undefined && parameters.id !== runtime.task_id) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '只能修改当前任务的插件数据。');
        }
        const task = runtime.articles.annotation_data().get(runtime.article_id)?.tasks[parameters.id];
        const plugin = task && runtime.plugins.plugins().get(task.plugin_name);
        let data: unknown = task?.data;
        if (!plugin || data === undefined) { return ErrorStatusBuilder(StatusCode.NOT_FOUND, '插件数据不存在。'); }

        for (const edit of parameters.edits as PluginEdit[]) {
            if (edit.path && !edit.path.startsWith('/')) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '路径必须使用 JSON Pointer 格式。'); }
            const path = edit.path ? edit.path.slice(1).split('/').map(part => part.replaceAll('~1', '/').replaceAll('~0', '~')) : [];
            const result = EditPath(data, path, edit);
            if (!result.ok) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, result.error); }
            data = result.value;
        }
        const errors = ValidateSchema(plugin.data_schema, data, 'data');
        if (errors.length) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, errors.join('\n')); }
        const result = runtime.articles.UpdatePluginInstance(runtime.article_id, parameters.id, data as PluginData[PluginName]);
        if (!result.ok) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, result.error); }
        return SuccessStatusBuilder({ id: result.value, updated: parameters.edits.length });
    },
};
