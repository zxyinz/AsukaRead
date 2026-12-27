import type { LLMRequest } from '../../../generation/interface/request';
import type { LLMResponse } from '../../../generation/interface/response';
import type { LLMToolCall, LLMToolResult } from '../../../generation/tool/llm-tool';
import type { AgentType } from '../../../generation/agent/agent-type';

export enum AgentDebugStatus {
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum DebugRecordKind {
  MODEL = 'model',
  TOOL = 'tool',
}

interface AgentDebugEntry {
  id: string;
  status: AgentDebugStatus;
  started_at: number;
  completed_at?: number;
  error?: string;
}

export interface AgentDebugModel extends AgentDebugEntry {
  kind: DebugRecordKind.MODEL;
  request: LLMRequest;
  response?: LLMResponse;
  text: string;
}

export interface AgentDebugTool extends AgentDebugEntry {
  kind: DebugRecordKind.TOOL;
  call: LLMToolCall;
  result?: LLMToolResult;
}

export type AgentDebugRecord = AgentDebugModel | AgentDebugTool;

export interface AgentDebugScope {
  process_name: string;
  batch_number: number;
  batch_count: number;
  attempt: number;
}

export interface AgentDebugRun extends AgentDebugEntry {
  scope?: AgentDebugScope;
  conversation_id: string;
  agent_type?: AgentType;
  parent_conversation_id?: string;
  message_index: number;
  input: string;
  input_index: number;
  model_calls: number;
  tool_calls: number;
  document_id?: string;
  document_name?: string;
  label: string;
  model: string;
  records: readonly AgentDebugRecord[];
}
