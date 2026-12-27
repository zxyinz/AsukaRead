import type { ArticleSession } from '../article/article-session';
import type { ReaderAgentRunner } from '../assistant/reader-agent-runner';
import common from '../assistant/prompt/common.md?raw';
import { Failure, Success, type Result } from '../common/result';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder, type Status } from '../common/status';
import { Agent } from '../generation/agent/agent';
import { AgentType } from '../generation/agent/agent-type';
import type { LLMConfig, LLMRoleConfig } from '../generation/interface/provider';
import { LLMToolbox } from '../generation/tool/llm-toolbox';
import { ArticleTaskContext } from '../article/task-context';
import { QuestionnaireQuestionType, type QuestionnaireAnswers, type QuestionnaireData } from '../plugin/questionnaire/type';
import type { PluginRegistry } from '../plugin/registry';
import { PluginName } from '../plugin/type';
import { question_evaluation_skill } from './skill/question-skills';
import { read_question_image_tool } from '../plugin/read-question-image.tool';
import { AllocateQuestionCounts } from './question-counts';
import { read_task_facts_tool, read_task_page_tool } from '../article/task-tools';
import { read_questionnaire_tool,
    record_answer_evaluation_tool, set_evaluation_summary_tool } from './tools';
import type { QuestionAnswerEvaluation, QuestionCreationTask, QuestionEvaluation } from './type';

/** 让协调者检查测评质量，工作者按需读取原文并创建问卷。 */
export class QuestionCreationContext extends ArticleTaskContext {
    private readonly evaluation_input: string;
    private evaluation_answers: QuestionnaireAnswers = {};
    private readonly answer_evaluations = new Map<string, QuestionAnswerEvaluation>();
    private evaluation_summary = '';

    constructor(private readonly task: QuestionCreationTask, articles: ArticleSession,
        plugins: PluginRegistry, runner: ReaderAgentRunner) {
        super({ article: task.article, task_id: task.task_id,
            signal: task.signal,
            pages: task.article.sections.slice(task.first_section - 1, task.last_section),
        }, articles, plugins, runner);
        const pages = task.article.sections.slice(task.first_section - 1, task.last_section);
        this.evaluation_input = JSON.stringify({
            document: { name: task.article.name, format: task.article.format },
            first_section: task.first_section, last_section: task.last_section,
            pages: pages.map((page, index) => ({ page_id: page.id, section_number: task.first_section + index, title: page.title })),
            requirement: task.requirement, level: task.level,
            question_count: task.question_count, type_ratios: task.type_ratios,
            type_counts: AllocateQuestionCounts(task.question_count, task.type_ratios),
            plugin_name: PluginName.QUESTIONNAIRE, id: task.task_id,
        });
    }

    /** 读取本次问卷，供协调者核验和工作者修订。 */
    ReadQuestionnaire() {
        return { id: this.task.task_id, data: this.articles.annotation_data().get(this.task.article.id)?.tasks[this.task.task_id]?.data };
    }

    /** 用户触发的出题与后台任务使用同一套插件生成流程。 */
    override async Create(config: LLMRoleConfig): Promise<Result<number>> {
        const result = await super.Create(config);
        if (!result.ok) { return result; }
        const data = this.ReadQuestionnaire().data as QuestionnaireData | undefined;
        return data?.questions.length ? result : Failure('未生成问卷，请重试。');
    }

    /** 保存一道已提交题目的反馈，不评价未作答内容。 */
    RecordAnswerEvaluation(evaluation: QuestionAnswerEvaluation): Status<{ question_id: string }> {
        if (!Object.hasOwn(this.evaluation_answers, evaluation.question_id)) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '只能评价本次已提交的题目。');
        }
        const answer = evaluation.correct_answer;
        if (answer !== undefined) {
            const data = this.ReadQuestionnaire().data as QuestionnaireData;
            const question = data.questions.find(question => question.id === evaluation.question_id)!;
            if (question.type === QuestionnaireQuestionType.BOOLEAN && typeof answer !== 'boolean') {
                return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '判断题的 correct_answer 必须为布尔值。');
            }
            if (question.type === QuestionnaireQuestionType.SINGLE_CHOICE) {
                if (typeof answer !== 'string' || !question.options.some(option => option.id === answer)) {
                    return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '单选题的 correct_answer 必须为已有选项 ID。');
                }
            }
            if (question.type === QuestionnaireQuestionType.MULTIPLE_CHOICE) {
                if (!Array.isArray(answer) || !answer.every(id => question.options.some(option => option.id === id))) {
                    return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '多选题的 correct_answer 必须为已有选项 ID 数组。');
                }
            }
        }
        this.answer_evaluations.set(evaluation.question_id, evaluation);
        return SuccessStatusBuilder({ question_id: evaluation.question_id });
    }

    SetEvaluationSummary(summary: string): Status<void> {
        this.evaluation_summary = summary;
        return SuccessStatusBuilder(undefined);
    }

    /** 只评估本次已作答题目，未作答内容不计为错误。 */
    async Evaluate(answers: QuestionnaireAnswers, config: LLMConfig): Promise<Result<QuestionEvaluation>> {
        const data = this.articles.annotation_data().get(this.task.article.id)?.tasks[this.task.task_id]?.data as QuestionnaireData;
        const answered = Object.keys(answers).length;
        const unanswered = data.questions.length - answered;
        this.evaluation_answers = answers;
        if (!answered) {
            this.pdf_document?.Destroy();
            return Success({ answered, unanswered, items: [], summary: '本次没有作答，尚未评估。可以选择任意题目作答后再次提交，未作答题目不计为错误。' });
        }

        const result = await this.runner.Execute({
            agent: new Agent('答案评估', { type: AgentType.COORDINATOR }),
            config, signal: this.task.signal,
            document: { id: this.task.article.id, name: this.task.article.name }, label: '答案评估',
            input: `测评任务：\n${this.evaluation_input}\n\n本次提交：\n${JSON.stringify({ answers, answered, unanswered })}`,
            instructions: '评估用户本次提交的答案，通过工具逐题记录反馈与学习建议。',
            toolbox: new LLMToolbox([read_task_facts_tool, read_task_page_tool, read_questionnaire_tool, read_question_image_tool,
                record_answer_evaluation_tool, set_evaluation_summary_tool],
                { questions: this, task: this, task_id: this.task.task_id, plugins: this.plugins, articles: this.articles, article_id: this.task.article.id }, [question_evaluation_skill]),
        });
        this.pdf_document?.Destroy();
        if (!result.ok) { return result; }
        if (!this.answer_evaluations.size) { return Failure('未生成测评反馈，请重试。'); }
        return Success({ answered, unanswered, items: [...this.answer_evaluations.values()], summary: this.evaluation_summary });
    }
}
