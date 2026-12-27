export enum CommonEntityType {
    ARTICLE = '文章',
    CONCEPT = '概念',
    METHOD = '方法',
    ENTITY = '实体',
    PERSON = '人物',
    GROUP = '群体',
    ORGANIZATION = '组织',
    PLACE = '地点',
    EVENT = '事件',
    ITEM = '物品',
    SKILL = '技能',
}

export const entity_fields = {
    type: '类型',
    name: '名称',
    description: '描述',
    alternate_name: '别名',
    same_entity: '同一实体',
    plugin: '插件',
};

export const common_predicates: Readonly<Record<string, string>> = {
    '类型': '实体所属的支持类型。',
    '名称': '实体当前的明确名称。',
    '描述': '概括实体的必要信息。',
    '别名': '实体的其他已知称谓，每个称谓分别记录。',
    '同一实体': '连接已确认身份相同的对象，宾语使用对象名称。',
    '状态': '实体当前的状态，写清维度和取值。',
    '目标': '正文明确的目标或意图。',
    '生效条件': '事实、方法或结论成立的前提和适用条件。',
    '确定性': '区分已证实、作者主张、传闻、假设或尚未验证的内容。',
    '来源': '说明信息的提出者、引用工作或证据来源。',
    '事实': '补充有原文依据的具体信息，一项独立信息分别记录。',
};

export const common_entity_types = {
    [CommonEntityType.ARTICLE]: { predicates: {} },
    [CommonEntityType.CONCEPT]: {
        predicates: {
        },
    },
    [CommonEntityType.METHOD]: { predicates: {} },
    [CommonEntityType.ENTITY]: {
        predicates: {
            '身份': '对象的身份、职责或所属背景。',
            '所属组织': '对象所属的组织或群体，宾语使用对象名称。',
            '地点': '对象或事件所在的地点。',
        },
    },
    [CommonEntityType.PERSON]: {
        predicates: {
            '身份': '对象的身份、职责或所属背景。',
            '所属组织': '对象所属的组织或群体，宾语使用对象名称。',
            '拥有技能': '对象掌握的技能，宾语使用技能名称。',
            '地点': '对象或事件所在的地点。',
        },
    },
    [CommonEntityType.GROUP]: {
        predicates: {
            '身份': '对象的身份、职责或所属背景。',
            '所属组织': '对象所属的组织或群体，宾语使用对象名称。',
            '地点': '对象或事件所在的地点。',
            '参与者': '对事件有作用的相关人物、群体或组织，分别连接。',
        },
    },
    [CommonEntityType.ORGANIZATION]: {
        predicates: {
            '身份': '对象的身份、职责或所属背景。',
            '所属组织': '对象所属的组织或群体，宾语使用对象名称。',
            '地点': '对象或事件所在的地点。',
            '参与者': '对事件有作用的相关人物、群体或组织，分别连接。',
        },
    },
    [CommonEntityType.PLACE]: {
        predicates: {
            '地点': '对象或事件所在的地点。',
        },
    },
    [CommonEntityType.EVENT]: {
        predicates: {
            '地点': '对象或事件所在的地点。',
            '参与者': '对事件有作用的相关人物、群体或组织，分别连接。',
            '涉及物品': '事件涉及的重要物品。',
            '发生时间': '原文明示的时间及其参照点。',
            '早于': '有原文依据的事件先后关系，不表示因果。',
            '起因': '原文明示的原因，区分事实与归属明确的解释。',
            '结果': '已明确发生的结果或进展。',
            '重要性': '事件或信息对当前内容的重要程度。',
            '叙述方式': '区分当前发生、回忆、转述或预告。',
            '受限于': '限制对象的规则、条件或其他对象。',
        },
    },
    [CommonEntityType.ITEM]: {
        predicates: {
            '持有者': '持有某物品的对象。',
            '地点': '对象或事件所在的地点。',
            '受限于': '限制对象的规则、条件或其他对象。',
        },
    },
    [CommonEntityType.SKILL]: {
        predicates: {
            '受限于': '限制对象的规则、条件或其他对象。',
            '维度': '区分同一对象的不同状态或分析方面。',
        },
    },
};
