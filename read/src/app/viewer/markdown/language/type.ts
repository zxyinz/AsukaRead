export type CodeTokenType = 'plain' | 'comment' | 'keyword' | 'type' | 'string' | 'number' | 'operator' | 'punctuation' | 'function' | 'property' | 'preprocessor' | 'heading' | 'emphasis' | 'link';

export interface CodeHighlightToken {
    type: CodeTokenType;
    content: string;
}

export interface CodeHighlightRule {
    type: CodeTokenType;
    pattern: RegExp;
}

export interface CodeLanguage {
    id: string;
    aliases: readonly string[];
    rules: readonly CodeHighlightRule[];
}
