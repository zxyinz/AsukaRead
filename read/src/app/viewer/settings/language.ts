import { signal } from '@angular/core';

type OutputLanguage = 'zh-CN' | 'en' | 'ja';

// The output language applies across providers and independently configured models.
const language = signal<OutputLanguage>('zh-CN');
export const output_language = language.asReadonly();

export function SetOutputLanguage(value: string): void {
  if (value !== 'zh-CN' && value !== 'en' && value !== 'ja') {
    return;
  }
  language.set(value);
}

export function WithOutputLanguage(instructions?: string): string {
  const name = { 'zh-CN': 'Simplified Chinese', en: 'English', ja: 'Japanese' }[output_language()];
  const rule = `Write all generated prose in ${name}, including summaries, annotations and free-text values in JSON and tool arguments, regardless of the input language. Preserve the required output format, keys, enum values, identifiers, code, proper names and verbatim source text.`;
  return instructions ? `${instructions}\n\n${rule}` : rule;
}
