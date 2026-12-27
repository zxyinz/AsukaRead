import { LLMRole } from '../generation/interface/message';
import type { LLMInputContent } from '../generation/interface/content';
import { Injectable, signal } from '@angular/core';
import { Failure, Success, type Result } from '../common/result';
import type { Agent } from '../generation/agent/agent';
import { StreamEventType, type StreamEvent } from '../generation/agent/agent-type';
import type { LLMToolbox } from '../generation/tool/llm-toolbox';
import { LLMClient } from '../server/llm/api';
import type { LLMConfig } from '../generation/interface/provider';
import { DebugSnapshot, RecordEvent } from '../viewer/assistant/debugger/recording';
import {
  AgentDebugStatus,
  type AgentDebugRun,
  type AgentDebugScope,
} from '../viewer/assistant/debugger/type';

interface ReaderTask<T> {
  agent: Agent;
  config: LLMConfig;
  toolbox: LLMToolbox<T>;
  input: string;
  attachments?: readonly LLMInputContent[];
  instructions: string;
  document: { id: string; name: string };
  label: string;
  signal: AbortSignal;
  deadline?: number;
  scope?: AgentDebugScope;
}

interface ReaderTaskContext<T> {
  task: ReaderTask<T>;
  run_id: string;
}

@Injectable({ providedIn: 'root' })
export class ReaderAgentRunner {
  private readonly recorded_runs = signal<readonly AgentDebugRun[]>([]);
  readonly debug_runs = this.recorded_runs.asReadonly();

  private Observe<T>(context: ReaderTaskContext<T>, event: StreamEvent): Result<void> {
    if (event.type === StreamEventType.REQUEST_CREATED) {
      context.run_id = event.run_id;
    }
    const task = context.task;
    if (!task.config.debug_mode) {
      return Success(undefined);
    }
    const key = task.config.api_key;
    if (event.type === StreamEventType.REQUEST_CREATED) {
      const history = task.agent.context;
      const run: AgentDebugRun = {
        id: event.run_id,
        started_at: Date.now(),
        status: AgentDebugStatus.RUNNING,
        conversation_id: task.agent.uuid,
        agent_type: task.agent.role.type,
        parent_conversation_id: task.agent.parent_id,
        message_index: history.filter((item) => item.role === LLMRole.USER).length,
        input: task.input,
        input_index: history.length - 1,
        document_id: task.document.id,
        document_name: task.document.name,
        label: task.label,
        scope: task.scope,
        model: task.config.model,
        model_calls: 0,
        tool_calls: 0,
        records: [],
      };
      this.recorded_runs.update((runs) => [DebugSnapshot(run, key), ...runs]);
    } else {
      this.recorded_runs.update((runs) =>
        runs.map((run) => {
          if (run.id !== context.run_id) {
            return run;
          }
          RecordEvent(run, DebugSnapshot(event, key));
          return { ...run };
        }),
      );
    }
    return Success(undefined);
  }

  private FinishRun<T>(context: ReaderTaskContext<T>, result: Result<unknown>): void {
    const { config, signal } = context.task;
    this.recorded_runs.update((runs) =>
      runs.map((run) => {
        if (run.id !== context.run_id) {
          return run;
        }
        const completed_at = Date.now();
        if (result.ok) {
          return { ...run, status: AgentDebugStatus.COMPLETED, completed_at };
        }
        const status = signal.aborted ? AgentDebugStatus.CANCELLED : AgentDebugStatus.FAILED;
        const error = DebugSnapshot(result.error, config.api_key);
        for (const record of run.records) {
          if (record.status === AgentDebugStatus.RUNNING) {
            Object.assign(record, { status, completed_at, error });
          }
        }
        return { ...run, status, completed_at, error };
      }),
    );
  }

  ClearDebugRuns(document_id: string): void {
    this.recorded_runs.update((runs) =>
      runs.filter((run) => run.document_id !== document_id || run.status === AgentDebugStatus.RUNNING),
    );
  }

  async Execute<T>(task: ReaderTask<T>): Promise<Result<string>> {
    if (task.signal.aborted) {
      return Failure('The reading task was cancelled.');
    }
    const model = task.agent.UpdateModelConfig(new LLMClient(task.config));
    if (!model.ok) {
      return model;
    }
    const tools = task.agent.ResetToolbox(task.toolbox);
    if (!tools.ok) {
      return tools;
    }

    const context: ReaderTaskContext<T> = { task, run_id: '' };
    const result = await task.agent.Run({
      message: { role: LLMRole.USER, content: task.attachments?.length
        ? [{ type: 'input_text', text: task.input }, ...task.attachments] : task.input },
      instructions: task.instructions,
      signal: task.signal,
      deadline: task.deadline,
      stream_text: !!task.config.debug_mode,
      on_event: (event) => this.Observe(context, event),
    });
    if (task.config.debug_mode) {
      this.FinishRun(context, result);
    }
    return result.ok ? Success(result.value.text) : result;
  }
}
