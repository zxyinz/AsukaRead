import { APIKeyType, GetKey } from '../../../key';
import { LLMProvider } from './provider';

/** Provider credentials come directly from the shared constants. */
export function InternalLLMKey(provider: LLMProvider): string {
  switch (provider) {
    case LLMProvider.GPT:
      return GetKey(APIKeyType.OPENAI).trim();
    case LLMProvider.LOCAL:
      return '';
    default:
      return '';
  }
}
