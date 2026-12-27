import type { CodeLanguage } from './type';

export const typescript_language: CodeLanguage = {
    id: 'typescript',
    aliases: ['typescript', 'ts'],
    rules: [
        { type: 'comment', pattern: /\/\/[^\r\n]*/ },
        { type: 'comment', pattern: /\/\*[\s\S]*?(?:\*\/|$)/ },
        { type: 'string', pattern: /`(?:\\(?:[\s\S]|$)|[^`\\])*(?:`|$)/ },
        { type: 'string', pattern: /"(?:\\(?:[\s\S]|$)|[^"\\\r\n])*(?:"|(?=\r?\n)|$)/ },
        { type: 'string', pattern: /'(?:\\(?:[\s\S]|$)|[^'\\\r\n])*(?:'|(?=\r?\n)|$)/ },
        { type: 'keyword', pattern: /\b(?:abstract|accessor|as|asserts|async|await|break|case|catch|class|const|constructor|continue|debugger|declare|default|delete|do|else|enum|export|extends|false|finally|for|from|function|get|if|implements|import|in|infer|instanceof|interface|is|keyof|let|namespace|new|null|of|override|private|protected|public|readonly|require|return|satisfies|set|static|super|switch|this|throw|true|try|type|typeof|undefined|using|var|while|with|yield)\b/ },
        { type: 'type', pattern: /\b(?:any|bigint|boolean|never|number|object|string|symbol|unknown|void|Array|Promise|Record|Partial|Required|Readonly|Pick|Omit|Map|Set|Date|RegExp|Error)\b/ },
        { type: 'number', pattern: /\b(?:0[xX][\da-fA-F][\da-fA-F_]*|0[bB][01][01_]*|0[oO][0-7][0-7_]*|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?[\d_]+)?)n?\b|\.\d[\d_]*(?:[eE][+-]?[\d_]+)?\b/ },
        { type: 'property', pattern: /@[A-Za-z_$][\w$]*/ },
        { type: 'property', pattern: /\b[A-Za-z_$][\w$]*(?=[\t ]*:(?!:))/ },
        { type: 'function', pattern: /\b[A-Za-z_$][\w$]*(?=[\t ]*\()/ },
        { type: 'operator', pattern: />>>=|\*\*=|===|!==|>>>|&&=|\|\|=|\?\?=|<<=|>>=|=>|\?\.|\?\?|\*\*|\+\+|--|&&|\|\||<<|>>|<=|>=|==|!=|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|[+\-*\/%=&|^!~<>?:]/ },
        { type: 'punctuation', pattern: /[{}\[\]();,.]/ },
    ],
};
