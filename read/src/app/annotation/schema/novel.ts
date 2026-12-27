import { CommonEntityType } from './common';
import type { AnnotationSchema } from './schema';

export enum NovelEntityType {
    SCENE = '场景',
    RULE = '规则',
}

export const novel_schema: AnnotationSchema = {
    common_types: [CommonEntityType.PERSON, CommonEntityType.GROUP, CommonEntityType.ORGANIZATION,
        CommonEntityType.PLACE, CommonEntityType.EVENT, CommonEntityType.ITEM, CommonEntityType.SKILL],
    entity_types: {
        [CommonEntityType.PERSON]: {
            is_chapter_local: true,
            predicates: {
                '外貌': '原文明示的人物外貌或衣着。',
                '看法': '人物对对象的判断或说法，保留提出者及不确定性。',
                '熟练度': '人物掌握某项技能的程度，写清技能与程度。',
                '父亲': '该人物的父亲，宾语使用父亲的人物名称。',
                '母亲': '该人物的母亲，宾语使用母亲的人物名称。',
                '配偶': '该人物的配偶，宾语使用配偶的人物名称。',
                '师父': '该人物的师父，宾语使用师父的人物名称。',
                '徒弟': '该人物的徒弟，宾语使用徒弟的人物名称。',
                '朋友': '原文明示的朋友，宾语使用对应人物名称。',
                '合作对象': '与该人物明确合作的人物，宾语使用对应人物名称。',
                '敌对对象': '与该人物明确敌对的人物，宾语使用对应人物名称。',
            },
        },
        [NovelEntityType.SCENE]: {
            is_chapter_local: true,
            predicates: {
                '地点': '对象或事件所在的地点。',
                '环境': '场景中明确的环境与情境信息。',
                '在场人物': '场景中实际在场的人物，分别连接。',
                '包含事件': '场景中发生的相关事件。',
            },
        },
        [NovelEntityType.RULE]: {
            predicates: {
                '规则内容': '世界规则的具体机制，适用前提用生效条件补充。',
                '受限于': '限制对象的规则、条件或其他对象。',
            },
        },
    },
};
