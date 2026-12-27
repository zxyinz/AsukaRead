import { LLMPromptCombiner } from '../generation/agent/prompt/llm-prompt-combiner';
import common from '../assistant/prompt/common.md?raw';
import text from '../assistant/prompt/text.md?raw';
import novel_editor from './prompts/novel-editor.md?raw';
import music_creator from './prompts/music-creator.md?raw';
import music_library from './prompts/music-library.md?raw';
import music_cues from './prompts/music-cues.md?raw';
import decoration_tools from './prompts/decoration-tools.md?raw';
import article_tools from './prompts/article-tools.md?raw';
import { DecorationType } from './decoration';

/** 根据装饰类型选择创作提示和可用工具。 */
export function BuildNovelDecorationInstructions(type: DecorationType): string {
    const assignment = `依据以下小说正文创作装饰方案。负责的装饰类型仅为 ${type}。`;
    const write_tool = type === DecorationType.TEXT ? 'WriteTextDecorations' : 'WriteMusicDecorations';
    return LLMPromptCombiner.Compose([common, text, assignment, type === DecorationType.TEXT ? novel_editor : music_creator,
        ...(type === DecorationType.MUSIC ? [article_tools] : []), decoration_tools],
        { decoration_type: type, write_tool });
}

export function BuildMusicLibraryInstructions(): string {
    return LLMPromptCombiner.Compose([BuildNovelDecorationInstructions(DecorationType.MUSIC), music_library]);
}

export function BuildMusicCueInstructions(): string {
    return LLMPromptCombiner.Compose([BuildNovelDecorationInstructions(DecorationType.MUSIC), music_cues]);
}
