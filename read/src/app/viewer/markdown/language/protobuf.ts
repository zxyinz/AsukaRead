import type { CodeLanguage } from './type';

export const protobuf_language: CodeLanguage = {
    id: 'protobuf',
    aliases: ['protobuf', 'proto', 'protpbuf'],
    rules: [
        { type: 'comment', pattern: /\/\/[^\r\n]*/ },
        { type: 'comment', pattern: /\/\*[\s\S]*?(?:\*\/|$)/ },
        { type: 'string', pattern: /"(?:\\(?:[\s\S]|$)|[^"\\\r\n])*(?:"|(?=\r?\n)|$)/ },
        { type: 'string', pattern: /'(?:\\(?:[\s\S]|$)|[^'\\\r\n])*(?:'|(?=\r?\n)|$)/ },
        { type: 'keyword', pattern: /\b(?:syntax|edition|import|weak|public|package|option|message|enum|service|rpc|returns|stream|oneof|map|optional|required|repeated|reserved|extensions|extend|group|to|max|true|false)\b/ },
        { type: 'type', pattern: /\b(?:double|float|int32|int64|uint32|uint64|sint32|sint64|fixed32|fixed64|sfixed32|sfixed64|bool|string|bytes)\b/ },
        { type: 'number', pattern: /-?\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)\b|\.\d+(?:[eE][+-]?\d+)?\b/ },
        { type: 'function', pattern: /\b[A-Za-z_]\w*(?=[\t ]*\()/ },
        { type: 'operator', pattern: /[=+\-<>]/ },
        { type: 'punctuation', pattern: /[{}\[\]();,.:]/ },
    ],
};
