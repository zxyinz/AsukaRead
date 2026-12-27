import type { LLMTool } from '../tool/llm-tool';
import type { LLMMessage } from './message';
import type { LLMToolChoice } from './request-option';

export interface LLMRequest {
  input: readonly LLMMessage[];
  instructions?: string;
  max_output_tokens?: number;
  include_thinking?: boolean;
  tools?: readonly LLMTool[];
  tool_choice?: LLMToolChoice;
}
