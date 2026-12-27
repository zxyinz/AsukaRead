import { NovelEntityType, novel_schema } from './schema/novel';
import { PaperEntityType, paper_schema } from './schema/paper';
import { GeneralEntityType, general_schema } from './schema/general';
import { TextbookEntityType, textbook_schema } from './schema/textbook';
import type { AnnotationSchema, EntityType } from './schema/schema';
import { CommonEntityType } from './schema/common';
import { DocumentType } from './type/document-type';

export enum AnnotationScope {
    PAGE_OR_CHAPTER = 'page_or_chapter',
    ARTICLE = 'article',
}

export enum AnnotationProcessKind {
    ANALYSIS = 'analysis',
    PAPER_READING_TASKS = 'paper_reading_tasks',
    TASKS = 'tasks',
}

export interface AnnotationProcess {
    kind: AnnotationProcessKind;
    name: string;
    entity_types: readonly EntityType[];
    scope: AnnotationScope;
    pages_per_batch?: number;
    /** 等待这些阶段的全部批次执行结束，失败不阻止继续。 */
    dependencies: readonly string[];
}

export interface AnnotationConfig {
    type: DocumentType;
    label: string;
    schema: AnnotationSchema;
    processes: AnnotationProcess[];
}

export const annotation_configs: Record<DocumentType, AnnotationConfig> = {
    [DocumentType.NOVEL]: {
        type: DocumentType.NOVEL,
        label: '小说',
        schema: novel_schema,
        processes: [{
            kind: AnnotationProcessKind.ANALYSIS, name: '小说分析',
            entity_types: [CommonEntityType.PERSON, CommonEntityType.EVENT, NovelEntityType.SCENE,
                NovelEntityType.RULE],
            scope: AnnotationScope.PAGE_OR_CHAPTER,
            dependencies: [],
        }, { kind: AnnotationProcessKind.TASKS, name: '插件任务履行', entity_types: [], scope: AnnotationScope.ARTICLE, dependencies: ['小说分析'] }],
    },
    [DocumentType.PAPER]: {
        type: DocumentType.PAPER,
        label: '研究论文',
        schema: paper_schema,
        processes: [{
            kind: AnnotationProcessKind.ANALYSIS, name: '论文分析',
            entity_types: [PaperEntityType.RESEARCH_WORK, PaperEntityType.RESEARCH_PROBLEM, CommonEntityType.CONCEPT,
                CommonEntityType.METHOD, PaperEntityType.EVALUATION, PaperEntityType.RESEARCH_CONCLUSION],
            scope: AnnotationScope.ARTICLE,
            dependencies: [],
        }, { kind: AnnotationProcessKind.PAPER_READING_TASKS, name: '论文阅读任务', entity_types: [], scope: AnnotationScope.ARTICLE, dependencies: ['论文分析'] },
        { kind: AnnotationProcessKind.TASKS, name: '插件任务履行', entity_types: [], scope: AnnotationScope.ARTICLE, dependencies: ['论文阅读任务'] }],
    },
    [DocumentType.TEXTBOOK]: {
        type: DocumentType.TEXTBOOK,
        label: '教材',
        schema: textbook_schema,
        processes: [{ kind: AnnotationProcessKind.ANALYSIS, name: '教材批注',
            entity_types: [CommonEntityType.CONCEPT, GeneralEntityType.KNOWLEDGE, CommonEntityType.METHOD,
                TextbookEntityType.MATERIAL, TextbookEntityType.EXAMPLE, TextbookEntityType.EXERCISE,
                CommonEntityType.ENTITY, CommonEntityType.PERSON, CommonEntityType.GROUP, CommonEntityType.ORGANIZATION,
                CommonEntityType.PLACE, CommonEntityType.ITEM, CommonEntityType.SKILL, CommonEntityType.EVENT],
            scope: AnnotationScope.PAGE_OR_CHAPTER, pages_per_batch: 5, dependencies: [] },
            { kind: AnnotationProcessKind.TASKS, name: '插件任务履行', entity_types: [], scope: AnnotationScope.ARTICLE, dependencies: ['教材批注'] }],
    },
    [DocumentType.OTHER]: {
        type: DocumentType.OTHER,
        label: '通用文章',
        schema: general_schema,
        processes: [{ kind: AnnotationProcessKind.ANALYSIS, name: '文章批注',
            entity_types: [CommonEntityType.ENTITY, CommonEntityType.PERSON, CommonEntityType.GROUP, CommonEntityType.ORGANIZATION,
                CommonEntityType.PLACE, CommonEntityType.ITEM, CommonEntityType.SKILL, CommonEntityType.EVENT, GeneralEntityType.KNOWLEDGE, CommonEntityType.CONCEPT, GeneralEntityType.INSIGHT],
            scope: AnnotationScope.PAGE_OR_CHAPTER, dependencies: [] },
            { kind: AnnotationProcessKind.TASKS, name: '插件任务履行', entity_types: [], scope: AnnotationScope.ARTICLE, dependencies: ['文章批注'] }],
    },
};

/** 按处理阶段顺序收集文档使用的实体类型。 */
export function CollectEntityTypes(config: AnnotationConfig): EntityType[] {
    return [...new Set(config.processes.flatMap(process => process.entity_types))];
}
