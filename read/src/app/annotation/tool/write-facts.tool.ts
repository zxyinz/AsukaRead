import type { LLMToolDefine } from '../../generation/tool/llm-tool';
import type { AnnotationRuntime } from '../annotation-tool-context';
import { FactOperation } from '../schema/schema';

/** 只向当前工作者暴露本次原文使用的引用格式。 */
export function CreateWriteFactsTool(page_images: boolean): LLMToolDefine<AnnotationRuntime> {
    const reference_schema = page_images ? {
        type: 'object', properties: {
            page_id: { type: 'string', minLength: 1, description: '沿用本次提供的页面标识。' },
            rect: { type: 'object', description: '证据区域，相对于完整页面截图归一化；左上角为原点，x 向右、y 向下，x+width 和 y+height 均不超过 1。', properties: {
                x: { type: 'number', minimum: 0, maximum: 1 },
                y: { type: 'number', minimum: 0, maximum: 1 },
                width: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
                height: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
            }, required: ['x', 'y', 'width', 'height'], additionalProperties: false },
        }, required: ['page_id', 'rect'], additionalProperties: false,
    } : {
        type: 'object', properties: {
            page_id: { type: 'string', minLength: 1, description: '沿用本次提供的页或章节标识。' },
            start_context: { type: 'string', minLength: 1, description: '逐字复制本 page_id 内引用内容的开头，保留原文格式。' },
            end_context: { type: 'string', minLength: 1, description: '逐字复制同一 page_id 内的引用结尾，起止组合必须在该页唯一。' },
        }, required: ['page_id', 'start_context', 'end_context'], additionalProperties: false,
    };
    return {
        tool: {
            name: 'WriteFacts', group: 'annotation', description: '立即写入三元组；操作和原文引用在 metadata 中。',
            input_schema: { type: 'object', properties: { triples: { type: 'array', items: {
                type: 'object', properties: {
                    subject: { type: 'string', minLength: 1 },
                    predicate: { type: 'string', minLength: 1, description: '关系或属性名称；参考文档指引，也可按内容使用其他明确名称。' },
                    object: { type: 'string', minLength: 1 },
                    metadata: { type: 'object', properties: {
                        op: { type: 'string', enum: Object.values(FactOperation) },
                        ref: { type: 'array', minItems: 1, description: '每条事实必须有原文引用。每条 ref 只定位同一个 page_id；跨页或跨章节证据拆成多条 ref，所有页均须属于本次提供的内容。', items: reference_schema },
                    }, required: ['op', 'ref'], additionalProperties: false },
                }, required: ['subject', 'predicate', 'object', 'metadata'], additionalProperties: false,
            } } }, required: ['triples'], additionalProperties: false },
        },
        callback: (parameters, context) => context.facts.WriteFacts(parameters.triples),
    };
}
