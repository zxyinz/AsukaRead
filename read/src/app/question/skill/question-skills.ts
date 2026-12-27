import { AgentType } from '../../generation/agent/agent-type';
import type { LLMSkill } from '../../generation/skill/llm-skill';
import creation from './question-creation.skill.md?raw';
import coordinator from './coordinator.skill.md?raw';
import worker from './worker.skill.md?raw';
import evaluation from './evaluation.skill.md?raw';

export const question_evaluation_skill: LLMSkill = {
    name: '理解测评反馈', description: '依据原文评估已提交的答案，允许部分作答并提供具体反馈。',
    group: 'question', content: evaluation,
};

const creation_skill: LLMSkill = {
    name: '理解测评出题', description: '依据三元组和按需读取的原文，设计符合用户目标和难度的理解测评。',
    group: 'question', content: creation,
};

const role_skills: Record<AgentType, LLMSkill> = {
    [AgentType.COORDINATOR]: { name: '出题协调者', description: '分配出题任务并检查实际问卷质量。', group: 'role', content: coordinator },
    [AgentType.WORKER]: { name: '出题工作者', description: '依据测评目标创建和修订问卷。', group: 'role', content: worker },
};

/** 组合理解测评要求与当前出题角色职责。 */
export function QuestionSkills(role: AgentType): LLMSkill[] {
    return [creation_skill, role_skills[role]];
}
