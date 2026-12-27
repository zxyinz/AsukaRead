import type { CodeLanguage } from './type';

export const json_language: CodeLanguage = {
    id: 'json',
    aliases: ['json'],
    rules: [
        { type: 'property', pattern: /"(?:\\[\s\S]|[^"\\\r\n])*"(?=[\t \r\n]*:)/ },
        { type: 'string', pattern: /"(?:\\(?:[\s\S]|$)|[^"\\\r\n])*(?:"|(?=\r?\n)|$)/ },
        { type: 'keyword', pattern: /\b(?:true|false|null)\b/ },
        { type: 'number', pattern: /-?\b(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?\b/ },
        { type: 'punctuation', pattern: /[{}\[\]:,]/ },
    ],
};
