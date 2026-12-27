import type { UUID } from '../common/uuid';
import type { ArticleSection } from '../article/article';
import { ResolveAnnotationLocation } from '../annotation/location';
import type { AnnotationLocation, TextPosition } from '../annotation/type/types';

export enum DecorationType {
    TEXT = 'text_decoration',
    MUSIC = 'music_decoration',
}

export const decoration_types = Object.values(DecorationType);

export enum TextDecorationTreatment {
    INSCRIPTION = 'inscription',
    SEAL_SCRIPT = 'seal_script',
    MANUSCRIPT = 'manuscript',
    FOREIGN_SCRIPT = 'foreign_script',
    INCANTATION = 'incantation',
}

export enum MusicDecorationKind {
    THEME = 'theme',
    SOUND_EFFECT = 'sound_effect',
    CUE = 'cue',
}

export enum MusicThemeScope {
    GENERAL = 'general',
    CHARACTER = 'character',
    SCENE = 'scene',
}

export interface BaseDecoration {
    type: DecorationType;
    title: string;
    analysis: string;
}

export interface TextDecoration extends BaseDecoration {
    type: DecorationType.TEXT;
    metadata: { quote: string; treatment: TextDecorationTreatment; style: string };
}

export interface MusicDecoration extends BaseDecoration {
    type: DecorationType.MUSIC;
    metadata: {
        kind: MusicDecorationKind;
        scope?: MusicThemeScope;
        subject?: string;
        motif?: string;
        theme_id?: UUID;
        variant?: string;
        sound_effect_ids?: UUID[];
        mood: string[];
        instruments: string[];
        tempo: string;
        dynamics: string;
        transition: string;
        prompt: string;
    };
}

export type Decoration = TextDecoration | MusicDecoration;

/** 每个范围包含首尾段落。 */
export interface DecorationRange {
    start: AnnotationLocation;
    end: AnnotationLocation;
}

export interface DecorationItem {
    id: UUID;
    decoration: Decoration;
    ranges: DecorationRange[];
}

export type ReadableDecoration = Decoration & { id: UUID; ranges: DecorationRange[] };

export interface DecorationTypeState {
    decorations: DecorationItem[];
    updating: boolean;
    processed_until?: TextPosition;
    error: string;
}

export function IsDecorationType(type: string): type is DecorationType {
    return decoration_types.includes(type as DecorationType);
}

export function IsMusicDefinition(decoration: MusicDecoration): boolean {
    return decoration.metadata.kind === MusicDecorationKind.THEME || decoration.metadata.kind === MusicDecorationKind.SOUND_EFFECT;
}

export function CompareDecorationLocations(left: AnnotationLocation, right: AnnotationLocation): number {
    return left.section_id - right.section_id || left.paragraph_id - right.paragraph_id;
}

/** 根据阅读进度展示当前章节已经出现的装饰。 */
export function ReadableDecorations(items: readonly DecorationItem[], position: TextPosition | undefined,
    sections: readonly ArticleSection[], chapter_id = position?.section_id): ReadableDecoration[] {
    if (!position || !chapter_id) { return []; }
    const current = sections.findIndex(section => section.id === position.section_id);
    const selected = sections.findIndex(section => section.id === chapter_id);
    const is_invalid = current < 0 || selected < 0 || selected > current || !Number.isSafeInteger(position.offset)
        || position.offset < 0 || position.offset > sections[current].content.length;
    if (is_invalid) { return []; }
    return items.flatMap(item => {
        const ranges = item.ranges.filter(range => {
            const source = ResolveAnnotationLocation(range.start, sections);
            const end = ResolveAnnotationLocation(range.end, sections);
            if (!source || !end || CompareDecorationLocations(range.start, range.end) > 0) { return false; }
            const start = range.start.section_id - 1;
            return start < current || start === current && source.end <= position.offset;
        });
        if (!ranges.length) { return []; }
        const definition = item.decoration.type === DecorationType.MUSIC && IsMusicDefinition(item.decoration);
        const applicable: DecorationRange[] = [];
        const other: DecorationRange[] = [];
        for (const range of ranges) {
            const includes_chapter = range.start.section_id <= selected + 1 && range.end.section_id >= selected + 1;
            (includes_chapter ? applicable : other).push(range);
        }
        if (!definition && !applicable.length) { return []; }
        return [{ ...item.decoration, id: item.id, ranges: [...applicable, ...other] }];
    });
}
