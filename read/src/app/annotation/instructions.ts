import { LLMPromptCombiner } from '../generation/agent/prompt/llm-prompt-combiner';
import common from '../assistant/prompt/common.md?raw';
import text from '../assistant/prompt/text.md?raw';
import type { AnnotationConfig, AnnotationProcess } from './annotation-config';
import { common_entity_types, common_predicates, CommonEntityType } from './schema/common';
import type { EntityType } from './schema/schema';

/** 组合阶段任务、支持的实体类型和谓词使用指引。 */
export function BuildReaderInstructions(config: AnnotationConfig, process: AnnotationProcess): string {
    const assignment = `本阶段：${process.name}。文档类型：${config.type}。本阶段实体类型：${process.entity_types.join('、')}。`;
    const supported_types = [...new Set([...config.schema.common_types, ...Object.keys(config.schema.entity_types)])]
        .filter(type => type !== CommonEntityType.ARTICLE);
    const shared = Object.entries({ ...common_predicates, ...config.schema.common_predicates })
        .map(([value, description]) => `- ${value}: ${description}`).join('\n');
    const predicates = supported_types.map(type => {
        const shared_type = common_entity_types[type as CommonEntityType];
        const specific = config.schema.entity_types[type as EntityType];
        const entries = [...Object.entries(shared_type?.predicates ?? {}), ...Object.entries(specific?.predicates ?? {})];
        const values = entries
            .map(([value, description]) => `- ${value}: ${description}`).join('\n');
        return `${type}：\n${values}`;
    }).join('\n\n');
    const vocabulary = `支持的实体类型：${supported_types.join('、')}。\n\n`
        + `通用谓词，适用于所有实体，只在此列出一次：\n${shared}\n\n`
        + `各类型的专用谓词参考列表，也可以按原文需要补充其他明确名称：\n${predicates}`;
    return LLMPromptCombiner.Compose([common, text, assignment, vocabulary]);
}
