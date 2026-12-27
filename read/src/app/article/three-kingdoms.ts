import { ArticleSectionType, type Article } from './article';
import { GenerateUUID } from '../common/uuid';

/** 仅将内置《三国演义》按“第X回”拆分为章节，保留各回标题及原始正文。 */
export function PreprocessThreeKingdoms(article: Article): void {
    const text = article.sections[0].content;
    const headings = Array.from(text.matchAll(/^[\t \u3000]*第[〇零一二三四五六七八九十百千万两\d]+回[^\r\n]*(?:\r?\n|$)/gmu));
    article.sections = headings.map((heading, index) => ({
        id: GenerateUUID('chapter'),
        type: ArticleSectionType.CHAPTER,
        title: heading[0].trim(),
        content: text.slice(heading.index + heading[0].length, headings[index + 1]?.index),
        header: '',
        footer: '',
        other: [],
        decorations: [],
        images: [],
        references: [],
    }));
}
