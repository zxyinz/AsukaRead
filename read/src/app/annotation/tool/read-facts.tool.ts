import { SuccessStatusBuilder } from '../../common/status';
import type { LLMToolDefine } from '../../generation/tool/llm-tool';
import type { AnnotationRuntime } from '../annotation-tool-context';

export const read_facts_tool: LLMToolDefine<AnnotationRuntime> = {
    tool: {
        name: 'ReadFacts', group: 'annotation', description: '读取本书有效批注三元组；subject 为 null 时读取全部正文实体及其事实。',
        input_schema: { type: 'object', properties: {
            subject: { type: ['string', 'null'], description: '实体引用名称。' },
        }, required: ['subject'], additionalProperties: false },
    },
    callback: (parameters, context) => SuccessStatusBuilder(context.facts.ReadFacts(parameters.subject)),
};
