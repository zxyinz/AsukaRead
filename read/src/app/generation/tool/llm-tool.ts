import type { Status } from '../../common/status';
import type { LLMInputContent } from '../interface/content';

export interface LLMToolResponse<T = unknown> extends Status<T> {
  /** 工具返回的图片等内容，在工具结果之后送给模型。 */
  content?: readonly LLMInputContent[];
}

export interface LLMToolExecutionContext {
  agent_id: string;
  run_id: string;
  signal?: AbortSignal;
  /** 截止时间使用 Unix 毫秒。 */
  deadline?: number;
}

export interface LLMToolCallContext extends Readonly<LLMToolExecutionContext> {
  readonly call_id: string;
  readonly signal: AbortSignal;
}

export interface LLMTool {
  name: string;
  description: string;

  input_schema: Record<string, unknown>;
  output_schema?: Record<string, unknown>;

  group: string;
}

export type LLMToolCallFunc<
  TRuntime = unknown,
  TContext extends LLMToolCallContext = LLMToolCallContext,
> = (
  parameter: any,
  runtime: TRuntime,
  context: TContext,
) => LLMToolResponse | Promise<LLMToolResponse>;

export interface LLMToolDefine<
  TRuntime = unknown,
  TContext extends LLMToolCallContext = LLMToolCallContext,
> {
  tool: LLMTool;
  callback: LLMToolCallFunc<TRuntime, TContext>;
}

export interface LLMToolCall {
  id: string;
  name: string;
  parameters: unknown;
}

export enum LLMToolExecutionStatus {
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  TIMED_OUT = 'timed_out',
}

export interface LLMToolResult {
  call_id: string;
  name: string;
  agent_id: string;
  run_id: string;
  status: LLMToolExecutionStatus;
  result: LLMToolResponse;
  started_at: number;
  completed_at: number;
}
