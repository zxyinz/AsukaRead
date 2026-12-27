import { Failure, Success, type Result } from '../../common/result';
import type { LLMTool, LLMToolDefine } from './llm-tool';

/** 按注册顺序保存工具，每个工具只绑定本次任务的运行环境。 */
export class LLMToolRegistry<T> {
  private readonly tools = new Map<string, LLMToolDefine<T>>();

  Register(additions: readonly LLMToolDefine<T>[]): Result<void> {
    const names = new Set(this.tools.keys());
    for (const { tool } of additions) {
      if (names.has(tool.name)) {
        return Failure(`Tool "${tool.name}" is already registered.`);
      }
      names.add(tool.name);
    }
    for (const definition of additions) {
      this.tools.set(definition.tool.name, definition);
    }
    return Success(undefined);
  }

  Get(name: string): LLMToolDefine<T> | undefined {
    return this.tools.get(name);
  }

  List(groups?: readonly string[]): LLMTool[] {
    const tools = Array.from(this.tools.values(), (definition) => definition.tool);
    return groups ? tools.filter((tool) => groups.includes(tool.group)) : tools;
  }
}
