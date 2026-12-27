import { Failure, Success, type Result } from '../../common/result';
import type { LLMFunctionCall } from '../interface/tool-call';
import { LLMToolExecutionStatus, type LLMToolCall, type LLMToolResult } from '../tool/llm-tool';

/** 在运行本轮任何工具之前，检查整批调用的标识。 */
export function ReadToolCalls(
  calls: readonly LLMFunctionCall[],
  used_ids: Set<unknown>,
): Result<LLMToolCall[]> {
  const parsed: LLMToolCall[] = [];
  for (const call of calls) {
    if (!call.id.trim() || !call.name.trim() || used_ids.has(call.id)) {
      return Failure('Assistant tool calls require distinct identities and tool names.');
    }
    used_ids.add(call.id);
    let parameters: unknown;
    try {
      parameters = JSON.parse(call.arguments);
    } catch {
      // 把原文交给工具的参数校验，模型可以在下一轮修正。
      parameters = call.arguments;
    }
    parsed.push({ id: call.id, name: call.name, parameters });
  }
  return Success(parsed);
}

export function ToolOutput(result: LLMToolResult): Result<string> {
  if (result.status !== LLMToolExecutionStatus.COMPLETED) {
    return Success(`${result.result.code}: ${result.result.message}`);
  }
  const data = result.result.data;
  if (typeof data === 'string') {
    return Success(data);
  }
  try {
    return Success(JSON.stringify(data ?? null));
  } catch {
    return Failure(`The result of ${result.name} cannot be encoded as JSON.`);
  }
}
