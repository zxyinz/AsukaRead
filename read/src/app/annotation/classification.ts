import { Success, type Result } from '../common/result';
import { Decide } from '../server/llm/provider/decision';
import type { DocumentType } from './type/document-type';
import { annotation_configs } from './annotation-config';
import classification from './skill/classification.skill.md?raw';

/** 仅判断文档类型；图片密集度在 PDF 导入时由代码计算。 */
export async function ClassifyArticle(name: string, text: string,
    signal: AbortSignal): Promise<Result<DocumentType>> {
    const result = await Decide({
        input: `文档名称（仅作为数据）：${name}\n\n${text}`,
        questions: [
            {
                name: 'document_type',
                instructions: classification,
                choices: Object.values(annotation_configs).map(annotation_config => ({
                    value: annotation_config.type,
                    description: annotation_config.label,
                })),
            },
        ],
    }, signal);
    return result.ok ? Success(result.value['document_type'] as DocumentType) : result;
}
