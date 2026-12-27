import type { Type } from '@angular/core';
import type { LLMSkill } from '../generation/skill/llm-skill';
import type { QuestionnaireData } from './questionnaire/type';
import type { TextBlockData } from './text-block/type';
import type { MapData } from './map/type';
import type { TimelineData } from './timeline/type';
import type { ScriptUiData } from './script-ui/type';

export enum PluginName {
    QUESTIONNAIRE = 'questionnaire',
    TEXT_BLOCK = 'text-block',
    MAP = 'map',
    TIMELINE = 'timeline',
    SCRIPT_UI = 'script-ui',
}

export enum PluginEditOperation {
    SET = 'set',
    APPEND = 'append',
    REMOVE = 'remove',
    REPLACE_TEXT = 'replace_text',
}

export interface PluginEdit {
    op: PluginEditOperation;
    path: string;
    value?: unknown;
    old_text?: string;
    new_text?: string;
}

export interface PluginData {
    [PluginName.QUESTIONNAIRE]: QuestionnaireData;
    [PluginName.TEXT_BLOCK]: TextBlockData;
    [PluginName.MAP]: MapData;
    [PluginName.TIMELINE]: TimelineData;
    [PluginName.SCRIPT_UI]: ScriptUiData;
}

export interface PluginDefinition {
    name: PluginName;
    skill: LLMSkill;
    data_schema: Record<string, unknown>;
    component?: Type<unknown>;
}
