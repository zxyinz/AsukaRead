export const timeline_schema: Record<string, unknown> = {
    type: 'object',
    properties: {
        title: { type: 'string', minLength: 1 },
        description: { type: 'string' },
        time_unit: { type: 'string', description: '数字时间的统一单位，如年、天或阶段。' },
        entities: { type: 'array', minItems: 1, items: {
            type: 'object',
            properties: {
                id: { type: 'string', minLength: 1 },
                name: { type: 'string', minLength: 1 },
                type: { type: 'string' },
                description: { type: 'string' },
                branch_from: { type: 'string', minLength: 1, description: '分支起点的实体 ID。' },
                merge_into: { type: 'string', minLength: 1, description: '最后一条事件之后汇入的实体 ID。' },
                events: { type: 'array', items: {
                    type: 'object',
                    properties: {
                        id: { type: 'string', minLength: 1 },
                        time: { type: 'number', description: '统一时间轴上的数值；公元前可用负数，不要求 JavaScript 日期格式。' },
                        time_label: { type: 'string', minLength: 1, description: '原文时间的可读标签，同一 time 使用一致标签。' },
                        title: { type: 'string', minLength: 1 },
                        description: { type: 'string' },
                        changes: { type: 'array', items: {
                            type: 'object', properties: {
                                property: { type: 'string', minLength: 1 },
                                value: { type: 'string', minLength: 1 },
                            }, required: ['property', 'value'], additionalProperties: false,
                        } },
                    }, required: ['id', 'time', 'time_label', 'title'], additionalProperties: false,
                } },
            }, required: ['id', 'name', 'events'], additionalProperties: false,
        } },
    }, required: ['title', 'entities'], additionalProperties: false,
};
