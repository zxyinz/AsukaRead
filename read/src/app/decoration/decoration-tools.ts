import type { ArticleSection } from '../article/article';
import { Failure, Success, type Result } from '../common/result';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder, type Status } from '../common/status';
import { GenerateUUID, type UUID } from '../common/uuid';
import type { LLMToolDefine } from '../generation/tool/llm-tool';
import { GetParagraphs, ResolveAnnotationLocation } from '../annotation/location';
import type { AnnotationContent, AnnotationLocation } from '../annotation/type/types';
import type { MusicOverview } from './music-overview';
import type { MusicReadingSession } from './music-reading';
import {
    CompareDecorationLocations, DecorationType, MusicDecorationKind, MusicThemeScope, TextDecorationTreatment,
    type Decoration, type DecorationItem, type DecorationRange, type MusicDecoration,
} from './decoration';

const maximum_music_tracks = 20;
const maximum_character_tracks = 2;

interface DecorationInput {
    title: string;
    analysis: string;
    metadata: Decoration['metadata'];
    ranges: DecorationRange[];
}

interface DecorationWriteResult {
    accepted: number;
    total: number;
    ids: { type: DecorationType; id: UUID }[];
}

export interface DecorationRuntime {
    context: DecorationToolContext;
}

const coordinate_schema = { type: 'object', properties: {
    section_id: { type: 'integer', minimum: 1 }, paragraph_id: { type: 'integer', minimum: 1 },
}, required: ['section_id', 'paragraph_id'], additionalProperties: false };
const ranges_schema = { type: 'array', description: '应用范围，包含首尾段落。', minItems: 1, items: { type: 'object', properties: {
    start: coordinate_schema, end: coordinate_schema,
}, required: ['start', 'end'], additionalProperties: false } };
const text_schema = { type: 'string', minLength: 1, pattern: '\\S' };
const text_list_schema = { type: 'array', items: text_schema };
const text_metadata = { type: 'object', properties: {
    quote: text_schema, treatment: { type: 'string', enum: Object.values(TextDecorationTreatment) }, style: text_schema,
}, required: ['quote', 'treatment', 'style'], additionalProperties: false };
const music_metadata = { type: 'object', properties: {
    kind: { type: 'string', enum: [MusicDecorationKind.THEME, MusicDecorationKind.CUE],
        description: 'theme 定义背景音乐，cue 引用已有音乐并指定播放范围。' },
    scope: { type: 'string', enum: Object.values(MusicThemeScope) },
    subject: { type: 'string' }, motif: text_schema, theme_id: text_schema,
    variant: text_schema, sound_effect_ids: { ...text_list_schema, maxItems: 0 },
    mood: text_list_schema, instruments: text_list_schema, tempo: text_schema, dynamics: text_schema,
    transition: text_schema, prompt: text_schema,
}, required: ['kind', 'mood', 'instruments', 'tempo', 'dynamics', 'transition', 'prompt'], additionalProperties: false };

/** 为文字和音乐任务分别提供允许查询和写入的装饰类型。 */
export function DecorationTools(type: DecorationType): LLMToolDefine<DecorationRuntime>[] {
    const is_text = type === DecorationType.TEXT;
    return [
        {
            tool: {
                name: 'ReadDecorations', group: 'decoration', description: '读取指定类型的装饰方案。',
                input_schema: { type: 'object', properties: { type: { type: 'string', enum: [type] } },
                    required: ['type'], additionalProperties: false },
            },
            callback: (_parameters, runtime) => SuccessStatusBuilder(runtime.context.ReadDecorations()),
        },
        {
            tool: {
                name: is_text ? 'WriteTextDecorations' : 'WriteMusicDecorations', group: 'decoration',
                description: is_text ? '保存文字装饰方案。' : '保存背景音乐主题或播放安排。',
                input_schema: { type: 'object', properties: { decorations: { type: 'array', items: {
                    type: 'object', properties: {
                        title: text_schema, analysis: { type: 'string' }, metadata: is_text ? text_metadata : music_metadata,
                        ranges: ranges_schema,
                    }, required: ['title', 'analysis', 'metadata', 'ranges'], additionalProperties: false,
                } } }, required: ['decorations'], additionalProperties: false },
            },
            callback: (parameters, runtime) => runtime.context.WriteDecorations(parameters.decorations),
        },
    ];
}

export type DecorationTask =
    | { type: DecorationType.TEXT; content: AnnotationContent }
    | { type: DecorationType.MUSIC; overview: MusicOverview; reading?: MusicReadingSession };

/** 校验每次工具写入，并立即发布装饰。 */
export class DecorationToolContext {
    private pending: DecorationItem[];
    private total = 0;
    private has_written = false;
    private written_read_count = 0;

    constructor(private readonly task: DecorationTask, existing: DecorationItem[], private readonly sections: readonly ArticleSection[],
        private readonly publish: (decorations: DecorationItem[]) => void) {
        this.pending = existing;
    }

    get complete(): boolean {
        if (this.task.type === DecorationType.MUSIC && this.task.reading) {
            return this.has_written && this.written_read_count === this.task.reading.read_in_run.size;
        }
        return this.has_written;
    }

    private ValidateRanges(decoration: Decoration, ranges: DecorationRange[]): Result<void> {
        let previous_end: AnnotationLocation | undefined;
        for (const range of ranges) {
            const { start, end } = range;
            if (!ResolveAnnotationLocation(start, this.sections) || !ResolveAnnotationLocation(end, this.sections)) {
                return Failure('Decoration ranges must use valid paragraph coordinates.');
            }
            if (CompareDecorationLocations(start, end) > 0) { return Failure('A decoration range must end at or after its start.'); }
            if (previous_end && CompareDecorationLocations(start, previous_end) <= 0) {
                return Failure('Decoration ranges must be disjoint.');
            }
            previous_end = end;

            if (decoration.type === DecorationType.TEXT && this.task.type === DecorationType.TEXT) {
                const result = this.ValidateQuote(range, decoration.metadata.quote, this.task.content);
                if (!result.ok) { return result; }
            }
            if (this.task.type === DecorationType.MUSIC && this.task.reading) {
                for (let chapter = start.section_id; chapter <= end.section_id; chapter++) {
                    if (!this.task.reading.read_in_run.has(chapter)) {
                        return Failure('ReadContent must read every chapter covered by a music cue before writing it.');
                    }
                }
            }
        }
        return Success(undefined);
    }

    /** 引用的文字必须同时出现在原文和本次提交给模型的段落内。 */
    private ValidateQuote(range: DecorationRange, quote: string, content: AnnotationContent): Result<void> {
        const source: string[] = [];
        const message: string[] = [];
        for (let section_id = range.start.section_id; section_id <= range.end.section_id; section_id++) {
            const section = this.sections[section_id - 1];
            const paragraphs = GetParagraphs(section).filter(paragraph =>
                (section_id !== range.start.section_id || paragraph.paragraph_id >= range.start.paragraph_id)
                && (section_id !== range.end.section_id || paragraph.paragraph_id <= range.end.paragraph_id));
            if (!paragraphs.length) { continue; }
            const texts: string[] = [];
            for (const [index, paragraph] of paragraphs.entries()) {
                const supplied = content.paragraphs.find(item => item.location.section_id === section_id
                    && item.location.paragraph_id === paragraph.paragraph_id);
                if (!supplied) { return Failure('Every decoration range paragraph must belong to the current content message.'); }
                const separator = index ? section.content.slice(paragraphs[index - 1].end, paragraph.start) : '';
                texts.push(separator + supplied.text);
            }
            source.push(section.content.slice(paragraphs[0].start, paragraphs.at(-1)!.end));
            message.push(texts.join(''));
        }
        if (!source.join('\n\n').includes(quote) || !message.join('\n\n').includes(quote)) {
            return Failure('A text decoration quote must occur exactly within every declared source range.');
        }
        return Success(undefined);
    }

    private ValidateCue(cue: MusicDecoration['metadata'], ranges: readonly DecorationRange[]): Result<void> {
        if (cue.kind !== MusicDecorationKind.CUE || !cue.theme_id || !cue.variant) {
            return Failure('The music application stage requires a cue with a theme and a variant.');
        }
        if (cue.scope || cue.subject !== undefined || cue.motif) { return Failure('Theme fields cannot be applied to a cue.'); }
        const definition = this.pending.find(item => item.id === cue.theme_id);
        const track = definition?.decoration;
        const is_theme = track?.type === DecorationType.MUSIC && track.metadata.kind === MusicDecorationKind.THEME;
        if (!definition || !is_theme) { return Failure('A music cue must reference an existing theme definition.'); }
        const original = track.metadata;
        const has_changes = cue.prompt !== original.prompt || cue.tempo !== original.tempo
            || JSON.stringify([...cue.instruments].sort()) !== JSON.stringify([...original.instruments].sort());
        if (has_changes) {
            return Failure('A music cue must reuse the planned track prompt, tempo and instruments.');
        }
        const introduced = definition.ranges[0].start;
        if (CompareDecorationLocations(introduced, ranges[0].start) > 0) {
            return Failure('A music cue cannot use a definition introduced in a later paragraph.');
        }
        return Success(undefined);
    }

    /** 应用配乐时返回完整曲库和上一条播放安排。 */
    ReadDecorations(): readonly DecorationItem[] {
        if (this.task.type !== DecorationType.MUSIC || !this.task.reading) { return this.pending; }
        const library: DecorationItem[] = [];
        let previous: DecorationItem | undefined;
        let latest: AnnotationLocation | undefined;
        for (const item of this.pending) {
            if (item.decoration.type !== DecorationType.MUSIC) { continue; }
            if (item.decoration.metadata.kind === MusicDecorationKind.THEME) {
                library.push(item);
                continue;
            }
            const end = item.ranges.at(-1)!.end;
            if (!latest || CompareDecorationLocations(end, latest) >= 0) {
                previous = item;
                latest = end;
            }
        }
        if (previous) { library.push(previous); }
        return library;
    }

    WriteDecorations(decorations: DecorationInput[]): Status<DecorationWriteResult> {
        const { type } = this.task;
        const reading = this.task.type === DecorationType.MUSIC ? this.task.reading : undefined;
        if (reading && !reading.has_progress) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, 'Read at least one unapplied chapter before writing music cues.');
        }
        const pending = [...this.pending];
        const ids: DecorationWriteResult['ids'] = [];
        for (const input of decorations) {
            const { title, analysis, metadata } = input;
            const ranges = [...input.ranges].sort((left, right) => CompareDecorationLocations(left.start, right.start));
            const decoration = { type, title, analysis, metadata } as Decoration;
            const validation = this.ValidateRanges(decoration, ranges);
            if (!validation.ok) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, validation.error); }
            if (decoration.type === DecorationType.MUSIC && this.task.type === DecorationType.MUSIC) {
                const result = reading ? this.ValidateCue(decoration.metadata, ranges)
                    : ValidateTheme(decoration.metadata, ranges, this.task.overview);
                if (!result.ok) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, result.error); }
            }

            const key = JSON.stringify([decoration, ranges]);
            const existing = pending.find(item => JSON.stringify([item.decoration, item.ranges]) === key);
            const item = existing ?? { id: GenerateUUID(type), decoration, ranges };
            if (!existing) { pending.push(item); }
            ids.push({ type, id: item.id });
        }
        if (type === DecorationType.MUSIC && !reading) {
            const budget = ValidateMusicBudget(pending);
            if (!budget.ok) { return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, budget.error); }
        }

        this.pending = pending;
        this.publish(pending);
        this.total += decorations.length;
        this.has_written = true;
        this.written_read_count = reading?.read_in_run.size ?? 0;
        return SuccessStatusBuilder({ accepted: decorations.length, total: this.total, ids });
    }
}

function ValidateTheme(theme: MusicDecoration['metadata'], ranges: readonly DecorationRange[], overview: MusicOverview): Result<void> {
    if (theme.kind !== MusicDecorationKind.THEME || !theme.scope || !theme.motif) {
        return Failure('The library requires a theme with a scope and a motif.');
    }
    if (theme.theme_id || theme.variant || theme.sound_effect_ids) { return Failure('Cue fields cannot be applied to a theme.'); }
    if (theme.scope === MusicThemeScope.GENERAL) { return Success(undefined); }
    const subjects = theme.scope === MusicThemeScope.CHARACTER ? overview.main_characters : overview.major_scenes;
    const subject = subjects.find(item => item.name === theme.subject);
    if (!subject) { return Failure('Dedicated music must use a major character or scene name from the full-novel overview.'); }
    if (CompareDecorationLocations(ranges[0].start, subject.first_appearance) < 0) {
        return Failure('Dedicated music cannot be introduced before its subject first appears in the novel.');
    }
    return Success(undefined);
}

function ValidateMusicBudget(items: readonly DecorationItem[]): Result<void> {
    if (items.length > maximum_music_tracks) {
        return Failure(`A novel can have at most ${maximum_music_tracks} background music tracks.`);
    }
    const character_counts = new Map<string, number>();
    for (const { decoration } of items) {
        if (decoration.type !== DecorationType.MUSIC || decoration.metadata.scope !== MusicThemeScope.CHARACTER) { continue; }
        const subject = decoration.metadata.subject!.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
        const count = (character_counts.get(subject) ?? 0) + 1;
        if (count > maximum_character_tracks) {
            return Failure(`A character can have at most ${maximum_character_tracks} background music themes.`);
        }
        character_counts.set(subject, count);
    }
    return Success(undefined);
}
