import { ResolveCodeLanguage } from './language/registry';
import type { CodeHighlightRule, CodeHighlightToken, CodeTokenType } from './language/type';

function AppendToken(tokens: CodeHighlightToken[], type: CodeTokenType, content: string): void {
    const previous = tokens[tokens.length - 1];
    if (type === 'plain' && previous?.type === 'plain') {
        previous.content += content;
    } else {
        tokens.push({ type, content });
    }
}

/** Tokenizes source as text, without generating or interpreting HTML. */
export function HighlightCode(source: string, language?: string): CodeHighlightToken[] {
    if (!source) {
        return [];
    }

    const definition = ResolveCodeLanguage(language);
    if (!definition) {
        return [{ type: 'plain', content: source }];
    }

    // Each scan owns its regex state so repeated calls cannot affect one another.
    const rules: CodeHighlightRule[] = [];
    for (const rule of definition.rules) {
        rules.push({ type: rule.type, pattern: new RegExp(rule.pattern.source, rule.pattern.flags.replace(/[gy]/g, '') + 'y') });
    }

    const tokens: CodeHighlightToken[] = [];
    let cursor = 0;
    while (cursor < source.length) {
        let matched = false;
        for (const rule of rules) {
            rule.pattern.lastIndex = cursor;
            const match = rule.pattern.exec(source);
            if (!match?.[0]) {
                continue;
            }

            AppendToken(tokens, rule.type, match[0]);
            cursor += match[0].length;
            matched = true;
            break;
        }

        if (!matched) {
            AppendToken(tokens, 'plain', source[cursor]);
            cursor++;
        }
    }

    return tokens;
}
