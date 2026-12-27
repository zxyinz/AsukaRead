import type { ArticleImage, ArticleSection } from '../../article/article';
import { MarkdownParser, type MarkdownElement } from '../../viewer/markdown/markdown';
import { QuestionnaireImageFormat, QuestionnaireQuestionType, type QuestionnaireData, type QuestionnaireQuestion } from './type';

/** 解析图片引用，文章图片按页定位，生成图片仅在当前题目内查找。 */
export function ResolveQuestionImage(reference: string, question: QuestionnaireQuestion,
    sections: readonly ArticleSection[]): ArticleImage | undefined {
    const is_question_image = reference.startsWith('question:');
    const match = /^article:([^/]+)\/([^/]+)$/u.exec(reference);
    if (!is_question_image && !match) { return undefined; }
    let section_id: string | undefined;
    let image_id: string;
    try {
        section_id = match ? decodeURIComponent(match[1]) : undefined;
        image_id = decodeURIComponent(is_question_image ? reference.slice(9) : match![2]);
    } catch {
        return undefined;
    }
    if (is_question_image) {
        const image = question.images?.find(image => image.id === image_id);
        if (!image) { return undefined; }
        const url = image.format === QuestionnaireImageFormat.SVG
            ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image.data)}` : image.data;
        return { id: image.id, alt: image.alt, url };
    }
    return sections.find(section => section.id === section_id)?.images.find(image => image.id === image_id);
}

function ResolveElements(elements: readonly MarkdownElement[], question: QuestionnaireQuestion,
    sections: readonly ArticleSection[], errors: string[]): void {
    for (const element of elements) {
        if (element.type === 'image') {
            const reference = element.attributes.source ?? '';
            const image = ResolveQuestionImage(reference, question, sections);
            if (image?.url) {
                element.attributes.source = image.url;
                element.attributes.alternative ||= image.alt;
            } else {
                errors.push(`${question.id} 的图片引用不可用：${reference}`);
                element.type = 'text';
                element.content = `[${element.attributes.alternative || reference}]`;
                element.attributes = {};
            }
        }
        ResolveElements(element.childs, question, sections, errors);
    }
}

/** 用同一套规则解析题干、选项和反馈里的 Markdown 图片。 */
export function QuestionMarkdown(content: string, question: QuestionnaireQuestion,
    sections: readonly ArticleSection[], errors: string[] = []): MarkdownElement[] {
    const elements = MarkdownParser(content);
    ResolveElements(elements, question, sections, errors);
    return elements;
}

/** 保存前检查题目图片标识和 Markdown 引用，避免选项保存图片副本。 */
export function ValidateQuestionnaireImages(data: QuestionnaireData, sections: readonly ArticleSection[]): string[] {
    const errors: string[] = [];
    for (const question of data.questions) {
        const ids = new Set<string>();
        for (const image of question.images ?? []) {
            if (ids.has(image.id)) { errors.push(`${question.id} 的图片 ID 重复：${image.id}`); }
            ids.add(image.id);
        }
        QuestionMarkdown(question.content ?? '', question, sections, errors);
        if (question.type === QuestionnaireQuestionType.BOOLEAN) {
            QuestionMarkdown(question.true_label ?? '', question, sections, errors);
            QuestionMarkdown(question.false_label ?? '', question, sections, errors);
        }
        const has_options = question.type === QuestionnaireQuestionType.SINGLE_CHOICE
            || question.type === QuestionnaireQuestionType.MULTIPLE_CHOICE;
        if (has_options) {
            for (const option of question.options) {
                QuestionMarkdown(option.label, question, sections, errors);
                QuestionMarkdown(option.description ?? '', question, sections, errors);
            }
        }
    }
    return errors;
}
