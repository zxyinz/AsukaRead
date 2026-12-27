export enum LLMDecisionType {
  CHOICE = 'choice',
  REFUSAL = 'refusal',
}

export interface LLMChoiceRequest {
  input: string;
  questions: readonly {
    name: string;
    instructions: string;
    choices: readonly { value: string; description: string }[];
  }[];
}
