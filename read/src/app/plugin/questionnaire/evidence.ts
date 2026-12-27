import type { ArticleSection } from '../../article/article';
import { LocateReference } from '../../annotation/facts';
import { FactOperation, type AnnotationGraph, type Triple } from '../../annotation/schema/schema';
import { QuestionnaireEvidenceType, type QuestionnaireData, type QuestionnairePredicateEvidence } from './type';

/** 按主体、谓词和可选具体值读取有原文依据的事实版本。 */
export function ReadPredicateEvidence(evidence: QuestionnairePredicateEvidence, graph: AnnotationGraph): Triple[] {
    return graph.triples.filter(triple => triple.metadata.op === FactOperation.ADD && triple.metadata.ref.length > 0
        && triple.subject === evidence.subject && triple.predicate === evidence.predicate
        && (evidence.object === undefined || triple.object === evidence.object));
}

/** 检查题目的谓词证据是否存在，原文引用是否可以定位。 */
export function ValidateQuestionnaireEvidence(data: QuestionnaireData, graph: AnnotationGraph,
    sections: readonly ArticleSection[]): string[] {
    const errors: string[] = [];
    // 前文事实后续可能被撤销，证据仍可引用其有原文依据的历史版本。
    for (const question of data.questions) {
        for (const evidence of question.evidence) {
            if (evidence.type === QuestionnaireEvidenceType.PREDICATE) {
                if (!ReadPredicateEvidence(evidence, graph).length) {
                    errors.push(`${question.id} 的谓词证据不存在：${evidence.subject} → ${evidence.predicate}`);
                }
            } else {
                for (const reference of evidence.ref) {
                    if (!LocateReference(reference, sections)) {
                        errors.push(`${question.id} 的原文证据无法定位：${reference.page_id}`);
                    }
                }
            }
        }
    }
    return errors;
}
