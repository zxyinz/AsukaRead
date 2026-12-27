/** Responses 消息中可交错排列的文字和图片。 */
export type LLMInputContent =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; image_url: string; detail?: 'auto' | 'low' | 'high' };
