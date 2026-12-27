import type { LLMProvider } from '../../server/llm/provider';
import type { Result } from '../../common/result';
import type { LLMChoiceRequest } from './decision';
import type { LLMRequest } from './request';
import type { LLMReasoning } from './request-option';
import type { LLMResponse, TextDeltaHandler } from './response';
import type { LLMModel } from './usage';

export interface LLMConfig {
  provider?: LLMProvider;
  api_key: string;
  model: string;
  base_url?: string;
  debug_mode?: boolean;
  reasoning?: LLMReasoning;
}

export interface LLMRoleConfig {
  coordinator: LLMConfig;
  worker: LLMConfig;
}

export interface LLMApi {
  ListModel(signal?: AbortSignal): Promise<Result<LLMModel[]>>;
  Decide(request: LLMChoiceRequest, signal?: AbortSignal): Promise<Result<Record<string, string>>>;
  Generate(
    request: LLMRequest,
    signal?: AbortSignal,
    on_text_delta?: TextDeltaHandler,
  ): Promise<Result<LLMResponse>>;
}
