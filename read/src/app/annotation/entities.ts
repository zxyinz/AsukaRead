import type { ArticleSection } from '../article/article';
import { LastReferencePosition, ReadActiveFacts } from './facts';
import { CommonEntityType, entity_fields } from './schema/common';
import { GeneralEntityType } from './schema/general';
import { NovelEntityType } from './schema/novel';
import { PaperEntityType } from './schema/paper';
import { TextbookEntityType } from './schema/textbook';
import type { AnnotationGraph, AnnotationSchema, EntityType, Triple } from './schema/schema';
import type { TextPosition } from './type/types';

function RootName(name: string, names: ReadonlyMap<string, string>): string {
    const parent = names.get(name);
    return parent && parent !== name ? RootName(parent, names) : name;
}

function Values(facts: readonly Triple[], predicate: string): string[] {
    return [...new Set(facts.filter(fact => fact.predicate === predicate).map(fact => fact.object))];
}

const known_entity_types = new Set<string>([...Object.values(CommonEntityType), ...Object.values(GeneralEntityType),
    ...Object.values(NovelEntityType), ...Object.values(PaperEntityType), ...Object.values(TextbookEntityType)]);

function EntityTypeFor(facts: readonly Triple[]): EntityType {
    const type = Values(facts, entity_fields.type)[0];
    return known_entity_types.has(type) ? type as EntityType : CommonEntityType.ENTITY;
}

/** 导航来自实际有效事实，缺少类型的主语仍作为普通实体展示。 */
export function ReadEntityTypes(graph: AnnotationGraph, sections: readonly ArticleSection[]): EntityType[] {
    const facts = ReadActiveFacts(graph, sections);
    const entities = EntityFacts(facts, EntityNames(facts));
    return [...new Set([...entities.values()].map(EntityTypeFor))].filter(type => type !== CommonEntityType.ARTICLE);
}

function EntityNames(facts: readonly Triple[]): Map<string, string> {
    const names = new Map<string, string>();
    for (const fact of facts) {
        const { subject, predicate, object } = fact;
        if (predicate === entity_fields.same_entity) {
            const source = RootName(subject, names);
            const target = RootName(object, names);
            if (source !== target) { names.set(source, target); }
        }
    }
    for (const fact of facts) {
        const { subject, predicate, object } = fact;
        if (predicate === entity_fields.name || predicate === entity_fields.alternate_name) {
            if (!names.has(object)) { names.set(object, RootName(subject, names)); }
        }
    }
    return names;
}

function EntityFacts(facts: readonly Triple[], names: ReadonlyMap<string, string>): Map<string, Triple[]> {
    const entities = new Map<string, Triple[]>();
    for (const fact of facts) {
        const name = RootName(fact.subject, names);
        const values = entities.get(name) ?? [];
        values.push(fact);
        entities.set(name, values);
    }
    for (const [name, values] of entities) {
        entities.set(name, [...values.filter(fact => fact.subject === name),
            ...values.filter(fact => fact.subject !== name)]);
    }
    return entities;
}

function DisplayName(name: string, names: ReadonlyMap<string, string>, entities: ReadonlyMap<string, Triple[]>): string {
    return Values(entities.get(RootName(name, names)) ?? [], entity_fields.name)[0] ?? name;
}

function SectionText(section: ArticleSection, offset: number): string {
    const references = new Map(section.references.map(reference => [reference.id, reference.text]));
    return section.content.slice(0, offset).replace(/\{\{(reference|image):([^{}\s]+)\}\}/gu,
        (_token, type: string, id: string) => type === 'reference' ? references.get(id) ?? '' : '');
}

/** 按阅读位置将有效三元组构造成实体属性对象，不预设各类实体的字段。 */
export function ReadEntities(graph: AnnotationGraph, sections: readonly ArticleSection[], schema: AnnotationSchema,
    type: EntityType, position: TextPosition, chapter_id = position.section_id, include_future = false) {
    const current = sections.findIndex(section => section.id === position.section_id);
    const selected = sections.findIndex(section => section.id === chapter_id);
    if (selected < 0 || selected > current) { return []; }
    const endpoint = selected < current ? { section_id: chapter_id, offset: sections[selected].content.length } : position;
    const facts = ReadActiveFacts(graph, sections, include_future ? undefined : endpoint);
    const names = EntityNames(facts);
    const entities = EntityFacts(facts, names);
    const section_text = SectionText(sections[selected], endpoint.offset);
    const output = [];
    for (const [subject, values] of entities) {
        const entity_type = EntityTypeFor(values);
        if (entity_type === CommonEntityType.ARTICLE || entity_type !== type) { continue; }
        const name = Values(values, entity_fields.name)[0] ?? subject;
        const aliases = [subject, ...Values(values, entity_fields.name), ...Values(values, entity_fields.alternate_name)];
        const has_local_reference = values.some(fact => fact.metadata.ref.some(reference => reference.page_id === chapter_id));
        const is_mentioned = aliases.some(alias => section_text.includes(alias));
        if (schema.entity_types[type]?.is_chapter_local && !has_local_reference && !is_mentioned) { continue; }
        const properties: Record<string, string[]> = Object.create(null);
        properties[entity_fields.description] = [];
        for (const fact of values) {
            const is_identity = fact.predicate === entity_fields.type || fact.predicate === entity_fields.name;
            if (is_identity || fact.predicate === entity_fields.plugin) { continue; }
            const value = DisplayName(fact.object, names, entities);
            const items = properties[fact.predicate] ?? [];
            if (!items.includes(value)) { items.push(value); }
            properties[fact.predicate] = items;
        }
        const location = LastReferencePosition(values.flatMap(fact => fact.metadata.ref), sections).end_location;
        output.push({ subject, name, type: entity_type, properties, location });
    }
    return output;
}
