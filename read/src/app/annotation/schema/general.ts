import { CommonEntityType } from './common';
import type { AnnotationSchema } from './schema';

export enum GeneralEntityType {
    KNOWLEDGE = '知识',
    INSIGHT = '要点',
}

export const general_schema: AnnotationSchema = {
    common_types: Object.values(CommonEntityType),
    entity_types: {
        [GeneralEntityType.KNOWLEDGE]: {
            predicates: {
                '起因': '原文明示的原因，区分事实与归属明确的解释。',
                '结果': '已明确发生的结果或进展。',
                '受限于': '限制对象的规则、条件或其他对象。',
                '维度': '区分同一对象的不同状态或分析方面。',
            },
        },
        [GeneralEntityType.INSIGHT]: {
            predicates: {
                '重要性': '事件或信息对当前内容的重要程度。',
                '维度': '区分同一对象的不同状态或分析方面。',
            },
        },
    },
};
