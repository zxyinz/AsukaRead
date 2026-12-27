import type { Result } from '../../common/result';
import type { LLMMessage } from './message';
import type { LLMFunctionCall } from './tool-call';
import type { LLMUsage } from './usage';

export enum LLMResponseStatus {
  COMPLETED = 'completed',
  INCOMPLETE = 'incomplete',
}

export interface LLMResponse {
  text: string;
  thinking?: string;
  status: LLMResponseStatus;
  refusal?: string;
  incomplete_reason?: string;
  tool_calls?: LLMFunctionCall[];
  // 工具调用期间需要原样回传服务商的签名和推理状态。
  output: LLMMessage[];
  usage?: LLMUsage;
}

export type TextDeltaHandler = (delta: string) => Result<void>;
