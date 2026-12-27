import { Component, computed, input, output, signal, type OnChanges, type SimpleChanges } from '@angular/core';
import { MarkdownRendererComponent } from '../../viewer/markdown/markdown-renderer';
import { MarkdownTheme } from '../../viewer/markdown/markdown-theme';
import type { Article } from '../../article/article';
import { IconComponent } from '../../viewer/ui/icon';
import { UiText } from '../../viewer/settings/ui-text';
import { QuestionUnderstanding, type QuestionEvaluation } from '../../question/type';
import { QuestionnaireOptionFeedback, QuestionnaireQuestionType, question_type_order, question_type_labels, type QuestionnaireAnswers, type QuestionnaireData } from './type';
import { QuestionMarkdown } from './images';
import type { SourceReference } from '../../annotation/schema/schema';
import { QuestionEvidenceCardComponent } from '../../viewer/reader/question-evidence-card';

/** 只为已选选项标记对错，未选或无法判断的选项保持原样。 */
function OptionFeedback(value: string | boolean, answer: QuestionnaireAnswers[string],
    correct_answer: QuestionnaireAnswers[string]): QuestionnaireOptionFeedback | undefined {
    const is_selected = Array.isArray(answer) ? typeof value === 'string' && answer.includes(value) : answer === value;
    if (!is_selected || correct_answer === undefined) { return undefined; }
    const is_correct = Array.isArray(correct_answer)
        ? typeof value === 'string' && correct_answer.includes(value) : correct_answer === value;
    return is_correct ? QuestionnaireOptionFeedback.CORRECT : QuestionnaireOptionFeedback.INCORRECT;
}

@Component({
    selector: 'plugin-questionnaire',
    imports: [MarkdownRendererComponent, IconComponent, QuestionEvidenceCardComponent],
    templateUrl: './questionnaire.html',
    styleUrl: './questionnaire.scss',
})
export class QuestionnaireComponent implements OnChanges {
    readonly data = input.required<QuestionnaireData>();
    readonly article = input<Article>();
    readonly form_id = input<string>();
    readonly initial_answers = input<QuestionnaireAnswers>();
    readonly evaluation = input<QuestionEvaluation>();
    readonly show_feedback = input(false);
    readonly submitted = output<QuestionnaireAnswers>();
    readonly reference_selected = output<SourceReference>();
    readonly answers = signal<QuestionnaireAnswers>({});

    protected readonly question_type = QuestionnaireQuestionType;
    protected readonly ui = UiText;
    protected readonly question_type_labels = question_type_labels;
    protected readonly feedback_counts = computed(() => Object.fromEntries(Object.values(QuestionnaireQuestionType).map(type => {
        const ids = new Set(this.data().questions.filter(question => question.type === type).map(question => question.id));
        const items = this.evaluation()?.items.filter(item => ids.has(item.question_id)) ?? [];
        return [type, {
            correct: items.filter(item => item.understanding === QuestionUnderstanding.CORRECT).length,
            wrong: items.filter(item => item.understanding === QuestionUnderstanding.NEEDS_REVIEW).length,
        }];
    })) as Record<QuestionnaireQuestionType, { correct: number; wrong: number }>);
    protected readonly option_theme = new MarkdownTheme({ color: 'inherit', heading_color: 'inherit' });
    protected readonly questions = computed(() => this.data().questions.map(question => {
        const sections = this.article()?.sections ?? [];
        const evaluation = this.show_feedback() ? this.evaluation()?.items.find(item => item.question_id === question.id) : undefined;
        const correct_answer = evaluation?.understanding === QuestionUnderstanding.UNDETERMINED ? undefined : evaluation?.correct_answer;
        const has_options = question.type === QuestionnaireQuestionType.SINGLE_CHOICE
            || question.type === QuestionnaireQuestionType.MULTIPLE_CHOICE;
        const options = has_options ? question.options.map(option => ({
            id: option.id, label_elements: QuestionMarkdown(option.label, question, sections),
            description_elements: QuestionMarkdown(option.description ?? '', question, sections),
            feedback: OptionFeedback(option.id, this.answers()[question.id], correct_answer),
        })) : [];
        return {
            question, elements: QuestionMarkdown(question.content ?? '', question, sections), evaluation, options,
            true_feedback: OptionFeedback(true, this.answers()[question.id], correct_answer),
            false_feedback: OptionFeedback(false, this.answers()[question.id], correct_answer),
            true_label_elements: question.type === QuestionnaireQuestionType.BOOLEAN
                ? QuestionMarkdown(question.true_label ?? this.ui('正确'), question, sections) : [],
            false_label_elements: question.type === QuestionnaireQuestionType.BOOLEAN
                ? QuestionMarkdown(question.false_label ?? this.ui('错误'), question, sections) : [],
            feedback_elements: QuestionMarkdown(evaluation?.feedback ?? '', question, sections),
        };
    }).sort((left, right) => question_type_order[left.question.type] - question_type_order[right.question.type]));

    protected SetAnswer(question_id: string, value: string | boolean): void {
        this.answers.update(answers => ({ ...answers, [question_id]: value }));
    }

    protected IsSelected(question_id: string, option_id: string): boolean {
        const value = this.answers()[question_id];
        return Array.isArray(value) && value.includes(option_id);
    }

    protected SetMultipleChoice(question_id: string, option_id: string, is_selected: boolean): void {
        const value = this.answers()[question_id];
        const selected = Array.isArray(value) ? value : [];
        const next = is_selected ? [...selected, option_id] : selected.filter(id => id !== option_id);
        this.answers.update(answers => ({ ...answers, [question_id]: next }));
    }

    protected Submit(event: Event): void {
        event.preventDefault();
        const answers = Object.fromEntries(Object.entries(this.answers()).filter(([, value]) => {
            if (typeof value === 'boolean') { return true; }
            if (typeof value === 'string') { return value.trim().length > 0; }
            return Array.isArray(value) && value.length > 0;
        }));
        this.submitted.emit(answers);
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['data'] || changes['initial_answers']) {
            this.answers.set(this.initial_answers() ?? {});
        }
    }
}
