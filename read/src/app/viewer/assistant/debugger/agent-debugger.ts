import { UiLabel, UiText } from '../../settings/ui-text';
import { afterNextRender, Component, computed, effect, ElementRef, EventEmitter, inject, input, Injector, Output, signal, ViewChild, type AfterRenderRef, type OnDestroy } from '@angular/core';
import { LLMSettings } from '../../../server/llm/llm-settings';
import { AgentType } from '../../../generation/agent/agent-type';
import { IconComponent } from '../../ui/icon';
import { ReaderAgentRunner } from '../../../assistant/reader-agent-runner';
import { AgentDebugStatus, type AgentDebugRecord } from './type';
import { BuildDebugConversations, BuildDebugRecords, BuildDebugThreads, BuildDebugTimeline, DebugConversationMatches, DebugConversationMetadataMatches, DebugInputImages, DebugMessageMatches, type DebugConversation, type DebugThread, type DebugTraceRecord } from './view-model';

@Component({
    selector: 'agent-debugger',
    imports: [IconComponent],
    templateUrl: './agent-debugger.html',
    styleUrl: './agent-debugger.scss',
})
export class AgentDebuggerComponent implements OnDestroy {
    readonly document_id = input.required<string>();
    protected readonly labelFor = UiLabel;
    protected readonly ui = UiText;
    protected readonly Records = BuildDebugRecords;
    protected readonly InputImages = DebugInputImages;
    @Output() readonly closed = new EventEmitter<void>();
    @ViewChild('feed') private feed?: ElementRef<HTMLElement>;
    protected readonly executor = inject(ReaderAgentRunner);
    protected readonly settings = inject(LLMSettings);
    private readonly injector = inject(Injector);
    protected readonly filter = signal('');
    protected readonly coordinator_type = AgentType.COORDINATOR;
    protected readonly selected_event_id = signal<string | undefined>(undefined);
    protected readonly follow_latest = signal(true);
    private readonly selected_thread_id = signal<string | undefined>(undefined);
    private readonly expanded = signal<ReadonlySet<string>>(new Set());
    private follow_render?: AfterRenderRef;

    protected readonly conversations = computed(() => BuildDebugConversations(this.executor.debug_runs()
        .filter(run => run.document_id === this.document_id())));
    protected readonly threads = computed(() => BuildDebugThreads(this.conversations()));
    protected readonly filtered_threads = computed(() => this.threads().filter(thread => thread.conversations
        .some(conversation => DebugConversationMatches(conversation, this.filter()))));
    protected readonly selected_thread = computed<DebugThread | undefined>(() => {
        const threads = this.filtered_threads();
        return threads.find(thread => thread.id === this.selected_thread_id()) ?? threads[0];
    });
    protected readonly sidebar_events = computed(() => BuildDebugTimeline(this.selected_thread()?.conversations
        .filter(conversation => DebugConversationMatches(conversation, this.filter())) ?? []));
    protected readonly visible_messages = computed(() => {
        const thread = this.selected_thread();
        if (!thread) { return []; }
        const matching_conversations = new Set(thread.conversations
            .filter(conversation => DebugConversationMetadataMatches(conversation, this.filter())).map(conversation => conversation.id));
        return thread.messages.filter(message => matching_conversations.has(message.run.conversation_id)
            || DebugMessageMatches(message, this.filter()));
    });

    constructor() {
        effect(() => {
            const threads = this.threads();
            const first = threads[0];
            if (first && !threads.some(thread => thread.id === this.selected_thread_id())) {
                this.selected_thread_id.set(first.id);
            }
        });
        effect(() => {
            this.visible_messages();
            if (this.follow_latest()) { this.QueueFollow(); }
        });
    }

    protected get can_clear(): boolean {
        return this.executor.debug_runs().some(run => run.document_id === this.document_id() && run.status !== 'running');
    }

    protected SelectThread(thread_id: string): void {
        this.selected_thread_id.set(thread_id);
        this.selected_event_id.set(undefined);
        this.follow_latest.set(true);
        this.QueueFollow();
    }

    protected SelectSidebarAction(conversation: DebugConversation, record: AgentDebugRecord): void {
        const thread = this.threads().find(thread => thread.conversations.some(entry => entry.id === conversation.id));
        this.selected_thread_id.set(thread?.id);
        this.selected_event_id.set(record.id);
        this.follow_latest.set(false);
        this.expanded.update(current => new Set([...current, record.id]));
        this.follow_render?.destroy();
        this.follow_render = afterNextRender(() => {
            this.follow_render = undefined;
            this.feed?.nativeElement.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(record.id)}"]`)
                ?.scrollIntoView({ block: 'start' });
        }, { injector: this.injector });
    }

    protected SetFilter(value: string): void {
        this.follow_latest.set(false);
        this.filter.set(value);
    }

    protected FollowLatest(): void {
        this.follow_latest.set(true);
        this.QueueFollow();
    }

    protected OnFeedScroll(): void {
        const feed = this.feed?.nativeElement;
        if (feed) { this.follow_latest.set(feed.scrollHeight - feed.clientHeight - feed.scrollTop < 80); }
    }

    private QueueFollow(): void {
        this.follow_render?.destroy();
        this.follow_render = afterNextRender(() => {
            this.follow_render = undefined;
            const feed = this.feed?.nativeElement;
            if (feed && this.follow_latest()) { feed.scrollTop = feed.scrollHeight; }
        }, { injector: this.injector });
    }

    protected IsExpanded(key: string): boolean { return this.expanded().has(key); }

    protected SetExpanded(key: string, event: Event): void {
        const open = (event.currentTarget as HTMLDetailsElement).open;
        if (open) { this.follow_latest.set(false); }
        if (this.IsExpanded(key) === open) { return; }
        this.expanded.update(current => {
            const next = new Set(current);
            if (open) { next.add(key); } else { next.delete(key); }
            return next;
        });
    }

    protected SetRecording(enabled: boolean): void {
        this.settings.SetDebugMode(enabled);
    }

    protected ThreadTitle(thread: DebugThread): string {
        const scope = thread.scope;
        const title = scope ? `${scope.process_name} · ${UiText('批次')} ${scope.batch_number}/${scope.batch_count}` : thread.label;
        return `${title} · ${this.Time(thread.started_at)}`;
    }

    protected RecordTitle(record: DebugTraceRecord): string {
        if (record.kind === 'tool') { return 'Tool response · ' + record.call.name; }
        return record.tool_call ? 'Tool call · ' + record.tool_call.name : 'Model response';
    }

    protected Time(timestamp: number): string {
        return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }

    protected Minute(timestamp: number): number { return Math.floor(timestamp / 60_000); }

    protected MinuteTime(timestamp: number): string {
        return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    protected FullTime(timestamp: number): string { return new Date(timestamp).toLocaleString(); }
    protected Duration(entry: { started_at: number; completed_at?: number }): string {
        if (entry.completed_at === undefined) { return UiText('运行中'); }
        const milliseconds = Math.max(0, entry.completed_at - entry.started_at);
        return milliseconds < 1_000 ? Math.round(milliseconds) + ' ms' : (milliseconds / 1_000).toFixed(1) + ' s';
    }

    protected Json(value: unknown): string { return JSON.stringify(value, null, 2) ?? ''; }
    protected Payload(value: unknown): string {
        if (typeof value !== 'string') { return this.Json(value); }
        let parsed: unknown;
        try {
            parsed = JSON.parse(value);
        } catch {
            return value;
        }
        return this.Json(parsed);
    }

    ngOnDestroy(): void { this.follow_render?.destroy(); }
}
