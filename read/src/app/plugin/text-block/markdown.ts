import { Marked } from 'marked';
import { ValidateSchema } from '../../generation/tool/llm-tool-schema';
import { map_schema } from '../map/schema';
import type { MapData } from '../map/type';
import { ValidateMapData } from '../map/validation';
import { ParseLatex } from '../../viewer/markdown/latex';

/** 文本卡使用独立的 Markdown 语法，公式在分词时解析一次。 */
export const text_block_markdown = new Marked({
    // 论文中的单个波浪线表示近似值。
    tokenizer: {
        del(source) {
            if (source.startsWith('~~')) { return false; }
            return undefined;
        },
    },
    extensions: [
        {
            name: 'image_gallery',
            level: 'block',
            start: source => source.indexOf('<image-gallery>'),
            tokenizer(source) {
                const match = /^<image-gallery>([\s\S]*?)<\/image-gallery>/u.exec(source);
                if (!match) { return; }
                const images = [];
                for (const image of match[1].matchAll(/<image>([\s\S]*?)<\/image>/gu)) {
                    const [url, credit] = image[1].trim().split(/\s*\n\s*/, 2);
                    if (!url) { continue; }
                    const source = credit ? this.lexer.inlineTokens(credit)[0] : undefined;
                    images.push({ url, source: source?.type === 'link' ? source : undefined });
                }
                return { type: 'image_gallery', raw: match[0], images };
            },
        },
        {
            name: 'map',
            level: 'block',
            start: source => source.indexOf('<map>'),
            tokenizer(source) {
                const match = /^<map>([\s\S]*?)<\/map>/u.exec(source);
                if (!match) { return; }
                const raw = match[0];
                let data: MapData;
                try {
                    data = JSON.parse(match[1]);
                } catch {
                    return { type: 'map', raw };
                }
                if (ValidateSchema(map_schema, data).length || ValidateMapData(data).length) {
                    return { type: 'map', raw };
                }
                return { type: 'map', raw, data };
            },
        },
        {
            name: 'display_math',
            level: 'block',
            start: source => source.indexOf('$$'),
            tokenizer(source) {
                const match = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/u.exec(source);
                if (!match) { return; }
                return { type: 'display_math', raw: match[0], text: match[1], nodes: ParseLatex(match[1]).children };
            },
        },
        {
            name: 'inline_math',
            level: 'inline',
            start: source => source.indexOf('$'),
            tokenizer(source) {
                const match = /^\$(?!\$)((?:\\.|[^$\n\\])+)\$/u.exec(source);
                if (!match) { return; }
                return { type: 'inline_math', raw: match[0], text: match[1], nodes: ParseLatex(match[1]).children };
            },
        },
        {
            name: 'annotation',
            level: 'inline',
            start: source => source.search(/==|<su[bp]>/u),
            tokenizer(source) {
                const match = /^(?:==(.+?)==|<(sup|sub)>(.+?)<\/\2>)/u.exec(source);
                if (!match) { return; }
                return { type: match[2] ?? 'highlight', raw: match[0], tokens: this.lexer.inlineTokens(match[1] ?? match[3]) };
            },
        },
    ],
});
