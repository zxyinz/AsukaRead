import type { CodeLanguage } from './type';

export const cpp_language: CodeLanguage = {
    id: 'cpp',
    aliases: ['cpp', 'c++', 'cc', 'cxx'],
    rules: [
        { type: 'comment', pattern: /\/\/(?:\\\r?\n|[^\r\n])*/ },
        { type: 'comment', pattern: /\/\*[\s\S]*?(?:\*\/|$)/ },
        { type: 'string', pattern: /(?:\b(?:u8|u|U|L))?R"([^ ()\\\t\r\n]{0,16})\([\s\S]*?(?:\)\1"|$)/ },
        { type: 'string', pattern: /(?:\b(?:u8|u|U|L))?"(?:\\(?:[\s\S]|$)|[^"\\\r\n])*(?:"|(?=\r?\n)|$)/ },
        { type: 'string', pattern: /(?:\b(?:u8|u|U|L))?'(?:\\(?:[\s\S]|$)|[^'\\\r\n])*(?:'|(?=\r?\n)|$)/ },
        { type: 'preprocessor', pattern: /^[\t ]*#[\t ]*[A-Za-z_]+(?:\\\r?\n|[^\r\n])*/m },
        { type: 'keyword', pattern: /\b(?:alignas|alignof|and|and_eq|asm|auto|bitand|bitor|break|case|catch|class|compl|concept|const|consteval|constexpr|constinit|const_cast|continue|co_await|co_return|co_yield|decltype|default|delete|do|dynamic_cast|else|enum|explicit|export|extern|false|final|for|friend|goto|if|inline|mutable|namespace|new|noexcept|not|not_eq|nullptr|operator|or|or_eq|override|private|protected|public|register|reinterpret_cast|requires|return|sizeof|static|static_assert|static_cast|struct|switch|template|this|thread_local|throw|true|try|typedef|typeid|typename|union|using|virtual|volatile|while|xor|xor_eq)\b/ },
        { type: 'type', pattern: /\b(?:bool|char|char8_t|char16_t|char32_t|double|float|int|long|short|signed|unsigned|void|wchar_t|size_t|ptrdiff_t|u?int(?:8|16|32|64)_t|string|string_view|vector|array|map|set|optional|unique_ptr|shared_ptr)\b/ },
        { type: 'number', pattern: /\b(?:0[xX][\da-fA-F](?:[\da-fA-F'])*(?:\.[\da-fA-F']*)?(?:[pP][+-]?[\d']+)?|0[bB][01][01']*|\d[\d']*(?:\.[\d']*)?(?:[eE][+-]?[\d']+)?)(?:[uUlLfF]+)?\b|\.\d[\d']*(?:[eE][+-]?[\d']+)?[fFlL]?\b/ },
        { type: 'function', pattern: /\b[A-Za-z_]\w*(?=[\t ]*\()/ },
        { type: 'operator', pattern: /<=>|<<=|>>=|->\*|\.\*|\+\+|--|&&|\|\||<<|>>|<=|>=|==|!=|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|->|::|[+\-*\/%=&|^!~<>?:]/ },
        { type: 'punctuation', pattern: /[{}\[\]();,.]/ },
    ],
};
