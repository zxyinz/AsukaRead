import { ErrorStatusBuilder, StatusCode } from '../../common/status';
import { ValidateSchema } from './llm-tool-schema';
import {
  LLMToolExecutionStatus,
  type LLMToolCall,
  type LLMToolCallContext,
  type LLMToolDefine,
  type LLMToolExecutionContext,
  type LLMToolResult,
  type LLMToolResponse,
} from './llm-tool';

export class ToolExecution {
  private readonly started_at = Date.now();
  private readonly controller = new AbortController();
  private readonly context: LLMToolCallContext;
  private readonly parent_signal?: AbortSignal;

  private resolve_interruption!: (result: LLMToolResult) => void;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly call: LLMToolCall,
    context: LLMToolExecutionContext,
  ) {
    this.context = { ...context, call_id: call.id, signal: this.controller.signal };
    this.parent_signal = context.signal;
    this.Cancel = this.Cancel.bind(this);
    this.CheckDeadline = this.CheckDeadline.bind(this);
  }

  private Finish(status: LLMToolExecutionStatus, result: LLMToolResponse): LLMToolResult {
    return {
      call_id: this.call.id,
      name: this.call.name,
      agent_id: this.context.agent_id,
      run_id: this.context.run_id,
      status,
      result,
      started_at: this.started_at,
      completed_at: Date.now(),
    };
  }

  private Cancel(): void {
    const has_expired = this.context.deadline !== undefined && this.context.deadline <= Date.now();
    this.controller.abort();
    this.resolve_interruption(
      has_expired
        ? this.Finish(
            LLMToolExecutionStatus.TIMED_OUT,
            ErrorStatusBuilder(StatusCode.TIMEOUT, 'The tool call exceeded its deadline.'),
          )
        : this.Finish(
            LLMToolExecutionStatus.CANCELLED,
            ErrorStatusBuilder(StatusCode.INTERNAL, 'The tool call was cancelled.'),
          ),
    );
  }

  private CheckDeadline(): void {
    if (this.context.deadline === undefined) {
      return;
    }
    const remaining = this.context.deadline - Date.now();
    if (remaining <= 0) {
      this.Cancel();
    } else {
      this.timer = setTimeout(this.CheckDeadline, Math.min(remaining, 2147483647));
    }
  }

  private async Invoke<T>(definition: LLMToolDefine<T>, runtime: T): Promise<LLMToolResult> {
    const result = await definition.callback(this.call.parameters, runtime, this.context);
    if (result.code !== StatusCode.SUCCESS) {
      return this.Finish(LLMToolExecutionStatus.FAILED, result);
    }
    if (definition.tool.output_schema) {
      const errors = ValidateSchema(definition.tool.output_schema, result.data, 'result');
      if (errors.length) {
        return this.Finish(
          LLMToolExecutionStatus.FAILED,
          ErrorStatusBuilder(StatusCode.INTERNAL, errors.join('\n')),
        );
      }
    }
    return this.Finish(LLMToolExecutionStatus.COMPLETED, result);
  }

  /** 校验参数并在调用被取消或超时后停止等待。 */
  async Execute<T>(definition: LLMToolDefine<T> | undefined, runtime: T): Promise<LLMToolResult> {
    if (!definition) {
      return this.Finish(
        LLMToolExecutionStatus.FAILED,
        ErrorStatusBuilder(StatusCode.NOT_FOUND, `Tool "${this.call.name}" is not available.`),
      );
    }
    const errors = ValidateSchema(definition.tool.input_schema, this.call.parameters, 'parameters');
    if (errors.length) {
      return this.Finish(
        LLMToolExecutionStatus.FAILED,
        ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, errors.join('\n')),
      );
    }

    const interruption = new Promise<LLMToolResult>((resolve) => {
      this.resolve_interruption = resolve;
    });
    this.CheckDeadline();
    if (this.parent_signal?.aborted) {
      this.Cancel();
    }
    if (this.context.signal.aborted) {
      clearTimeout(this.timer);
      return interruption;
    }

    this.parent_signal?.addEventListener('abort', this.Cancel, { once: true });
    const result = await Promise.race([interruption, this.Invoke(definition, runtime)]);
    clearTimeout(this.timer);
    this.parent_signal?.removeEventListener('abort', this.Cancel);
    return result;
  }
}
