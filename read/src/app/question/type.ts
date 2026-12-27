import type { Article } from '../article/article';
import type { QuestionnaireAnswers, QuestionnaireQuestionType } from '../plugin/questionnaire/type';

export enum QuestionLevel {
    BASIC = 'basic',
    INTERMEDIATE = 'intermediate',
    ADVANCED = 'advanced',
}

export const question_level_labels: Record<QuestionLevel, string> = {
    [QuestionLevel.BASIC]: '基础理解',
    [QuestionLevel.INTERMEDIATE]: '综合理解',
    [QuestionLevel.ADVANCED]: '深入分析',
};

export interface QuestionCreationTask {
    article: Article;
    first_section: number;
    last_section: number;
    requirement: string;
    level: QuestionLevel;
    question_count: number;
    type_ratios: Record<QuestionnaireQuestionType, number>;
    task_id: number;
    signal: AbortSignal;
}

export interface QuestionEvaluation {
    answered: number;
    unanswered: number;
    items: QuestionAnswerEvaluation[];
    summary: string;
}

export enum QuestionUnderstanding {
    CORRECT = 'correct',
    PARTIAL = 'partial',
    NEEDS_REVIEW = 'needs_review',
    UNDETERMINED = 'undetermined',
}

export const question_understanding_labels: Record<QuestionUnderstanding, string> = {
    [QuestionUnderstanding.CORRECT]: '理解正确',
    [QuestionUnderstanding.PARTIAL]: '部分理解',
    [QuestionUnderstanding.NEEDS_REVIEW]: '需要复习',
    [QuestionUnderstanding.UNDETERMINED]: '依据不足',
};

export const question_understanding_icons: Record<QuestionUnderstanding, string> = {
    [QuestionUnderstanding.CORRECT]: 'check_circle',
    [QuestionUnderstanding.PARTIAL]: 'contrast',
    [QuestionUnderstanding.NEEDS_REVIEW]: 'auto_stories',
    [QuestionUnderstanding.UNDETERMINED]: 'help_outline',
};

export interface QuestionAnswerEvaluation {
    question_id: string;
    understanding: QuestionUnderstanding;
    feedback: string;
    correct_answer?: QuestionnaireAnswers[string];
}
