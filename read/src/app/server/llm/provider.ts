import type { LLMConfig } from '../../generation/interface/provider';

export enum LLMProvider {
  GPT = 'gpt',
  LOCAL = 'local',
}

const provider_settings = {
  [LLMProvider.LOCAL]: {
    id: LLMProvider.LOCAL,
    name: 'Local',
    base_url: 'http://localhost:1234/v1',
    model: '',
  },
  [LLMProvider.GPT]: {
    id: LLMProvider.GPT,
    name: 'OpenAI',
    base_url: 'https://api.openai.com/v1',
    model: 'gpt-6-sol',
  },
};

export const llm_providers = Object.values(provider_settings);

export function LLMProviderFor(config: LLMConfig) {
  return provider_settings[config.provider ?? LLMProvider.LOCAL];
}

export function IsLLMConfigured(config: LLMConfig): boolean {
  const provider = LLMProviderFor(config);
  return (
    !!provider && (provider.id === LLMProvider.LOCAL || (!!config.model.trim() && !!config.api_key))
  );
}
