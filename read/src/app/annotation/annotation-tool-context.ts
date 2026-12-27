import type { Article } from '../article/article';
import type { ArticleSession } from '../article/article-session';
import { Failure, Success, type Result } from '../common/result';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder, type Status } from '../common/status';
import { ApplyTriple, FactPosition, LocateReference, ReadActiveFacts, TripleKey } from './facts';
import { FactOperation, type AnnotationSchema, type EntityType, type Triple } from './schema/schema';
import { CommonEntityType, entity_fields } from './schema/common';
import type { AnnotationContent, AnnotationLocation } from './type/types';

export interface AnnotationRuntime {
    facts: AnnotationToolContext;
}

/** 检查实体的基本标识和当前文档支持的类型。 */
function ValidateFacts(facts: ReadonlyMap<string, Triple>, schema: AnnotationSchema): Result<void> {
    const subjects = new Map<string, Triple[]>();
    for (const fact of facts.values()) {
        const subject = fact.subject;
        const values = subjects.get(subject) ?? [];
        values.push(fact);
        subjects.set(subject, values);
    }
    for (const [subject, values] of subjects) {
        const predicates = values.map(value => value.predicate);
        const required_fields = [entity_fields.type, entity_fields.name, entity_fields.description];
        for (const predicate of required_fields) {
            if (predicates.filter(value => value === predicate).length > 1) {
                return Failure(`${subject} has more than one active ${predicate}. Remove the original value and Add the new value in the same write.`);
            }
        }
        const has_required_fields = required_fields.every(predicate => predicates.includes(predicate));
        if (!has_required_fields) { return Failure(`${subject} requires 类型、名称、描述 in the same write.`); }
        const type = values.find(value => value.predicate === entity_fields.type)!.object as EntityType;
        if ((subject === 'article') !== (type === CommonEntityType.ARTICLE)) {
            return Failure('当前文章实体必须使用 article 主语和文章类型。');
        }
        const is_supported = type === CommonEntityType.ARTICLE || schema.common_types.includes(type as CommonEntityType) || Object.hasOwn(schema.entity_types, type);
        if (!is_supported) { return Failure(`Unknown entity type: ${type}.`); }
    }
    return Success(undefined);
}

/** 读取本书图谱，并实时保存每次通过校验的事实变更。 */
export class AnnotationToolContext {
    constructor(private readonly article: Article, private readonly content: AnnotationContent,
        private readonly articles: ArticleSession, private readonly schema: AnnotationSchema) {}

    ReadFacts(subject: string | null): { facts: Triple[] } {
        const graph = this.articles.annotation_data().get(this.article.id)!.graph;
        const facts = ReadActiveFacts(graph, this.article.sections, this.content.end).filter(fact => fact.subject !== 'article'
            && fact.predicate !== entity_fields.plugin);
        if (subject === null) { return { facts }; }
        return { facts: facts.filter(fact => fact.subject === subject || fact.object === subject) };
    }

    WriteFacts(triples: Triple[]): Status<{ accepted: number; locations: AnnotationLocation[] }> {
        const data = this.articles.annotation_data().get(this.article.id)!;
        const active = new Map<string, Triple>();
        for (const triple of ReadActiveFacts(data.graph, this.article.sections, this.content.end)) {
            active.set(TripleKey(triple), triple);
        }
        for (const change of triples) {
            const key = TripleKey(change);
            const operation = change.metadata.op;
            if (operation === FactOperation.REMOVE && !active.has(key)) {
                return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, 'Remove requires an active triple with the same subject, predicate and object.');
            }
            if (change.subject === 'article' || change.predicate === entity_fields.plugin) {
                return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '批注只支持正文实体及其事实。');
            }
            if (!change.metadata.ref.length || change.metadata.position) {
                return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '批注必须引用原文，且不能设置展示位置。');
            }
            for (const reference of change.metadata.ref) {
                const source = LocateReference(reference, this.article.sections);
                if (!source) {
                    return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, this.article.format === 'pdf' && this.article.is_image_heavy
                        ? '引用需使用本次提供的 page_id 和有效的归一化 rect，矩形必须位于页面内。'
                        : '引用需使用本次提供的 page_id，以及本页逐字匹配且组合唯一的 start_context 和 end_context。');
                }
                for (let paragraph_id = source.start_location.paragraph_id; paragraph_id <= source.end_location.paragraph_id; paragraph_id++) {
                    const supplied = this.content.paragraphs.some(paragraph => paragraph.location.section_id === source.section_index + 1
                        && paragraph.location.paragraph_id === paragraph_id);
                    if (!supplied) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, 'Every source reference must belong to the current content.'); }
                }
            }
            ApplyTriple(active, change);
        }
        const validation = ValidateFacts(active, this.schema);
        if (!validation.ok) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, validation.error); }
        if (triples.length) {
            const saved = this.articles.UpdateAnnotationData(this.article.id, { ...data, graph: { triples: [...data.graph.triples, ...triples] } });
            if (!saved.ok) { return ErrorStatusBuilder(StatusCode.NOT_FOUND, saved.error); }
        }
        return SuccessStatusBuilder({ accepted: triples.length, locations: triples.map(change => FactPosition(change, this.article.sections).end_location) });
    }
}
