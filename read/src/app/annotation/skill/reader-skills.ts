import coordinator from './coordinator.skill.md?raw';
import worker from './worker.skill.md?raw';
import { AgentType } from '../../generation/agent/agent-type';
import annotation from './annotation.skill.md?raw';
import reference_rect from './reference-rect.skill.md?raw';
import reference_context from './reference-context.skill.md?raw';
import novel from './novel.skill.md?raw';
import paper from './paper.skill.md?raw';
import textbook from './textbook.skill.md?raw';
import other from './other.skill.md?raw';
import { DocumentType } from '../type/document-type';
import type { LLMSkill } from '../../generation/skill/llm-skill';

enum ReaderSkillGroup {
    ANNOTATION = 'annotation',
    DOCUMENT = 'document',
    ROLE = 'role',
}

const annotation_skill: LLMSkill = { name: '阅读注释', description: '维护有原文依据的三元组。', group: ReaderSkillGroup.ANNOTATION, content: annotation };
const document_skills: Record<DocumentType, LLMSkill> = {
    [DocumentType.NOVEL]: { name: '小说阅读', description: '整理叙事作品中已明确的信息。', group: ReaderSkillGroup.DOCUMENT, content: novel },
    [DocumentType.PAPER]: { name: '论文阅读', description: '整理研究基础、问题、概念、方法、评估与结论，保留证据及适用边界。', group: ReaderSkillGroup.DOCUMENT, content: paper },
    [DocumentType.TEXTBOOK]: { name: '教材阅读', description: '整理概念、知识、方法、材料、示例、练习及相关对象与事件，连接学习依赖和原文依据。', group: ReaderSkillGroup.DOCUMENT, content: textbook },
    [DocumentType.OTHER]: { name: '通用文章阅读', description: '整理有依据的实体、事件、知识、概念与要点，保留来源及不确定性。', group: ReaderSkillGroup.DOCUMENT, content: other },
};

const role_skills: Record<AgentType, LLMSkill> = {
    [AgentType.COORDINATOR]: { name: '协调者', description: '分配任务并核验图谱中的实际结果。', group: ReaderSkillGroup.ROLE, content: coordinator },
    [AgentType.WORKER]: { name: '工作者', description: '执行分配的任务并实时写入三元组。', group: ReaderSkillGroup.ROLE, content: worker },
};

/** 组合通用协议、文档分析要求和当前角色职责。 */
export function ReaderSkills(document_type: DocumentType, role: AgentType, page_images: boolean): LLMSkill[] {
    const reference_skill: LLMSkill = { name: '原文引用', description: '按当前原文形式定位事实证据。',
        group: ReaderSkillGroup.ANNOTATION, content: page_images ? reference_rect : reference_context };
    return [annotation_skill, reference_skill, document_skills[document_type], role_skills[role]];
}
