import type { LLMApi } from '../interface/provider';
import type { LLMMessage } from '../interface/message';
import type { LLMToolbox } from '../tool/llm-toolbox';
import type { AgentRole } from './agent-role';
import type { AgentKnowledgeSnapshot } from './knowledge/agent-runtime-knowledge';

export interface AgentSnapshot {
  name: string;
  role: AgentRole;
  transport?: LLMApi;
  toolbox: LLMToolbox<any>;
  knowledge: AgentKnowledgeSnapshot;
  messages: LLMMessage[];
}
