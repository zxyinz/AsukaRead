import type { CodeLanguage } from './type';

export const markdown_language: CodeLanguage = {
    id: 'markdown',
    aliases: ['markdown', 'md'],
    rules: [
        { type: 'comment', pattern: /<!--[\s\S]*?(?:-->|$)/ },
        { type: 'string', pattern: /^[\t ]{0,3}(`{3,})[^\r\n]*(?:\r?\n|$)[\s\S]*?(?:^[\t ]{0,3}\1`*[\t ]*(?=\r?$)|(?![\s\S]))/m },
        { type: 'string', pattern: /^[\t ]{0,3}(~{3,})[^\r\n]*(?:\r?\n|$)[\s\S]*?(?:^[\t ]{0,3}\1~*[\t ]*(?=\r?$)|(?![\s\S]))/m },
        { type: 'heading', pattern: /^[\t ]{0,3}#{1,6}(?:[\t ]+[^\r\n]*|(?=\r?$))/m },
        { type: 'heading', pattern: /^[^\r\n]+\r?\n[\t ]{0,3}(?:={3,}|-{3,})[\t ]*(?=\r?$)/m },
        { type: 'string', pattern: /``(?:[^`\r\n]|`(?!`))*``|`[^`\r\n]*`/ },
        { type: 'link', pattern: /!?\[(?:\\[^\r\n]|[^\]\\\r\n])*\]\((?:\\[^\r\n]|[^)\\\r\n])*\)/ },
        { type: 'link', pattern: /!?\[[^\]\r\n]+\]\[[^\]\r\n]*\]|<https?:\/\/[^>\r\n]+>/ },
        { type: 'link', pattern: /^[\t ]{0,3}\[[^\]\r\n]+\]:[\t ]+[^\r\n]+/m },
        { type: 'punctuation', pattern: /^[\t ]{0,3}(?:\*(?:[\t ]*\*){2,}|-(?:[\t ]*-){2,}|_(?:[\t ]*_){2,})[\t ]*(?=\r?$)/m },
        { type: 'emphasis', pattern: /\*\*(?:\\[^\r\n]|[^*\\\r\n]|\*(?!\*))+\*\*|__(?:\\[^\r\n]|[^_\\\r\n]|_(?!_))+__|~~(?:\\[^\r\n]|[^~\\\r\n]|~(?!~))+~~|\*(?:\\[^\r\n]|[^*\\\r\n])+\*|_(?:\\[^\r\n]|[^_\\\r\n])+_/ },
        { type: 'punctuation', pattern: /^[\t ]*(?:[-+*]|\d+[.)])[\t ]+|^[\t ]*>[\t ]?/m },
    ],
};
