import type { CodeLanguage } from './type';

export const python_language: CodeLanguage = {
    id: 'python',
    aliases: ['python', 'py'],
    rules: [
        { type: 'comment', pattern: /#[^\r\n]*/ },
        { type: 'string', pattern: /(?:\b(?:[rR][fFbB]?|[fFbB][rR]?|[uU]))?"""(?:\\(?:[\s\S]|$)|(?!""")[^\\])*(?:"""|$)/ },
        { type: 'string', pattern: /(?:\b(?:[rR][fFbB]?|[fFbB][rR]?|[uU]))?'''(?:\\(?:[\s\S]|$)|(?!''')[^\\])*(?:'''|$)/ },
        { type: 'string', pattern: /(?:\b(?:[rR][fFbB]?|[fFbB][rR]?|[uU]))?"(?:\\(?:[\s\S]|$)|[^"\\\r\n])*(?:"|(?=\r?\n)|$)/ },
        { type: 'string', pattern: /(?:\b(?:[rR][fFbB]?|[fFbB][rR]?|[uU]))?'(?:\\(?:[\s\S]|$)|[^'\\\r\n])*(?:'|(?=\r?\n)|$)/ },
        { type: 'keyword', pattern: /\b(?:False|None|True|and|as|assert|async|await|break|case|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|match|nonlocal|not|or|pass|raise|return|try|type|while|with|yield)\b/ },
        { type: 'type', pattern: /\b(?:bool|bytearray|bytes|complex|dict|float|frozenset|int|list|object|range|set|str|tuple|Exception|BaseException)\b/ },
        { type: 'number', pattern: /\b(?:0[xX][\da-fA-F][\da-fA-F_]*|0[bB][01][01_]*|0[oO][0-7][0-7_]*|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?[\d_]+)?)[jJ]?\b|\.\d[\d_]*(?:[eE][+-]?[\d_]+)?[jJ]?\b/ },
        { type: 'function', pattern: /@[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/ },
        { type: 'function', pattern: /\b[A-Za-z_]\w*(?=[\t ]*\()/ },
        { type: 'operator', pattern: /\*\*=|\/\/=|<<=|>>=|:=|->|\*\*|\/\/|<<|>>|<=|>=|==|!=|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|[+\-*\/%=&|^~<>:]/ },
        { type: 'punctuation', pattern: /[{}\[\]();,.]/ },
    ],
};
