import { EncodeImage } from '../annotation/images';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder } from '../common/status';
import type { LLMToolDefine } from '../generation/tool/llm-tool';
import { ResolveQuestionImage } from './questionnaire/images';
import type { QuestionnaireData } from './questionnaire/type';
import { PluginName } from './type';
import type { PluginRuntime } from './write-data.tool';

export const read_question_image_tool: LLMToolDefine<PluginRuntime> = {
    tool: {
        name: 'ReadQuestionImage', group: 'plugin', description: '查看已保存题目中引用的文章图片或题目生成图片，返回实际图像。',
        input_schema: {
            type: 'object', properties: {
                id: { type: 'integer', minimum: 1 },
                question_id: { type: 'string', minLength: 1 },
                reference: { type: 'string', description: 'Markdown 图片目标，如 article:page-3/image-1 或 question:diagram-1。' },
            },
            required: ['id', 'question_id', 'reference'], additionalProperties: false,
        },
    },
    callback: async (parameters, runtime, context) => {
        if (runtime.task_id !== undefined && parameters.id !== runtime.task_id) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, '只能查看当前任务的题目图片。');
        }
        const task = runtime.articles.annotation_data().get(runtime.article_id)?.tasks[parameters.id];
        if (task?.plugin_name !== PluginName.QUESTIONNAIRE) {
            return ErrorStatusBuilder(StatusCode.NOT_FOUND, '问卷任务不存在。');
        }
        const data = task.data as QuestionnaireData | undefined;
        const question = data?.questions.find(question => question.id === parameters.question_id);
        const article = runtime.articles.articles().find(article => article.id === runtime.article_id);
        if (!question || !article) { return ErrorStatusBuilder(StatusCode.NOT_FOUND, '题目或文章不存在。'); }
        const image = ResolveQuestionImage(parameters.reference, question, article.sections);
        if (!image?.url) { return ErrorStatusBuilder(StatusCode.NOT_FOUND, '题目图片引用不可用。'); }
        const encoded = await EncodeImage(image, context.signal);
        if (!encoded.ok) { return ErrorStatusBuilder(StatusCode.INTERNAL, encoded.error); }
        return { ...SuccessStatusBuilder({ question_id: question.id, reference: parameters.reference, alt: image.alt }),
            content: [{ type: 'input_image', image_url: encoded.value, detail: 'high' }] };
    },
};
