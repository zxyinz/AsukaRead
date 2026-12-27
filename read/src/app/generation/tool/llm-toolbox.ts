import type { LLMSkill } from '../skill/llm-skill';
import { Failure, type Result } from '../../common/result';
import { LLMToolRegistry } from './llm-tool-registry';
import { ToolExecution } from './tool-execution';
import type {
  LLMTool,
  LLMToolCall,
  LLMToolDefine,
  LLMToolExecutionContext,
  LLMToolResult,
} from './llm-tool';

export class LLMToolbox<T = unknown> {
  private readonly registry = new LLMToolRegistry<T>();
  private readonly disabled_tools = new Set<string>();
  readonly registration: Result<void>;

  constructor(
    private readonly definitions: readonly LLMToolDefine<T>[],
    private readonly runtime: T,
    private readonly skills: readonly LLMSkill[] = [],
  ) {
    this.registration = this.registry.Register(definitions);
  }

  Fork(copy_tools: boolean, copy_skills: boolean): LLMToolbox<T> {
    const definitions = copy_tools
      ? this.definitions.filter(({ tool }) => !this.disabled_tools.has(tool.name))
      : [];
    return new LLMToolbox(definitions, this.runtime, copy_skills ? this.skills : []);
  }

  ListSkills(): readonly LLMSkill[] {
    return this.skills;
  }

  ListTool(): LLMTool[] {
    return this.registry.List().filter((tool) => !this.disabled_tools.has(tool.name));
  }

  GetTool(name: string): LLMToolDefine<T> | undefined {
    return this.disabled_tools.has(name) ? undefined : this.registry.Get(name);
  }

  AddTool(name: string): Result<void> {
    if (!this.registry.Get(name)) {
      return Failure(`Unknown tool: ${name}.`);
    }
    this.disabled_tools.delete(name);
    return this.registration;
  }

  RemoveTool(name: string): void {
    this.disabled_tools.add(name);
  }

  Execute(call: LLMToolCall, context: LLMToolExecutionContext): Promise<LLMToolResult> {
    return new ToolExecution(call, context).Execute(this.GetTool(call.name), this.runtime);
  }
}
