import type { TextPosition } from '../type/types';
import type { ArticleRect } from '../../article/article';
import type { CommonEntityType } from './common';
import type { GeneralEntityType } from './general';
import type { NovelEntityType } from './novel';
import type { PaperEntityType } from './paper';
import type { TextbookEntityType } from './textbook';

export type EntityType = CommonEntityType | GeneralEntityType | NovelEntityType | PaperEntityType | TextbookEntityType;

export enum FactOperation {
    ADD = 'Add',
    REMOVE = 'Remove',
}

export interface AnnotationSchema {
    common_types: readonly CommonEntityType[];
    common_predicates?: Readonly<Record<string, string>>;
    entity_types: Partial<Record<EntityType, {
        predicates: Readonly<Record<string, string>>;
        is_chapter_local?: boolean;
    }>>;
}

export interface Triple {
    subject: string;
    predicate: string;
    /** predicate 为「插件」时，使用文章内的数字任务 ID 字符串。 */
    object: string;
    metadata: FactMetadata;
}

export interface SourceReference {
    page_id: string;
    /** PDF 区域引用：旋转、裁剪后的页面坐标，归一化到 [0, 1]，不与上下文同时提供。 */
    rect?: ArticleRect;
    /** Markdown 引用的开头，与结尾同时提供。 */
    start_context?: string;
    /** Markdown 引用的结尾，与开头同时提供。 */
    end_context?: string;
}

export interface FactMetadata {
    op: FactOperation;
    ref: SourceReference[];
    /** 插件卡片的展示位置，与证据引用分开。 */
    position?: TextPosition;
}

export interface AnnotationGraph {
    /** 完整保留新增和撤销记录，按原文位置还原当前内容。 */
    triples: Triple[];
}
