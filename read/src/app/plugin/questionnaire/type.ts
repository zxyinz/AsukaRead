import type { SourceReference } from '../../annotation/schema/schema';

export enum QuestionnaireQuestionType {
    BOOLEAN = 'boolean',
    SINGLE_CHOICE = 'single-choice',
    MULTIPLE_CHOICE = 'multiple-choice',
    TEXT = 'text',
}

export const question_type_order: Record<QuestionnaireQuestionType, number> = {
    [QuestionnaireQuestionType.BOOLEAN]: 0,
    [QuestionnaireQuestionType.SINGLE_CHOICE]: 1,
    [QuestionnaireQuestionType.MULTIPLE_CHOICE]: 2,
    [QuestionnaireQuestionType.TEXT]: 3,
};

export const question_type_labels: Record<QuestionnaireQuestionType, string> = {
    [QuestionnaireQuestionType.BOOLEAN]: '判断',
    [QuestionnaireQuestionType.SINGLE_CHOICE]: '单选',
    [QuestionnaireQuestionType.MULTIPLE_CHOICE]: '多选',
    [QuestionnaireQuestionType.TEXT]: '简答',
};

export enum QuestionnaireImageFormat {
    SVG = 'svg',
    DATA_URL = 'data_url',
}

export enum QuestionnaireOptionFeedback {
    CORRECT = 'correct',
    INCORRECT = 'incorrect',
}

export enum QuestionnaireEvidenceType {
    PREDICATE = 'predicate',
    SOURCE = 'source',
}

export interface QuestionnairePredicateEvidence {
    type: QuestionnaireEvidenceType.PREDICATE;
    subject: string;
    predicate: string;
    /** 省略时引用该主体与谓词对应的全部已有值。 */
    object?: string;
}

export interface QuestionnaireSourceEvidence {
    type: QuestionnaireEvidenceType.SOURCE;
    ref: SourceReference[];
}

export type QuestionnaireEvidence = QuestionnairePredicateEvidence | QuestionnaireSourceEvidence;

/** 题目自行生成的图片，由题干和选项共同引用。 */
export interface QuestionnaireImage {
    id: string;
    alt: string;
    format: QuestionnaireImageFormat;
    data: string;
}

/** 单选题或多选题的候选项。 */
export interface QuestionnaireQuestionOption {
    /** 在当前题目内唯一，答案通过此标识引用选项。 */
    id: string;
    /** Markdown 格式，可引用文章图片或题目图片。 */
    label: string;
    description?: string;
}

/** 所有题型共用的题目内容。 */
export interface QuestionnaireQuestionBase {
    /** 在当前问卷内唯一，作为答案的键。 */
    id: string;
    title: string;
    /** 题目正文，使用 Markdown 格式。 */
    content?: string;
    /** 用于反馈汇总的简短知识领域名称，不包含答案。 */
    topics?: string[];
    /** 题目的事实或原文依据，不在作答界面展示。 */
    evidence: QuestionnaireEvidence[];
    images?: QuestionnaireImage[];
}

/** 判断题，答案为布尔值，可自定义两个选项的显示文字。 */
export interface BooleanQuestion extends QuestionnaireQuestionBase {
    type: QuestionnaireQuestionType.BOOLEAN;
    true_label?: string;
    false_label?: string;
}

/** 单选题，至少提供两个选项，答案为一个选项标识。 */
export interface SingleChoiceQuestion extends QuestionnaireQuestionBase {
    type: QuestionnaireQuestionType.SINGLE_CHOICE;
    options: QuestionnaireQuestionOption[];
}

/** 多选题，至少提供两个选项，答案为选项标识数组。 */
export interface MultipleChoiceQuestion extends QuestionnaireQuestionBase {
    type: QuestionnaireQuestionType.MULTIPLE_CHOICE;
    options: QuestionnaireQuestionOption[];
}

/** 简答题，答案为用户输入的字符串。 */
export interface TextQuestion extends QuestionnaireQuestionBase {
    type: QuestionnaireQuestionType.TEXT;
    placeholder?: string;
    /** 省略时使用多行输入，设为 false 时使用单行输入。 */
    multiline?: boolean;
}

/** 通过 type 字段区分题型。 */
export type QuestionnaireQuestion = BooleanQuestion | SingleChoiceQuestion | MultipleChoiceQuestion | TextQuestion;

/** 问卷实例的数据块，按判断、单选、多选、简答排序，同题型内保留数组顺序。 */
export interface QuestionnaireData {
    title?: string;
    subtitle?: string;
    questions: QuestionnaireQuestion[];
    submit_label?: string;
}

/** 以题目标识为键，未作答时省略；单选和简答题使用字符串，多选题使用数组，判断题使用布尔值。 */
export type QuestionnaireAnswers = Partial<Record<string, string | string[] | boolean>>;

