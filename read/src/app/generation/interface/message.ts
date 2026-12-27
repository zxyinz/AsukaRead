import type { LLMInputContent } from './content';

export enum LLMRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system',
  DEVELOPER = 'developer',
  TOOL = 'tool',
}

export enum LLMMessageType {
  MESSAGE = 'message',
  FUNCTION_CALL = 'function_call',
  FUNCTION_CALL_OUTPUT = 'function_call_output',
  REASONING = 'reasoning',
}

// 服务商的签名和其他附加字段随原消息保留。
export type LLMMessage = Record<string, unknown> &
  (
    | {
        type?: LLMMessageType.MESSAGE;
        role: LLMRole;
        content: string | readonly (LLMInputContent | Record<string, unknown>)[];
      }
    | { type: LLMMessageType.FUNCTION_CALL; call_id: string; name: string; arguments: string }
    | { type: LLMMessageType.FUNCTION_CALL_OUTPUT; call_id: string; output: string }
    | { type: LLMMessageType.REASONING }
  );
