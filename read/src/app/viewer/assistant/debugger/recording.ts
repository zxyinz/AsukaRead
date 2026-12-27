import { GenerateUUID } from '../../../common/uuid';
import { StreamEventType, type StreamEvent } from '../../../generation/agent/agent-type';
import {
  LLMToolExecutionStatus,
  type LLMToolResult,
} from '../../../generation/tool/llm-tool';
import { LLMResponseStatus } from '../../../generation/interface/response';
import {
  AgentDebugStatus,
  DebugRecordKind,
  type AgentDebugModel,
  type AgentDebugRun,
  type AgentDebugTool,
} from './type';

/** 工具参数和输出可能是嵌套的 JSON 文本，记录前一并隐藏密钥和服务商签名。 */
function Redact(key: string, value: unknown, api_key: string): unknown {
  if (
    /^(?:api_key|authorization|encrypted_content)$/iu.test(key)
  ) {
    return '[redacted]';
  }
  if (typeof value !== 'string') {
    return value;
  }
  const text = api_key ? value.replaceAll(api_key, '[redacted]') : value;
  if (!/^\s*[\[{]/u.test(text)) {
    return text;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  const redacted = JSON.stringify(parsed, (name, item) => Redact(name, item, api_key));
  return redacted === JSON.stringify(parsed) ? text : redacted;
}

export function DebugSnapshot<T>(value: T, api_key: string): T {
  return JSON.parse(JSON.stringify(value, (key, item) => Redact(key, item, api_key)));
}

function FinishTool(run: AgentDebugRun, result: LLMToolResult): void {
  const record = run.records.find(
    (item): item is AgentDebugTool =>
      item.kind === DebugRecordKind.TOOL && item.call.id === result.call_id,
  );
  if (!record) {
    return;
  }
  const is_success = result.status === LLMToolExecutionStatus.COMPLETED;
  record.result = result;
  record.status = is_success
    ? AgentDebugStatus.COMPLETED
    : result.status === LLMToolExecutionStatus.CANCELLED
      ? AgentDebugStatus.CANCELLED
      : AgentDebugStatus.FAILED;
  record.completed_at = result.completed_at;
  if (!is_success) {
    record.error = result.result.message;
  }
}

export function RecordEvent(run: AgentDebugRun, event: StreamEvent): void {
  const model = run.records.at(-1) as AgentDebugModel;
  switch (event.type) {
    case StreamEventType.INPUT_MESSAGES:
      run.model_calls++;
      run.records = [
        ...run.records,
        {
          id: GenerateUUID('model'),
          kind: DebugRecordKind.MODEL,
          started_at: Date.now(),
          status: AgentDebugStatus.RUNNING,
          request: event.request,
          text: '',
        },
      ];
      break;
    case StreamEventType.TEXT:
      model.text += event.text;
      break;
    case StreamEventType.MESSAGE:
      model.response = event.response;
      model.text = event.response.text || model.text;
      model.status =
        event.response.refusal || event.response.status !== LLMResponseStatus.COMPLETED
          ? AgentDebugStatus.FAILED
          : AgentDebugStatus.COMPLETED;
      model.completed_at = Date.now();
      break;
    case StreamEventType.TOOL_STARTED: {
      const id = GenerateUUID('tool');
      run.tool_calls++;
      run.records = [
        ...run.records,
        {
          id,
          kind: DebugRecordKind.TOOL,
          started_at: Date.now(),
          status: AgentDebugStatus.RUNNING,
          call: event.call,
        },
      ];
      break;
    }
    case StreamEventType.TOOL_FINISHED:
      FinishTool(run, event.result);
      break;
  }
}
