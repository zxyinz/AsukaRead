import { AgentDebugStatus, type AgentDebugRecord, type AgentDebugRun, type AgentDebugScope } from './type';
import type { LLMFunctionCall } from '../../../generation/interface/tool-call';
import type { AgentType } from '../../../generation/agent/agent-type';

export interface DebugConversation {
    scope?: AgentDebugScope;
    id: string;
    label: string;
    agent_type?: AgentType;
    parent_conversation_id?: string;
    document_name?: string;
    document_id?: string;
    model: string;
    status: AgentDebugStatus;
    started_at: number;
    updated_at: number;
    messages: readonly DebugMessage[];
}

export interface DebugMessage {
    run: AgentDebugRun;
    number: number;
}

export interface DebugThread {
    id: string;
    scope?: AgentDebugScope;
    label: string;
    document_name?: string;
    started_at: number;
    updated_at: number;
    conversations: readonly DebugConversation[];
    messages: readonly DebugMessage[];
}

/** 同一阶段、同一批次的所有代理及重试合为一个用户可查看的线程。 */
export function BuildDebugThreads(conversations: readonly DebugConversation[]): DebugThread[] {
    const grouped = new Map<string, DebugConversation[]>();
    for (const conversation of conversations) {
        const scope = conversation.scope;
        const id = scope ? JSON.stringify([conversation.document_id, scope.process_name, scope.batch_number])
            : conversation.parent_conversation_id ?? conversation.id;
        const entries = grouped.get(id) ?? [];
        entries.push(conversation);
        grouped.set(id, entries);
    }
    return [...grouped].map(([id, entries]) => {
        const messages = entries.flatMap(conversation => conversation.messages)
            .sort((left, right) => left.run.started_at - right.run.started_at);
        const first = messages[0]!.run;
        return { id, scope: first.scope, label: first.label, document_name: first.document_name,
            started_at: first.started_at, updated_at: Math.max(...entries.map(conversation => conversation.updated_at)),
            conversations: entries, messages };
    }).sort((left, right) => right.updated_at - left.updated_at || right.started_at - left.started_at);
}

export type DebugTraceRecord = AgentDebugRecord & { tool_call?: LLMFunctionCall };

/** Read images from this message's actual request, excluding earlier conversation inputs. */
export function DebugInputImages(run: AgentDebugRun): string[] {
    const model = run.records.find(record => record.kind === 'model');
    const content = model?.kind === 'model' ? model.request.input[run.input_index]?.['content'] : undefined;
    return Array.isArray(content) ? content.flatMap(part =>
        part.type === 'input_image' && typeof part.image_url === 'string' ? [part.image_url] : []) : [];
}

/** 每次工具调用单独展示，避免把模型请求的上下文当成工具参数。 */
export function BuildDebugRecords(run: AgentDebugRun): DebugTraceRecord[] {
    return run.records.flatMap((record): DebugTraceRecord[] => {
        if (record.kind === 'tool') { return [record]; }
        const calls = record.response?.tool_calls ?? [];
        if (!calls.length) { return [record]; }
        const entries: DebugTraceRecord[] = calls.map(call => ({
            ...record, id: `${record.id}:${call.id}`, tool_call: call,
        }));
        if (record.response?.text || record.text || record.response?.refusal || record.response?.incomplete_reason) {
            entries.unshift(record);
        }
        return entries;
    });
}

/** 按发生时间排列各智能体的模型调用和工具动作。 */
export function BuildDebugTimeline(conversations: readonly DebugConversation[]) {
    return conversations.flatMap(conversation => conversation.messages.flatMap(message =>
        BuildDebugRecords(message.run).map(record => ({ conversation, run: message.run, record }))))
        .sort((left, right) => left.record.started_at - right.record.started_at);
}

/** 按实际智能体对话分组，各配置阶段保留自己的调用记录。 */
export function BuildDebugConversations(runs: readonly AgentDebugRun[]): DebugConversation[] {
    const grouped = new Map<string, { run: AgentDebugRun; index: number }[]>();
    for (const [index, run] of runs.entries()) {
        const entries = grouped.get(run.conversation_id) ?? [];
        entries.push({ run, index });
        grouped.set(run.conversation_id, entries);
    }
    return [...grouped].map(([id, entries]) => {
        entries.sort((left, right) => left.run.started_at - right.run.started_at
            || left.run.message_index - right.run.message_index || right.index - left.index);
        const messages = entries.map(({ run }) => ({ run, number: run.message_index }));
        const latest = messages.at(-1)!.run;
        return { id, label: latest.label, scope: latest.scope, document_name: latest.document_name, document_id: latest.document_id,
            agent_type: latest.agent_type, parent_conversation_id: latest.parent_conversation_id,
            model: latest.model,
            status: messages.some(message => message.run.status === AgentDebugStatus.RUNNING) ? AgentDebugStatus.RUNNING : latest.status,
            started_at: messages[0].run.started_at,
            updated_at: Math.max(...messages.map(message => UpdatedAt(message.run))), messages };
    }).sort((left, right) => right.updated_at - left.updated_at || right.started_at - left.started_at);
}

export function DebugConversationMetadataMatches(conversation: DebugConversation, query: string): boolean {
    return Matches([conversation.id, conversation.label, conversation.document_name, conversation.document_id,
        conversation.model, conversation.status, conversation.agent_type, conversation.parent_conversation_id, conversation.scope], query);
}

export function DebugConversationMatches(conversation: DebugConversation, query: string): boolean {
    return DebugConversationMetadataMatches(conversation, query)
        || conversation.messages.some(message => DebugMessageMatches(message, query));
}

export function DebugMessageMatches(message: DebugMessage, query: string): boolean {
    return Matches([message.number, message.run.id, message.run.conversation_id, message.run.label,
        message.run.model, message.run.status, message.run.error, message.run.input, message.run.scope,
        ...message.run.records], query);
}

function UpdatedAt(run: AgentDebugRun): number {
    return run.records.reduce((latest, record) => Math.max(latest, record.completed_at ?? record.started_at),
        run.completed_at ?? run.started_at);
}

function Matches(values: readonly unknown[], query: string): boolean {
    const filter = query.trim().toLowerCase();
    if (!filter) { return true; }
    return values.map(value => typeof value === 'string' ? value : JSON.stringify(value) ?? '').join('\n').toLowerCase().includes(filter);
}
