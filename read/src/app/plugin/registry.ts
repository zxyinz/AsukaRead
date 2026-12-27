import { computed, Injectable, signal } from '@angular/core';
import { Failure, Success, type Result } from '../common/result';
import type { LLMSkill } from '../generation/skill/llm-skill';
import plugin_skill_content from './plugin.skill.md?raw';
import { QuestionnaireComponent } from './questionnaire/questionnaire';
import questionnaire_skill_content from './questionnaire/questionnaire.skill.md?raw';
import { questionnaire_schema } from './questionnaire/schema';
import { TextBlockComponent } from './text-block/text-block';
import text_block_skill_content from './text-block/text-block.skill.md?raw';
import { text_block_schema } from './text-block/schema';
import { MapComponent } from './map/map';
import map_skill_content from './map/map.skill.md?raw';
import { map_schema } from './map/schema';
import { TimelineComponent } from './timeline/timeline';
import timeline_skill_content from './timeline/timeline.skill.md?raw';
import { timeline_schema } from './timeline/schema';
import { ScriptUiComponent } from './script-ui/script-ui';
import script_ui_skill_content from './script-ui/script-ui.skill.md?raw';
import { script_ui_schema } from './script-ui/schema';
import { PluginName, type PluginDefinition } from './type';

const plugin_skill: LLMSkill = {
    name: '文章插件任务', description: '登记文章内的插件任务、关联页边位置，并按任务 ID 生成和修改数据。',
    group: 'plugin', content: plugin_skill_content,
};

/** 注册插件定义，提供组件、数据格式和技能。 */
@Injectable({ providedIn: 'root' })
export class PluginRegistry {
    private readonly registered_plugins = signal<ReadonlyMap<string, PluginDefinition>>(new Map([
        [PluginName.QUESTIONNAIRE, {
            name: PluginName.QUESTIONNAIRE, component: QuestionnaireComponent, data_schema: questionnaire_schema,
            skill: { name: '问卷', description: '创建判断、单选、多选和简答问卷。', group: 'plugin', content: questionnaire_skill_content },
        }],
        [PluginName.TEXT_BLOCK, {
            name: PluginName.TEXT_BLOCK, component: TextBlockComponent, data_schema: text_block_schema,
            skill: { name: '文本块', description: '创建 Markdown 文本内容。', group: 'plugin', content: text_block_skill_content },
        }],
        [PluginName.MAP, {
            name: PluginName.MAP, component: MapComponent, data_schema: map_schema,
            skill: { name: '地图', description: '使用 Google Maps 展示地点、路径及地理关系。', group: 'plugin', content: map_skill_content },
        }],
        [PluginName.TIMELINE, {
            name: PluginName.TIMELINE, component: TimelineComponent, data_schema: timeline_schema,
            skill: { name: '时间线', description: '按时间展示人物、国家等实体的事件和状态变化。', group: 'plugin', content: timeline_skill_content },
        }],
        [PluginName.SCRIPT_UI, {
            name: PluginName.SCRIPT_UI, component: ScriptUiComponent, data_schema: script_ui_schema,
            skill: { name: '交互应用', description: '在独立沙箱运行 HTML、CSS、JavaScript 小应用，可使用 Three.js。', group: 'plugin', content: script_ui_skill_content },
        }],
    ]));

    readonly plugins = this.registered_plugins.asReadonly();
    readonly skills = computed(() => [plugin_skill, ...Array.from(this.plugins().values(), plugin => plugin.skill)]);

    RegisterPlugin(plugin: PluginDefinition): Result<void> {
        if (this.plugins().has(plugin.name)) { return Failure(`插件已注册：${plugin.name}`); }
        this.registered_plugins.update(plugins => new Map(plugins).set(plugin.name, plugin));
        return Success(undefined);
    }
}
