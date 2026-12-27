import type { CodeTokenType } from './language/type';

export class MarkdownTheme {
    color = '#394150';
    heading_color = '#172033';
    highlight_color = '#854d0e';
    highlight_background = '#fef9c3';
    link_color = '#2563eb';
    inline_code_color = '#991b1b';
    inline_code_background = '#fee2e2';
    code_color = '#475569';
    code_background = '#fafafa';
    code_token_colors: Partial<Record<CodeTokenType, string>> = {
        comment: '#6b7280',
        keyword: '#7c3aed',
        type: '#0f766e',
        string: '#15803d',
        number: '#b45309',
        operator: '#475569',
        punctuation: '#64748b',
        function: '#2563eb',
        property: '#0369a1',
        preprocessor: '#9333ea',
        heading: '#172033',
        emphasis: '#7c3aed',
        link: '#2563eb',
    };
    code_font_family = "'SFMono-Regular', 'SF Mono', 'Cascadia Mono', 'Noto Sans Mono', 'Roboto Mono', ui-monospace, Menlo, Monaco, Consolas, monospace";
    quote_border_color = '#22a85a';
    table_border_color = '#d8dde8';
    divider_color = '#d8dde8';

    constructor(values: Partial<MarkdownTheme> = {}) {
        Object.assign(this, values);
    }

    GetCodeTokenColor(type: CodeTokenType): string {
        return this.code_token_colors[type] ?? this.code_color;
    }
}
