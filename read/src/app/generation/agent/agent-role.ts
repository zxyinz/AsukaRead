import type { AgentType } from './agent-type';

export interface AgentRole {
  type?: AgentType;
  personality?: string;
  avatar?: string;
  color?: string;
}
