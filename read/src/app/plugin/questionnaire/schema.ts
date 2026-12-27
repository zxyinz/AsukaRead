import { QuestionnaireEvidenceType, QuestionnaireImageFormat, QuestionnaireQuestionType } from './type';

const question_properties = {
    id: { type: 'string', minLength: 1 },
    title: { type: 'string' },
    topics: { type: 'array', items: { type: 'string', minLength: 1 }, description: '题目覆盖的简短知识领域，如 Transformer 架构、注意力缩放，不包含答案。' },
    evidence: {
        type: 'array', minItems: 1, description: '题目的已有谓词事实或原文依据，至少一项，不在题干和选项中展示。',
        items: { anyOf: [
            {
                type: 'object', properties: {
                    type: { enum: [QuestionnaireEvidenceType.PREDICATE] },
                    subject: { type: 'string', minLength: 1 },
                    predicate: { type: 'string', minLength: 1 },
                    object: { type: 'string', minLength: 1 },
                },
                required: ['type', 'subject', 'predicate'], additionalProperties: false,
            },
            {
                type: 'object', properties: {
                    type: { enum: [QuestionnaireEvidenceType.SOURCE] },
                    ref: { type: 'array', minItems: 1, items: {
                        type: 'object', properties: {
                            page_id: { type: 'string', minLength: 1 },
                            start_context: { type: 'string', minLength: 1 },
                            end_context: { type: 'string', minLength: 1 },
                            rect: { type: 'object', properties: {
                                x: { type: 'number', minimum: 0, maximum: 1 },
                                y: { type: 'number', minimum: 0, maximum: 1 },
                                width: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
                                height: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
                            }, required: ['x', 'y', 'width', 'height'], additionalProperties: false },
                        }, required: ['page_id'], additionalProperties: false,
                    } },
                },
                required: ['type', 'ref'], additionalProperties: false,
            },
        ] },
    },
    content: { type: 'string', description: 'Markdown 正文，图片引用 article:页或章节ID/图片ID 或 question:题目图片ID。' },
    images: {
        type: 'array', items: { anyOf: [
            {
                type: 'object', properties: {
                    id: { type: 'string', minLength: 1 }, alt: { type: 'string' },
                    format: { enum: [QuestionnaireImageFormat.SVG] },
                    data: { type: 'string', pattern: '^\\s*<svg\\b' },
                },
                required: ['id', 'alt', 'format', 'data'], additionalProperties: false,
            },
            {
                type: 'object', properties: {
                    id: { type: 'string', minLength: 1 }, alt: { type: 'string' },
                    format: { enum: [QuestionnaireImageFormat.DATA_URL] },
                    data: { type: 'string', pattern: '^data:image/(?:png|jpeg|webp|gif|svg\\+xml)[;,]' },
                },
                required: ['id', 'alt', 'format', 'data'], additionalProperties: false,
            },
        ] },
    },
};

const options_schema = {
    type: 'array', minItems: 2,
    items: {
        type: 'object',
        properties: {
            id: { type: 'string', minLength: 1 },
            label: { type: 'string', description: 'Markdown 选项，可引用文章图片或题目 images 中的图片。' },
            description: { type: 'string', description: 'Markdown 格式的选项说明。' },
        },
        required: ['id', 'label'], additionalProperties: false,
    },
};

export const questionnaire_schema: Record<string, unknown> = {
    type: 'object',
    properties: {
        title: { type: 'string' },
        subtitle: { type: 'string' },
        questions: {
            type: 'array', items: { anyOf: [
                {
                    type: 'object', properties: {
                        ...question_properties,
                        type: { enum: [QuestionnaireQuestionType.BOOLEAN] },
                        true_label: { type: 'string' },
                        false_label: { type: 'string' },
                    },
                    required: ['id', 'title', 'type', 'evidence'], additionalProperties: false,
                },
                {
                    type: 'object', properties: {
                        ...question_properties,
                        type: { enum: [QuestionnaireQuestionType.SINGLE_CHOICE, QuestionnaireQuestionType.MULTIPLE_CHOICE] },
                        options: options_schema,
                    },
                    required: ['id', 'title', 'type', 'options', 'evidence'], additionalProperties: false,
                },
                {
                    type: 'object', properties: {
                        ...question_properties,
                        type: { enum: [QuestionnaireQuestionType.TEXT] },
                        placeholder: { type: 'string' },
                        multiline: { type: 'boolean' },
                    },
                    required: ['id', 'title', 'type', 'evidence'], additionalProperties: false,
                },
            ] },
        },
        submit_label: { type: 'string' },
    },
    required: ['questions'], additionalProperties: false,
};
