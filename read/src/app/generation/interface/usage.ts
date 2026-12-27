export interface LLMModel {
  id: string;
  display_name?: string;
  description?: string;
  context_capacity?: number;
  output_capacity?: number;
}

export interface LLMUsage {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
}
