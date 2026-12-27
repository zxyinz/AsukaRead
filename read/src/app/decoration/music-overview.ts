import type { ArticleSection } from '../article/article';
import type { AnnotationLocation } from '../annotation/type/types';
import { ResolveAnnotationLocation } from '../annotation/location';
import { ErrorStatusBuilder, StatusCode, SuccessStatusBuilder, type Status } from '../common/status';
import { LLMPromptCombiner } from '../generation/agent/prompt/llm-prompt-combiner';
import type { LLMToolDefine } from '../generation/tool/llm-tool';
import type { MusicReadingSession } from './music-reading';
import common from '../assistant/prompt/common.md?raw';
import overview from './prompts/music-overview.md?raw';
import article_tools from './prompts/article-tools.md?raw';

export interface MusicOverview {
    summary: string;
    general_theme: string;
    main_characters: { name: string; description: string; first_appearance: AnnotationLocation }[];
    major_events: { title: string; description: string; location: AnnotationLocation }[];
    major_scenes: { name: string; description: string; first_appearance: AnnotationLocation }[];
}

const coordinate_schema = { type: 'object', properties: {
    section_id: { type: 'integer', minimum: 1 }, paragraph_id: { type: 'integer', minimum: 1 },
}, required: ['section_id', 'paragraph_id'], additionalProperties: false };
const text_schema = { type: 'string', minLength: 1, pattern: '\\S' };

function EntriesSchema(label: string, coordinate: string): Record<string, unknown> {
    return { type: 'array', items: { type: 'object', properties: {
        [label]: text_schema, description: text_schema, [coordinate]: coordinate_schema,
    }, required: [label, 'description', coordinate], additionalProperties: false } };
}

export const write_music_overview: LLMToolDefine<MusicOverviewContext> = {
    tool: {
        name: 'WriteMusicOverview', group: 'decoration',
        description: '保存小说概览，包含摘要、主题、人物、事件和场景。',
        input_schema: { type: 'object', properties: { overview: { type: 'object', properties: {
            summary: text_schema, general_theme: text_schema,
            main_characters: EntriesSchema('name', 'first_appearance'),
            major_events: EntriesSchema('title', 'location'),
            major_scenes: EntriesSchema('name', 'first_appearance'),
        }, required: ['summary', 'general_theme', 'main_characters', 'major_events', 'major_scenes'],
        additionalProperties: false } }, required: ['overview'], additionalProperties: false },
    },
    callback: (parameters, context) => context.WriteOverview(parameters.overview),
};

/** 小说概览只能引用已读章节，继续阅读后需要再次保存概览。 */
export class MusicOverviewContext {
    private saved_count = 0;
    overview?: MusicOverview;

    constructor(readonly reader: MusicReadingSession, private readonly sections: readonly ArticleSection[],
        private readonly publish: (overview: MusicOverview) => void) {}

    get complete(): boolean { return !!this.overview && this.saved_count === this.reader.read_in_run.size; }

    WriteOverview(value: MusicOverview): Status<{ accepted: boolean }> {
        if (!this.reader.has_progress) {
            return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, 'Read at least one unread chapter before saving the music overview.');
        }
        for (const entries of [value.main_characters, value.major_events, value.major_scenes]) {
            const names = new Set<string>();
            for (const entry of entries) {
                const name = 'name' in entry ? entry.name : entry.title;
                const normalized = name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
                if (names.has(normalized)) {
                    return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, 'Music overview entries must have unique names or titles.');
                }
                names.add(normalized);
                const location = 'location' in entry ? entry.location : entry.first_appearance;
                if (!this.reader.HasRead(location.section_id) || !ResolveAnnotationLocation(location, this.sections)) {
                    return ErrorStatusBuilder(StatusCode.INVALID_ARGUMENT, 'Music overview coordinates must refer to paragraphs already read.');
                }
            }
        }
        this.overview = value;
        this.publish(value);
        this.saved_count = this.reader.read_in_run.size;
        return SuccessStatusBuilder({ accepted: true });
    }
}

export const music_overview_instructions = LLMPromptCombiner.Compose([common, overview, article_tools]);
