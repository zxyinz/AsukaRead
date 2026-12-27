import { SuccessStatusBuilder } from '../common/status';
import type { LLMToolDefine } from '../generation/tool/llm-tool';
import type { ArticleTaskRuntime } from '../article/task-tools';
import type { QuestionCreationContext } from './question-context';
import { QuestionUnderstanding } from './type';

export interface QuestionRuntime extends ArticleTaskRuntime {
    questions: QuestionCreationContext;
}

export const read_questionnaire_tool: LLMToolDefine<QuestionRuntime> = {
    tool: {
        name: 'ReadQuestionnaire', group: 'question', description: '读取本次实际保存的完整问卷，用于检查覆盖面、题目质量和修订结果。',
        input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    callback: (_parameters, runtime) => SuccessStatusBuilder(runtime.questions.ReadQuestionnaire()),
};

export const record_answer_evaluation_tool: LLMToolDefine<QuestionRuntime> = {
    tool: {
        name: 'RecordAnswerEvaluation', group: 'question', description: '记录一道已作答题目的理解情况和原文依据，重复记录同一题会更新其反馈。',
        input_schema: {
            type: 'object', properties: {
                question_id: { type: 'string', minLength: 1 },
                understanding: { type: 'string', enum: Object.values(QuestionUnderstanding) },
                feedback: { type: 'string', minLength: 1, description: 'Markdown 格式的判断依据、理解情况及改进思路，不重复标题或统计。' },
                correct_answer: { anyOf: [
                    { type: 'boolean' }, { type: 'string' },
                    { type: 'array', items: { type: 'string' } },
                ], description: '已作答判断题的正确布尔值、单选题的正确选项 ID 或多选题的正确选项 ID 数组。依据不足或简答题时省略。' },
            },
            required: ['question_id', 'understanding', 'feedback'], additionalProperties: false,
        },
    },
    callback: (parameters, runtime) => runtime.questions.RecordAnswerEvaluation(parameters),
};

export const set_evaluation_summary_tool: LLMToolDefine<QuestionRuntime> = {
    tool: {
        name: 'SetEvaluationSummary', group: 'question', description: '记录本次测评的学习建议，不重复逐题反馈和作答数量。',
        input_schema: {
            type: 'object', properties: { summary: { type: 'string' } },
            required: ['summary'], additionalProperties: false,
        },
    },
    callback: (parameters, runtime) => runtime.questions.SetEvaluationSummary(parameters.summary),
};
