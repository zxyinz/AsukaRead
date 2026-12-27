import type { Result } from '../../common/result';
import type { LLMMessage } from '../interface/message';
import type { LLMRequest } from '../interface/request';
import type { LLMResponse } from '../interface/response';
import type { LLMToolCall, LLMToolResult } from '../tool/llm-tool';

export enum AgentType {
  COORDINATOR = 'coordinator',
  WORKER = 'worker',
}

export enum AgentStatus {
  IDLE = 'idle',
  RUNNING = 'running',
}

export enum StreamEventType {
  REQUEST_CREATED = 'request_created',
  INPUT_MESSAGES = 'input_messages',
  CAPABILITIES = 'capabilities',
  TEXT = 'text',
  MESSAGE = 'message',
  TOOL_STARTED = 'tool_started',
  TOOL_FINISHED = 'tool_finished',
}

export interface AgentCapability {
  name: string;
  description: string;
}

export type StreamEvent =
  | { type: StreamEventType.REQUEST_CREATED; run_id: string }
  | { type: StreamEventType.INPUT_MESSAGES; request: LLMRequest }
  | { type: StreamEventType.CAPABILITIES; tools: AgentCapability[]; skills: AgentCapability[] }
  | { type: StreamEventType.TEXT; text: string }
  | { type: StreamEventType.MESSAGE; response: LLMResponse }
  | { type: StreamEventType.TOOL_STARTED; call: LLMToolCall }
  | { type: StreamEventType.TOOL_FINISHED; result: LLMToolResult };

export interface AgentForkOptions {
  copy_tools?: boolean;
  copy_skills?: boolean;
  copy_messages?: boolean;
}

export interface AgentRunOptions {
  message?: LLMMessage;
  instructions?: string;
  signal?: AbortSignal;
  deadline?: number;
  stream_text?: boolean;
  on_event?: (event: StreamEvent) => Result<void>;
}
