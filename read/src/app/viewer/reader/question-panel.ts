import { Component, computed, effect, ElementRef, inject, input, model, output, signal, untracked, ViewChild, type OnDestroy } from '@angular/core';
import type { Article } from '../../article/article';
import { ArticleSession } from '../../article/article-session';
import { ReaderAgentRunner } from '../../assistant/reader-agent-runner';
import { PluginRendererComponent } from '../../plugin/plugin-renderer';
import { PluginRegistry } from '../../plugin/registry';
import { PluginName } from '../../plugin/type';
import { AllocateQuestionCounts } from '../../question/question-counts';
import { QuestionnaireQuestionType, question_type_labels,
    type QuestionnaireAnswers, type QuestionnaireData } from '../../plugin/questionnaire/type';
import { QuestionCreationContext } from '../../question/question-context';
import { QuestionLevel, QuestionUnderstanding, question_level_labels, question_understanding_labels, question_understanding_icons,
    type QuestionCreationTask, type QuestionEvaluation } from '../../question/type';
import { LLMSettings } from '../../server/llm/llm-settings';
import { IsLLMConfigured } from '../../server/llm/provider';
import { UiText } from '../settings/ui-text';
import { IconComponent } from '../ui/icon';
import { SectionRangeComponent } from '../ui/section-range';
import { MarkdownParser } from '../markdown/markdown';
import { MarkdownRendererComponent } from '../markdown/markdown-renderer';
import type { SourceReference } from '../../annotation/schema/schema';

/** 读取已保存的出题设置，普通插件要求保持为原始文本。 */
function ReadQuestionOptions(requirement: string): Partial<QuestionCreationTask> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(requirement);
    } catch {
        return { requirement };
    }
    const has_options = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
    return has_options ? parsed as Partial<QuestionCreationTask> : { requirement };
}

@Component({
    selector: 'reader-question-panel',
    imports: [IconComponent, PluginRendererComponent, SectionRangeComponent, MarkdownRendererComponent],
    templateUrl: './question-panel.html',
    styleUrl: './question-panel.scss',
})
export class QuestionPanelComponent implements OnDestroy {
    private readonly articles = inject(ArticleSession);
    private readonly plugins = inject(PluginRegistry);
    private readonly runner = inject(ReaderAgentRunner);
    private readonly settings = inject(LLMSettings);
    @ViewChild('question_content') private question_content?: ElementRef<HTMLElement>;
    @ViewChild('delete_dialog') private delete_dialog?: ElementRef<HTMLDialogElement>;
    private controller?: AbortController;
    private notice_timer?: ReturnType<typeof setTimeout>;
    private readonly selected_task_id = signal<number | undefined>(undefined);
    private readonly is_creating = signal(false);
    readonly article = input.required<Article>();
    readonly first_section = model(1);
    readonly last_section = model(1);
    readonly closed = output<void>();
    readonly range_selection_changed = output<boolean>();
    readonly reference_selected = output<SourceReference>();
    readonly feedback_visibility_changed = output<boolean>();

    protected readonly ui = UiText;
    protected readonly questionnaire_form_id = `questionnaire-${crypto.randomUUID()}`;
    protected readonly requirement = signal('');
    protected readonly question_count = signal(10);
    protected readonly type_ratios = signal<Record<QuestionnaireQuestionType, number>>({
        [QuestionnaireQuestionType.BOOLEAN]: 1,
        [QuestionnaireQuestionType.SINGLE_CHOICE]: 1,
        [QuestionnaireQuestionType.MULTIPLE_CHOICE]: 1,
        [QuestionnaireQuestionType.TEXT]: 1,
    });
    protected readonly ratio_total = computed(() => Object.values(this.type_ratios()).reduce((sum, ratio) => sum + ratio, 0));
    protected readonly type_distribution = computed(() => Object.values(QuestionnaireQuestionType).map(type => ({
        type, label: question_type_labels[type], ratio: this.type_ratios()[type],
    })));
    protected readonly level = signal(QuestionLevel.INTERMEDIATE);
    protected readonly levels = Object.values(QuestionLevel);
    protected readonly level_labels = question_level_labels;
    protected readonly is_generating = signal(false);
    protected readonly is_evaluating = signal(false);
    protected readonly is_evaluation_visible = signal(false);
    protected readonly evaluation = signal<QuestionEvaluation | undefined>(undefined);
    protected readonly summary_elements = computed(() => MarkdownParser(UiText(this.evaluation()?.summary ?? '')));
    protected readonly understanding_labels = question_understanding_labels;
    protected readonly understanding_icons = question_understanding_icons;
    protected readonly evaluation_stats = computed(() => Object.values(QuestionUnderstanding).map(understanding => {
        const items = this.evaluation()?.items.filter(item => item.understanding === understanding) ?? [];
        const ids = new Set(items.map(item => item.question_id));
        const topics = this.question_data()?.questions.filter(question => ids.has(question.id))
            .flatMap(question => question.topics?.length ? question.topics : [question.title]) ?? [];
        return { understanding, count: items.length, topics: [...new Set(topics)] };
    }));
    protected readonly error = signal('');
    protected readonly pending_delete_id = signal<number | undefined>(undefined);
    protected readonly delete_error = signal('');
    protected readonly delete_notice = signal('');
    protected readonly previous_questionnaires = computed(() => {
        const tasks = this.articles.annotation_data().get(this.article().id)?.tasks ?? {};
        return Object.values(tasks).flatMap(task => {
            if (task.plugin_name !== PluginName.QUESTIONNAIRE) { return []; }
            const data = task.data as QuestionnaireData | undefined;
            return data?.questions.length ? [{ id: task.id, data }] : [];
        }).sort((left, right) => right.id - left.id);
    });
    protected readonly pending_delete_title = computed(() => this.previous_questionnaires()
        .find(questionnaire => questionnaire.id === this.pending_delete_id())?.data.title ?? this.ui('问卷'));
    protected readonly question_task_id = computed(() => this.is_creating() ? undefined
        : this.selected_task_id() ?? this.previous_questionnaires()[0]?.id);
    protected readonly question_data = computed(() => {
        const id = this.question_task_id();
        return id !== undefined ? this.articles.annotation_data().get(this.article().id)?.tasks[id]?.data as QuestionnaireData | undefined : undefined;
    });
    protected readonly has_questions = computed(() => this.question_data() !== undefined);
    constructor() {
        effect(() => this.range_selection_changed.emit(!this.has_questions() && !this.is_generating()));
        effect(() => {
            const id = this.question_task_id();
            untracked(() => {
                const task = id !== undefined ? this.articles.annotation_data().get(this.article().id)?.tasks[id] : undefined;
                this.evaluation.set(task?.evaluation);
                this.SetEvaluationView(false);
            });
        });
    }

    protected SetEvaluationView(is_visible: boolean): void {
        this.is_evaluation_visible.set(is_visible);
        this.feedback_visibility_changed.emit(is_visible);
    }

    protected SetTypeRatio(type: QuestionnaireQuestionType, input: HTMLInputElement): void {
        if (!input.validity.valid) { return; }
        this.type_ratios.update(ratios => ({ ...ratios, [type]: input.valueAsNumber }));
    }

    protected Cancel(): void {
        this.controller?.abort();
        this.controller = undefined;
        this.is_generating.set(false);
        this.is_evaluating.set(false);
        this.SetEvaluationView(false);
    }

    protected StartNewQuestions(): void {
        this.Cancel();
        this.is_creating.set(true);
        this.selected_task_id.set(undefined);
        this.error.set('');
    }

    protected OpenQuestionnaire(task_id: number): void {
        this.Cancel();
        this.selected_task_id.set(task_id);
        this.is_creating.set(false);
        this.error.set('');
        this.question_content?.nativeElement.scrollTo({ top: 0 });
    }

    protected RequestDeleteQuestionnaire(task_id: number): void {
        this.pending_delete_id.set(task_id);
        this.delete_error.set('');
        this.delete_dialog!.nativeElement.showModal();
    }

    protected DeleteQuestionnaire(): void {
        const task_id = this.pending_delete_id()!;
        const is_current = this.question_task_id() === task_id;
        if (is_current) { this.Cancel(); }
        const result = this.articles.DeleteTask(this.article().id, task_id);
        if (!result.ok) {
            this.delete_error.set(result.error);
            return;
        }
        if (is_current) {
            this.selected_task_id.set(undefined);
            this.error.set('');
        }
        this.delete_dialog!.nativeElement.close();
        this.delete_notice.set('问卷已删除。');
        clearTimeout(this.notice_timer);
        this.notice_timer = setTimeout(() => this.delete_notice.set(''), 3000);
    }

    /** 打开现有出题设置，只预填指定分类或整体测评的训练要求。 */
    protected StartPractice(understanding?: QuestionUnderstanding): void {
        const evaluation = this.evaluation()!;
        const items = understanding === undefined ? evaluation.items
            : evaluation.items.filter(item => item.understanding === understanding);
        const ids = understanding === undefined ? undefined : new Set(items.map(item => item.question_id));
        const questions = this.question_data()!.questions.filter(question => !ids || ids.has(question.id));
        const topics = [...new Set(questions.flatMap(question => question.topics?.length ? question.topics : [question.title]))];
        const goals: Record<QuestionUnderstanding, string> = {
            [QuestionUnderstanding.CORRECT]: '巩固并加深已掌握知识，使用新的应用情境或关系分析。',
            [QuestionUnderstanding.PARTIAL]: '补齐尚未理解完整的条件、步骤和知识联系。',
            [QuestionUnderstanding.NEEDS_REVIEW]: '针对上次测评中的具体误解设计练习，帮助澄清概念。',
            [QuestionUnderstanding.UNDETERMINED]: '用原文依据充分、题意明确的新题重新检验，不把材料不足当作答错。',
        };
        const feedback = items.map(item => {
            const question = questions.find(question => question.id === item.question_id)!;
            return `${question.title}：${item.feedback}`;
        });
        const requirement = [
            understanding === undefined ? '根据上次整体测评设计新的理解训练题。'
                : `针对上次测评中“${this.ui(this.understanding_labels[understanding])}”的内容设计专项训练题。`,
            topics.length ? `重点知识领域：${topics.join('、')}。` : '',
            understanding === undefined ? '优先覆盖需要复习和部分理解的知识，并巩固已掌握内容。' : goals[understanding],
            feedback.length ? `上次逐题反馈：\n${feedback.join('\n')}` : '',
            understanding === undefined && evaluation.summary ? `上次学习建议：${evaluation.summary}` : '',
            '使用新的情境和提问方式，避免重复原题，不在题干或选项中透露答案。',
        ].filter(Boolean).join('\n\n');
        this.StartNewQuestions();
        this.requirement.set(requirement);
    }

    /** 根据测评目标和所选范围，由协调者与工作者完成出题和质量检查。 */
    protected async Generate(): Promise<void> {
        const coordinator_config = this.settings.coordinator();
        const worker_config = this.settings.worker();
        const has_models = IsLLMConfigured(coordinator_config) && IsLLMConfigured(worker_config);
        if (!has_models) { this.error.set('请先在系统设置中配置模型。'); return; }

        const requirement = JSON.stringify({
            requirement: this.requirement(), first_section: this.first_section(), last_section: this.last_section(),
            page_ids: this.article().sections.slice(this.first_section() - 1, this.last_section()).map(section => section.id),
            level: this.level(), question_count: this.question_count(), type_ratios: this.type_ratios(),
            type_counts: AllocateQuestionCounts(this.question_count(), this.type_ratios()),
        });
        const created = this.articles.CreateTask(this.article().id, PluginName.QUESTIONNAIRE, requirement);
        if (!created.ok) { this.error.set(created.error); return; }
        const controller = new AbortController();
        const task: QuestionCreationTask = {
            article: this.article(), first_section: this.first_section(), last_section: this.last_section(),
            requirement: this.requirement(), level: this.level(), task_id: created.value,
            question_count: this.question_count(), type_ratios: this.type_ratios(),
            signal: controller.signal,
        };
        const context = new QuestionCreationContext(task, this.articles, this.plugins, this.runner);
        this.controller = controller;
        this.is_creating.set(false);
        this.is_generating.set(true);
        this.error.set('');
        this.selected_task_id.set(created.value);
        this.evaluation.set(undefined);

        const result = await context.Create({ coordinator: coordinator_config, worker: worker_config });
        if (this.controller !== controller) { return; }
        this.controller = undefined;
        this.is_generating.set(false);
        if (!result.ok) {
            this.error.set(result.error);
        }
        else {
            this.selected_task_id.set(result.value);
            this.is_creating.set(false);
        }
    }

    /** 提交已作答内容并显示基于原文的理解测评。 */
    protected async Evaluate(value: unknown): Promise<void> {
        if (this.is_evaluating() || this.is_generating()) { return; }
        const answers = value as QuestionnaireAnswers;
        const coordinator_config = this.settings.coordinator();
        const needs_model = Object.keys(answers).length > 0;
        if (needs_model && !IsLLMConfigured(coordinator_config)) {
            this.error.set('请先在系统设置中配置模型。');
            return;
        }

        const controller = new AbortController();
        const saved = this.articles.annotation_data().get(this.article().id)!.tasks[this.question_task_id()!];
        const options = ReadQuestionOptions(saved.requirement);
        const data = this.question_data()!;
        const type_ratios = Object.fromEntries(Object.values(QuestionnaireQuestionType).map(type =>
            [type, data.questions.filter(question => question.type === type).length])) as Record<QuestionnaireQuestionType, number>;
        const task: QuestionCreationTask = {
            article: this.article(), task_id: saved.id, signal: controller.signal,
            first_section: options.first_section ?? 1, last_section: options.last_section ?? this.article().sections.length,
            requirement: options.requirement ?? saved.requirement, level: options.level ?? this.level(),
            question_count: options.question_count ?? data.questions.length, type_ratios: options.type_ratios ?? type_ratios,
        };
        const context = new QuestionCreationContext(task,
            this.articles, this.plugins, this.runner);
        this.controller = controller;
        this.is_evaluating.set(true);
        this.error.set('');
        this.evaluation.set(undefined);
        this.SetEvaluationView(true);

        const result = await context.Evaluate(answers, coordinator_config);
        if (this.controller !== controller) { return; }
        this.controller = undefined;
        this.is_evaluating.set(false);
        if (!result.ok) { this.error.set(result.error); }
        else {
            const annotation = this.articles.annotation_data().get(this.article().id)!;
            const updated = this.articles.UpdateAnnotationData(this.article().id, {
                ...annotation, tasks: { ...annotation.tasks, [saved.id]: {
                    ...annotation.tasks[saved.id], answers, evaluation: result.value,
                } },
            });
            if (!updated.ok) { this.error.set(updated.error); }
            this.evaluation.set(result.value);
        }
    }

    ngOnDestroy(): void {
        clearTimeout(this.notice_timer);
        this.controller?.abort();
        this.controller = undefined;
    }
}
