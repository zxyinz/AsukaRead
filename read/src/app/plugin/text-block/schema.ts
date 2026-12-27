export const text_block_schema: Record<string, unknown> = {
    type: 'object',
    properties: { title: { type: 'string', minLength: 1 }, text: { type: 'string' } },
    required: ['title', 'text'],
    additionalProperties: false,
};
