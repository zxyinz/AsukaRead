import type { LLMToolDefine } from '../../generation/tool/llm-tool';
import type { AnnotationCoordinatorRuntime } from '../coordinator';

/** 原文选择工具仅展示当前材料可使用的定位字段。 */
export function CreateAssignTaskTool(page_images: boolean): LLMToolDefine<AnnotationCoordinatorRuntime> {
    const source_properties: Record<string, unknown> = { page_id: { type: 'string', minLength: 1 } };
    if (!page_images) {
        source_properties['paragraph_ids'] = { type: 'array', minItems: 1, uniqueItems: true,
            items: { type: 'integer', minimum: 1 } };
    }
    const source_description = page_images ? 'sources 只填写当前批次需要的截图 page_id。'
        : 'sources 选择当前批次的 page_id，可用 paragraph_ids 选择段落，省略时提供该页在本批的全部段落。';
    return {
        tool: {
            name: 'AssignTask', group: 'annotation', description: `分配一个任务并选择工作者需要的原文。${source_description}系统发送所选原文及相关图片，不自动附带整批内容。等待结果并通过 ReadFacts 核验后再分配下一项。`,
            input_schema: {
                type: 'object', properties: {
                    instruction: { type: 'string', minLength: 1 },
                    sources: { type: 'array', minItems: 1, items: {
                        type: 'object', properties: source_properties, required: ['page_id'], additionalProperties: false,
                    } },
                },
                required: ['instruction', 'sources'], additionalProperties: false,
            },
        },
        callback: (parameters, context) => context.coordinator.AssignTask(parameters.instruction, parameters.sources, context.config),
    };
}
