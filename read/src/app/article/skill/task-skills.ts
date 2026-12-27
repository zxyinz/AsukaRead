import { AgentType } from '../../generation/agent/agent-type';
import type { LLMSkill } from '../../generation/skill/llm-skill';
import coordinator from './task-coordinator.skill.md?raw';
import worker from './task-worker.skill.md?raw';

export function ArticleTaskSkills(role: AgentType): LLMSkill[] {
    return [{ name: role === AgentType.COORDINATOR ? '插件任务协调者' : '插件任务工作者',
        description: '依据文章和已保存的要求，尽力生成并检查插件数据。', group: 'article-task',
        content: role === AgentType.COORDINATOR ? coordinator : worker }];
}
