import { AnnotationScope } from '../annotation/annotation-config';
import { signal } from '@angular/core';
import type { Article } from '../article/article';
import { ArticleReadSession, article_tools, type ArticleReadRuntime } from '../article/article-tools';
import type { ReaderAgentRunner } from '../assistant/reader-agent-runner';
import { Failure, Success, type Result } from '../common/result';
import { Agent } from '../generation/agent/agent';
import { LLMToolbox } from '../generation/tool/llm-toolbox';
import type { LLMConfig } from '../generation/interface/provider';
import { BuildAnnotationBatches, BuildAnnotationMessage, NextContentPosition } from '../annotation/content';
import type { TextPosition } from '../annotation/type/types';
import { DecorationType, type DecorationTypeState } from './decoration';
import { DecorationToolContext, DecorationTools, type DecorationRuntime } from './decoration-tools';
import { BuildMusicCueInstructions, BuildMusicLibraryInstructions, BuildNovelDecorationInstructions } from './instructions';
import { music_overview_instructions, write_music_overview, MusicOverviewContext, type MusicOverview } from './music-overview';
import { MusicReadingSession } from './music-reading';

const decoration_word_limit = 10_000;

interface NovelDecorationOptions {
    article: Article;
    through: TextPosition;
    config: LLMConfig;
    runner: ReaderAgentRunner;
    signal: AbortSignal;
    IsActive(): boolean;
}

/** 文字装饰按阅读进度提前准备，配乐任务先通读全书。 */
export class NovelDecorationSession {
    private readonly current_state = signal<Record<DecorationType, DecorationTypeState>>({
        text_decoration: { decorations: [], updating: false, error: '' },
        music_decoration: { decorations: [], updating: false, error: '' },
    });
    private readonly text_agent = new Agent('Novel editor');
    private readonly current_music_overview = signal<MusicOverview | undefined>(undefined);
    private readonly read_chapters = new Set<number>();
    private readonly applied_chapters = new Set<number>();
    private readonly active_runs = new Map<DecorationType, AbortSignal>();

    private has_music_library = false;

    readonly state = this.current_state.asReadonly();
    readonly music_overview = this.current_music_overview.asReadonly();

    private Patch(type: DecorationType, patch: Partial<DecorationTypeState>): void {
        this.current_state.update(state => ({ ...state, [type]: { ...state[type], ...patch } }));
    }

    private async Run(options: NovelDecorationOptions, type: DecorationType, through: TextPosition): Promise<void> {
        const { signal, article } = options;
        if (this.active_runs.has(type) || signal.aborted || !options.IsActive()) { return; }
        if (Reached(article, this.state()[type].processed_until, through)) { return; }
        this.active_runs.set(type, signal);
        this.Patch(type, { updating: true, error: '' });

        const result = type === DecorationType.TEXT ? await this.UpdateText(options) : await this.UpdateMusic(options);
        if (this.active_runs.get(type) !== signal) { return; }
        this.active_runs.delete(type);
        this.Patch(type, { updating: false, error: result.ok ? '' : result.error });
    }

    /** 检查任务是否仍有效，决定是否继续推进分析。 */
    private AcceptRun(type: DecorationType, options: NovelDecorationOptions, run: Result<string>): Result<string> {
        if (!run.ok) { return run; }
        const is_current = this.active_runs.get(type) === options.signal && !options.signal.aborted && options.IsActive();
        if (!is_current) {
            return Failure('The document is no longer active.');
        }
        return run;
    }

    private async UpdateText(options: NovelDecorationOptions): Promise<Result<void>> {
        const type = DecorationType.TEXT;
        const { article, runner, config, signal } = options;
        const instructions = BuildNovelDecorationInstructions(type);
        while (!Reached(article, this.state()[type].processed_until, options.through)) {
            const cursor = this.state()[type].processed_until;
            const next = NextContentPosition(article.sections, cursor, decoration_word_limit, false);
            if (!next.ok) { return next; }
            const endpoint = next.value;
            if (!endpoint) { break; }
            const index = article.sections.findIndex(section => section.id === endpoint.section_id);
            const batches = BuildAnnotationBatches(article.sections, index, cursor, endpoint, AnnotationScope.ARTICLE);
            if (!batches.ok) { return batches; }
            const content = batches.value[0];
            if (!content) {
                this.Patch(type, { processed_until: endpoint });
                continue;
            }

            const message = BuildAnnotationMessage(article, content);
            const context = new DecorationToolContext({ type, content }, this.state()[type].decorations, article.sections,
                decorations => this.Patch(type, { decorations }));
            const run = this.AcceptRun(type, options, await runner.Execute({
                config, signal, agent: this.text_agent,
                document: { id: article.id, name: article.name }, label: this.text_agent.name,
                input: message.input,
                instructions: instructions + '\n\n' + message.instructions,
                toolbox: new LLMToolbox(DecorationTools(type), { context }),
            }));
            if (!run.ok) { return run; }
            this.Patch(type, { processed_until: content.end });
        }
        return Success(undefined);
    }

    /** 实时保存概览、配乐和对应的章节进度。 */
    private async UpdateMusic(options: NovelDecorationOptions): Promise<Result<void>> {
        const type = DecorationType.MUSIC;
        const { article, runner, config, signal } = options;
        const task = {
            config, signal, document: { id: article.id, name: article.name },
        };
        while (this.read_chapters.size < article.sections.length) {
            const reader = new MusicReadingSession(article, new Set(this.read_chapters));
            const context = new MusicOverviewContext(reader, article.sections, overview => {
                this.current_music_overview.set(overview);
                for (const chapter of reader.read_in_run) { this.read_chapters.add(chapter); }
            });
            const agent = new Agent('Music overview');
            const run = this.AcceptRun(type, options, await runner.Execute({
                ...task, agent, label: agent.name,
                input: JSON.stringify({ previous_overview: this.music_overview() ?? null,
                    read_chapter_ids: [...this.read_chapters].sort((left, right) => left - right) }),
                instructions: music_overview_instructions,
                toolbox: new LLMToolbox<MusicOverviewContext>([...article_tools, write_music_overview], context),
            }));
            if (!run.ok) { return run; }
        }

        const overview = this.music_overview();
        if (!overview) { return Failure('Read the entire novel before planning its music.'); }
        const tools = [...article_tools, ...DecorationTools(type)];
        if (!this.has_music_library) {
            const context = new DecorationToolContext({ type, overview }, this.state()[type].decorations, article.sections,
                decorations => this.Patch(type, { decorations }));
            const reader = new ArticleReadSession(article);
            const summary = reader.ArticleSummary();
            const first = summary.chapters.find(chapter => chapter.paragraph_count > 0);
            const agent = new Agent('Music library');
            const run = this.AcceptRun(type, options, await runner.Execute({
                ...task, agent, label: agent.name,
                input: JSON.stringify({ overview, first_paragraph: first ? { section_id: first.chapter_id, paragraph_id: 1 } : null,
                    read_chapter_ids: [...this.read_chapters].sort((left, right) => left - right) }),
                instructions: BuildMusicLibraryInstructions(),
                toolbox: new LLMToolbox<ArticleReadRuntime & DecorationRuntime>(tools, { reader, context }),
            }));
            if (!run.ok) { return run; }
            this.has_music_library = true;
        }

        while (this.applied_chapters.size < article.sections.length) {
            const reader = new MusicReadingSession(article, new Set(this.applied_chapters));
            const context = new DecorationToolContext({ type, overview, reading: reader }, this.state()[type].decorations, article.sections, decorations => {
                this.Patch(type, { decorations });
                for (const chapter of reader.read_in_run) { this.applied_chapters.add(chapter); }
            });
            const agent = new Agent('Music creator');
            const run = this.AcceptRun(type, options, await runner.Execute({
                ...task, agent, label: agent.name,
                input: JSON.stringify({ overview, applied_chapter_ids: [...this.applied_chapters].sort((left, right) => left - right) }),
                instructions: BuildMusicCueInstructions(),
                toolbox: new LLMToolbox<ArticleReadRuntime & DecorationRuntime>(tools, { reader, context }),
            }));
            if (!run.ok) { return run; }
        }
        const last = article.sections.at(-1)!;
        this.Patch(type, { processed_until: { section_id: last.id, offset: last.content.length } });
        return Success(undefined);
    }

    async Update(options: NovelDecorationOptions): Promise<void> {
        await this.text_agent.WaitForIdle();
        const is_active = !options.signal.aborted && options.IsActive();
        if (!is_active) {
            return;
        }
        const last = options.article.sections.at(-1);
        if (!last) { return; }
        await Promise.all([
            this.Run(options, DecorationType.TEXT, options.through),
            this.Run(options, DecorationType.MUSIC, { section_id: last.id, offset: last.content.length }),
        ]);
    }

    Cancel(): void {
        this.active_runs.clear();
        this.current_state.update(state => ({
            text_decoration: { ...state.text_decoration, updating: false },
            music_decoration: { ...state.music_decoration, updating: false },
        }));
    }
}

function Reached(article: Article, cursor: TextPosition | undefined, through: TextPosition): boolean {
    if (!cursor) { return false; }
    const current = article.sections.findIndex(section => section.id === cursor.section_id);
    const target = article.sections.findIndex(section => section.id === through.section_id);
    return current >= 0 && target >= 0 && (current > target || current === target && cursor.offset >= through.offset);
}
