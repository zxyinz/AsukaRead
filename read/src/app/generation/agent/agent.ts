import { Failure, Success, type Result } from '../../common/result';
import type { LLMApi } from '../interface/provider';
import type { LLMInputContent } from '../interface/content';
import { LLMResponseStatus, type LLMResponse } from '../interface/response';
import { LLMRole, LLMMessageType, type LLMMessage } from '../interface/message';
import type { LLMRequest } from '../interface/request';
import type { LLMUsage } from '../interface/usage';
import type { LLMToolCall, LLMToolExecutionContext } from '../tool/llm-tool';
import { LLMToolbox } from '../tool/llm-toolbox';
import type { AgentRole } from './agent-role';
import type { AgentSnapshot } from './agent-snapshot';
import { ReadToolCalls, ToolOutput } from './agent-tool';
import {
  AgentStatus,
  StreamEventType,
  type AgentForkOptions,
  type AgentRunOptions,
} from './agent-type';
import {
  AgentKnowledge,
  AgentKnowledgeKind,
  type AgentKnowledgeEntry,
  type AgentKnowledgeSnapshot,
} from './knowledge/agent-runtime-knowledge';
import { LLMPromptCombiner } from './prompt/llm-prompt-combiner';

/** 在新输入前释放上一轮的服务商签名，保留完整的对话和工具记录。 */
function ConversationHistory(messages: readonly LLMMessage[]): LLMMessage[] {
  const history: LLMMessage[] = [];
  for (const message of messages) {
    if (message['type'] === LLMMessageType.REASONING) {
      continue;
    }
    history.push(message);
  }
  return history;
}

export class Agent {
  readonly uuid = crypto.randomUUID();
  private knowledge = new AgentKnowledge();
  private readonly work = new Map<string, Agent>();

  private messages: LLMMessage[] = [];
  private pending_messages: LLMMessage[] = [];
  private execution_controller?: AbortController;
  private execution_promise?: Promise<Result<LLMResponse>>;
  private is_finished = false;
  private stopping_operations = 0;
  model_usage?: LLMUsage;

  constructor(
    readonly name: string,
    readonly role: AgentRole = {},
    private transport?: LLMApi,
    private toolbox: LLMToolbox<any> = new LLMToolbox([], undefined),
    readonly parent_id?: string,
  ) {}

  get status(): AgentStatus {
    return this.execution_controller || this.is_updating_context
      ? AgentStatus.RUNNING
      : AgentStatus.IDLE;
  }

  get is_updating_context(): boolean {
    return this.stopping_operations > 0;
  }

  get context(): LLMMessage[] {
    return structuredClone([...this.messages, ...this.pending_messages]);
  }

  get working_agents(): readonly Agent[] {
    return [...this.work.values()];
  }

  get knowledge_snapshot(): AgentKnowledgeSnapshot {
    return this.knowledge.Snapshot();
  }

  /** 历史可能保存在工具执行途中，补齐缺失结果后才可继续对话。 */
  private CompleteInterruptedToolCalls(): void {
    const pending = new Set<string>();
    for (const item of this.messages) {
      if (item.type === LLMMessageType.FUNCTION_CALL) {
        pending.add(item.call_id);
      } else if (item.type === LLMMessageType.FUNCTION_CALL_OUTPUT) {
        pending.delete(item.call_id);
      }
    }
    for (const call_id of pending) {
      this.messages.push({
        type: LLMMessageType.FUNCTION_CALL_OUTPUT,
        call_id,
        output: '本次交互已结束，工具尚未返回结果。',
      });
    }
  }

  private SystemInstructions(instructions: string): string {
    const parts = [`你是 ${this.name}。`];
    if (this.parent_id) {
      parts.push('完成父智能体委派的工作，并按要求交付结果。');
    }
    if (this.role.personality) {
      parts.push(this.role.personality);
    }
    parts.push(instructions);
    for (const skill of this.toolbox.ListSkills()) {
      parts.push(`## ${skill.name}\n\n${skill.content}`);
    }
    return LLMPromptCombiner.Compose(parts);
  }

  /** 每轮用完整上下文构建请求，并通知调用方本轮可用的能力。 */
  private async Generate(
    transport: LLMApi,
    messages: readonly LLMMessage[],
    options: AgentRunOptions,
    signal: AbortSignal,
    is_first_round: boolean,
  ): Promise<Result<LLMResponse>> {
    const tools = this.toolbox.ListTool();
    const request: LLMRequest = {
      input: messages,
      instructions: this.SystemInstructions(options.instructions ?? ''),
      ...(tools.length ? { tools } : {}),
    };
    const { on_event } = options;
    if (on_event) {
      const input = on_event({ type: StreamEventType.INPUT_MESSAGES, request });
      if (!input.ok) {
        return input;
      }
      if (is_first_round) {
        const capabilities = on_event({
          type: StreamEventType.CAPABILITIES,
          tools: tools.map(({ name, description }) => ({ name, description })),
          skills: this.toolbox.ListSkills().map(({ name, description }) => ({ name, description })),
        });
        if (!capabilities.ok) {
          return capabilities;
        }
      }
    }

    const result = await transport.Generate(
      request,
      signal,
      on_event && options.stream_text !== false
        ? (text) => on_event({ type: StreamEventType.TEXT, text })
        : undefined,
    );
    if (!result.ok) {
      return result;
    }
    if (signal.aborted) {
      return Failure('Agent execution was cancelled.');
    }
    const response = result.value;
    this.model_usage = response.usage;
    this.messages = [...messages, ...response.output];
    const delivered = on_event?.({ type: StreamEventType.MESSAGE, response });
    if (delivered && !delivered.ok) {
      return delivered;
    }
    if (response.refusal) {
      return Failure(response.refusal);
    }
    if (response.status !== LLMResponseStatus.COMPLETED) {
      return Failure(response.incomplete_reason ?? 'The model response was incomplete.');
    }
    return result;
  }

  /** 并发执行同一批工具，按模型给出的顺序记录结果。 */
  private async ExecuteRunTools(
    calls: LLMToolCall[],
    context: LLMToolExecutionContext,
    options: AgentRunOptions,
  ): Promise<Result<LLMMessage[]>> {
    for (const call of calls) {
      const started = options.on_event?.({ type: StreamEventType.TOOL_STARTED, call });
      if (started && !started.ok) {
        return started;
      }
    }
    const results = await Promise.all(calls.map((call) => this.toolbox.Execute(call, context)));
    const outputs: LLMMessage[] = [];
    const content: LLMInputContent[] = [];
    for (const result of results) {
      const finished = options.on_event?.({ type: StreamEventType.TOOL_FINISHED, result });
      if (finished && !finished.ok) {
        return finished;
      }
      const output = ToolOutput(result);
      if (!output.ok) {
        return output;
      }
      outputs.push({
        type: LLMMessageType.FUNCTION_CALL_OUTPUT,
        call_id: result.call_id,
        output: output.value,
      });
      if (result.result.content?.length) {
        content.push({ type: 'input_text', text: `工具 ${result.name}（${result.call_id}）返回的原文材料：` },
          ...result.result.content);
      }
    }
    if (content.length) { outputs.push({ role: LLMRole.USER, content }); }
    return Success(outputs);
  }

  /** 完成整批工具后再接收排队的输入，避免打断调用和结果的配对。 */
  private async RunInternal(
    transport: LLMApi,
    options: AgentRunOptions,
    signal: AbortSignal,
  ): Promise<Result<LLMResponse>> {
    const run_id = crypto.randomUUID();
    const context = { agent_id: this.uuid, run_id, signal, deadline: options.deadline };
    const used_ids = new Set(
      this.messages
        .filter((item) => item['type'] === LLMMessageType.FUNCTION_CALL)
        .map((item) => item['call_id']),
    );
    const texts: string[] = [];
    const thinking: string[] = [];
    for (let round = 0; ; round++) {
      if (signal.aborted) {
        return Failure('Agent execution was cancelled.');
      }
      if (this.pending_messages.length) {
        this.messages = [...ConversationHistory(this.messages), ...this.pending_messages];
        this.pending_messages = [];
      }

      const is_first_round = round === 0;
      if (is_first_round) {
        const event = options.on_event?.({ type: StreamEventType.REQUEST_CREATED, run_id });
        if (event && !event.ok) {
          return event;
        }
      }
      const result = await this.Generate(transport, this.messages, options, signal, is_first_round);
      if (!result.ok) {
        return result;
      }
      const response = result.value;
      const calls = ReadToolCalls(response.tool_calls ?? [], used_ids);
      if (!calls.ok) {
        return calls;
      }
      if (response.thinking) {
        thinking.push(response.thinking);
      }
      if (response.text) {
        texts.push(response.text);
      }

      if (calls.value.length) {
        const outputs = await this.ExecuteRunTools(calls.value, context, options);
        if (!outputs.ok) {
          return outputs;
        }
        this.messages.push(...outputs.value);
      }
      if (signal.aborted) {
        return Failure('Agent execution was cancelled.');
      }
      const has_more_work = calls.value.length > 0 || this.pending_messages.length > 0;
      if (this.is_finished || !has_more_work) {
        this.messages = ConversationHistory(this.messages);
        return Success({
          ...response,
          text: texts.join('\n\n'),
          thinking: thinking.join('\n\n') || undefined,
        });
      }
    }
  }

  Snapshot(): AgentSnapshot {
    return {
      name: this.name,
      role: { ...this.role },
      transport: this.transport,
      toolbox: this.toolbox.Fork(true, true),
      messages: this.context,
      knowledge: this.knowledge_snapshot,
    };
  }

  async Restore(snapshot: AgentSnapshot): Promise<void> {
    this.stopping_operations++;
    this.Cancel();
    await this.WaitForIdle();
    this.transport = snapshot.transport;
    this.toolbox = snapshot.toolbox.Fork(true, true);
    this.knowledge.Replace(snapshot.knowledge);
    this.messages = ConversationHistory(structuredClone(snapshot.messages));
    this.CompleteInterruptedToolCalls();
    this.pending_messages = [];
    this.model_usage = undefined;
    this.stopping_operations--;
  }

  async ReplaceConversationHistory(history: readonly LLMMessage[]): Promise<void> {
    this.stopping_operations++;
    this.execution_controller?.abort();
    await this.execution_promise;
    this.messages = ConversationHistory(structuredClone(history));
    this.CompleteInterruptedToolCalls();
    this.pending_messages = [];
    this.model_usage = undefined;
    this.stopping_operations--;
  }

  Fork(name = this.name, role = this.role, options: AgentForkOptions = {}): Agent {
    const toolbox = this.toolbox.Fork(!!options.copy_tools, !!options.copy_skills);
    const child = new Agent(name, { ...role }, this.transport, toolbox, this.uuid);
    child.knowledge = this.knowledge.Fork();
    if (options.copy_messages) {
      child.messages = ConversationHistory(this.context);
      child.CompleteInterruptedToolCalls();
    }
    return child;
  }

  async Delegate(
    content: string,
    name = 'Worker',
    options: AgentRunOptions = {},
  ): Promise<Result<LLMResponse>> {
    if (this.is_updating_context) {
      return Failure('The agent is updating its context.');
    }
    if (!content.trim()) {
      return Failure('Provide a task for the worker.');
    }
    const worker = this.Fork(name, {}, { copy_tools: true, copy_skills: true });
    this.work.set(worker.uuid, worker);
    const result = await worker.Run({ ...options, message: { role: LLMRole.USER, content } });
    this.work.delete(worker.uuid);
    return result;
  }

  CancelWork(agent_id: string): void {
    this.work.get(agent_id)?.Cancel();
  }

  MergeKnowledge(snapshot: AgentKnowledgeSnapshot): void {
    this.knowledge.ApplyingChanges(snapshot);
  }

  AddMemory(content: string): Result<AgentKnowledgeEntry> {
    return this.knowledge.Save(AgentKnowledgeKind.MEMORY, content);
  }

  AddNote(content: string): Result<AgentKnowledgeEntry> {
    return this.knowledge.Save(AgentKnowledgeKind.NOTE, content);
  }

  ClearMemories(): void {
    this.knowledge.Clear(AgentKnowledgeKind.MEMORY);
  }

  ClearNotes(): void {
    this.knowledge.Clear(AgentKnowledgeKind.NOTE);
  }

  ResetToolbox<T>(toolbox: LLMToolbox<T>): Result<void> {
    if (this.status !== AgentStatus.IDLE) {
      return Failure('The agent is busy.');
    }
    if (!toolbox.registration.ok) {
      return toolbox.registration;
    }
    this.toolbox = toolbox;
    return Success(undefined);
  }

  UpdateModelConfig(transport: LLMApi): Result<void> {
    if (this.status !== AgentStatus.IDLE) {
      return Failure('The agent is busy.');
    }
    this.transport = transport;
    this.model_usage = undefined;
    return Success(undefined);
  }

  PushMessage(message: LLMMessage): Result<void> {
    return this.PushMessages([message]);
  }

  PushMessages(messages: readonly LLMMessage[]): Result<void> {
    if (this.is_updating_context) {
      return Failure('The agent is updating its context.');
    }
    this.pending_messages.push(...messages);
    return Success(undefined);
  }

  async ClearMessages(): Promise<void> {
    await this.ReplaceConversationHistory([]);
  }

  /** 运行当前对话，失败时保留上次已完成的历史。 */
  async Run(options: AgentRunOptions = {}): Promise<Result<LLMResponse>> {
    if (this.status !== AgentStatus.IDLE) {
      return Failure('The agent is busy.');
    }
    if (!this.transport) {
      return Failure('The agent has no model configured.');
    }
    if (!this.toolbox.registration.ok) {
      return this.toolbox.registration;
    }
    if (options.signal?.aborted) {
      return Failure('Agent execution was cancelled.');
    }
    const signals = options.signal ? [options.signal] : [];
    if (options.deadline !== undefined) {
      const remaining = options.deadline - Date.now();
      if (!Number.isSafeInteger(remaining) || remaining <= 0) {
        return Failure('Agent execution exceeded its deadline.');
      }
      signals.push(AbortSignal.timeout(remaining));
    }
    if (options.message) {
      this.pending_messages.push(options.message);
    }
    const previous = this.messages;
    this.is_finished = false;
    this.execution_controller = new AbortController();
    const signal = AbortSignal.any([...signals, this.execution_controller.signal]);
    this.execution_promise = this.RunInternal(this.transport, options, signal);
    const result = await this.execution_promise;
    if (!result.ok) {
      this.messages = previous;
    }
    this.execution_controller = undefined;
    this.execution_promise = undefined;
    return result;
  }

  Finish(): void {
    this.is_finished = true;
  }

  Cancel(): void {
    this.execution_controller?.abort();
    for (const worker of this.work.values()) {
      worker.Cancel();
    }
  }

  async WaitForIdle(): Promise<void> {
    await this.execution_promise;
    await Promise.all(this.working_agents.map((worker) => worker.WaitForIdle()));
  }

  async Stop(): Promise<void> {
    this.stopping_operations++;
    this.Cancel();
    await this.WaitForIdle();
    this.stopping_operations--;
  }
}
