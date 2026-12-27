import { cpp_language } from './cpp';
import { json_language } from './json';
import { markdown_language } from './markdown';
import { protobuf_language } from './protobuf';
import { python_language } from './python';
import { typescript_language } from './typescript';
import type { CodeLanguage } from './type';

export const code_languages: readonly CodeLanguage[] = [cpp_language, typescript_language, json_language, python_language, markdown_language, protobuf_language];

const languages = new Map<string, CodeLanguage>();
for (const language of code_languages) {
    languages.set(language.id, language);
    for (const alias of language.aliases) {
        languages.set(alias, language);
    }
}

export function ResolveCodeLanguage(label?: string): CodeLanguage | undefined {
    const name = label?.trim().toLowerCase().split(/\s+/, 1)[0];
    return name ? languages.get(name) : undefined;
}
