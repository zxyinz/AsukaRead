import type { Article } from './article';
import { GetParagraphs } from '../annotation/location';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder, type Status } from '../common/status';
import type { LLMToolDefine } from '../generation/tool/llm-tool';

export interface ArticleSummaryResult {
    article_id: string;
    name: string;
    format: Article['format'];
    chapter_count: number;
    chapters: { chapter_id: number; title: string; paragraph_count: number }[];
}

export interface ArticleChapterContent {
    chapter_id: number;
    title: string;
    paragraphs: { chapter_id: number; paragraph_id: number; content: string }[];
}

export interface ArticleReadRuntime {
    reader: ArticleReadSession;
}

export const article_tools: LLMToolDefine<ArticleReadRuntime>[] = [
    {
        tool: {
            name: 'ArticleSummary', group: 'article',
            description: '读取当前文章的信息和章节目录。',
            input_schema: { type: 'object', properties: {}, additionalProperties: false },
        },
        callback: (_parameters, runtime) => SuccessStatusBuilder(runtime.reader.ArticleSummary()),
    },
    {
        tool: {
            name: 'ReadContent', group: 'article',
            description: '读取指定章节的正文及段落坐标。',
            input_schema: { type: 'object', properties: {
                chapter_id: { type: 'integer', minimum: 1, description: '目录中的章节编号，对应批注坐标的 section_id。' },
            }, required: ['chapter_id'], additionalProperties: false },
        },
        callback: (parameters, runtime) => runtime.reader.ReadContent(parameters.chapter_id),
    },
];

/** 使用与批注一致的章节和段落编号读取正文。 */
export class ArticleReadSession {
    constructor(protected readonly article: Article) {}

    ArticleSummary(): ArticleSummaryResult {
        return { article_id: this.article.id, name: this.article.name, format: this.article.format,
            chapter_count: this.article.sections.length,
            chapters: this.article.sections.map((section, index) => ({ chapter_id: index + 1,
                title: section.title ?? '', paragraph_count: GetParagraphs(section).length })) };
    }

    ReadContent(chapter_id: number): Status<ArticleChapterContent> {
        const section = this.article.sections[chapter_id - 1];
        if (!section) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, 'ReadContent requires an existing chapter_id from ArticleSummary.');
        }
        return SuccessStatusBuilder({ chapter_id, title: section.title ?? '', paragraphs: GetParagraphs(section).map(paragraph => ({
            chapter_id, paragraph_id: paragraph.paragraph_id, content: section.content.slice(paragraph.start, paragraph.end),
        })) });
    }
}
