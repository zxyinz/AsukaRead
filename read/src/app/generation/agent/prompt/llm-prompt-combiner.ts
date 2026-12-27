export class LLMPromptCombiner {
  /** 按顺序组合提示词，并替换模板中的指定参数。 */
  static Compose(parts: readonly string[], values: Record<string, string> = {}): string {
    const prompt = [...new Set(parts)].join('\n\n');
    return prompt.replace(/\{\{(\w+)\}\}/gu, (token, key: string) =>
      Object.hasOwn(values, key) ? values[key] : token,
    );
  }
}
