import { Failure, Success, type Result } from '../../../common/result';
import { JsonObject, ReadEvents, SendRequest, type LLMEndpoint } from '../http';
import { ReadGeneration, ReadUsage } from '../response';
import { LLMReasoning } from '../../../generation/interface/request-option';
import { LLMResponseStatus, type LLMResponse, type TextDeltaHandler } from '../../../generation/interface/response';
import { LLMMessageType, type LLMMessage } from '../../../generation/interface/message';
import type { LLMFunctionCall } from '../../../generation/interface/tool-call';
import type { LLMRequest } from '../../../generation/interface/request';

/** 请求模型预测，并保留下一轮工具调用所需的输出。 */
export async function Predict(endpoint: LLMEndpoint, request: LLMRequest, signal?: AbortSignal,
    on_text_delta?: TextDeltaHandler): Promise<Result<LLMResponse>> {
    const effort = endpoint.reasoning ?? LLMReasoning.LOW;
    const include_summary = request.include_thinking && effort !== LLMReasoning.NONE;
    const response = await SendRequest(endpoint, 'responses', {
        model: endpoint.model,
        input: request.input,
        instructions: request.instructions,
        max_output_tokens: request.max_output_tokens,
        tools: request.tools?.map(tool => ({
            type: 'function',
            name: tool.name,
            description: tool.description,
            parameters: tool.input_schema,
            strict: false,
        })),
        tool_choice: request.tool_choice,
        include: ['reasoning.encrypted_content'],
        reasoning: effort === LLMReasoning.DEFAULT ? undefined : {
            effort, summary: include_summary ? 'auto' : undefined,
        },
        store: false,
        stream: !!on_text_delta,
    }, signal);
    if (!response.ok) {
        return response;
    }

    return ReadGeneration(endpoint, response.value, ReadGenerationStream, ParsePredictionResponse, signal, on_text_delta);
}

function ParsePredictionResponse(data: Record<string, unknown>): Result<LLMResponse> {
    const status = data['status'];
    const is_valid_status = status === LLMResponseStatus.COMPLETED || status === LLMResponseStatus.INCOMPLETE;
    if (!is_valid_status || !Array.isArray(data['output'])) {
        return Failure('The model server did not return a completed or incomplete response.');
    }

    const texts: string[] = [];
    const summaries: string[] = [];
    const refusals: string[] = [];
    const calls: LLMFunctionCall[] = [];
    const call_ids = new Set<string>();
    const output: LLMMessage[] = [];
    for (const item of data['output']) {
        const message = JsonObject(item);
        if (!message) {
            return Failure('The model server returned an invalid output item.');
        }
        output.push(message as LLMMessage);
        if (message['type'] === LLMMessageType.FUNCTION_CALL) {
            const id = message['call_id'];
            const name = message['name'];
            const arguments_text = message['arguments'];
            const is_invalid_call = typeof id !== 'string' || !id.trim() || call_ids.has(id)
                || typeof name !== 'string' || !name.trim() || typeof arguments_text !== 'string';
            if (is_invalid_call) {
                return Failure('The model server returned an invalid function call.');
            }
            call_ids.add(id);
            calls.push({ id, name, arguments: arguments_text });
        } else if (message['type'] === LLMMessageType.REASONING && Array.isArray(message['summary'])) {
            for (const part of message['summary']) {
                const summary = JsonObject(part);
                if (summary?.['type'] === 'summary_text' && typeof summary['text'] === 'string') {
                    summaries.push(summary['text']);
                }
            }
        } else if (message['type'] === LLMMessageType.MESSAGE && Array.isArray(message['content'])) {
            for (const part of message['content']) {
                const content = JsonObject(part);
                if (content?.['type'] === 'output_text' && typeof content['text'] === 'string') {
                    texts.push(content['text']);
                }
                if (content?.['type'] === 'refusal' && typeof content['refusal'] === 'string') {
                    refusals.push(content['refusal']);
                }
            }
        }
    }

    const text = texts.join('\n');
    const refusal = refusals.join('\n');
    const is_empty = status === LLMResponseStatus.COMPLETED && !text && !refusal && !calls.length;
    if (is_empty) {
        return Failure('The model server returned no text or tool calls.');
    }
    const reason = JsonObject(data['incomplete_details'])?.['reason'];
    const result: LLMResponse = {
        text,
        status,
        output,
        ...(summaries.length ? { thinking: summaries.join('\n') } : {}),
        ...(refusal ? { refusal } : {}),
        ...(typeof reason === 'string' ? { incomplete_reason: reason } : {}),
        ...(calls.length ? { tool_calls: calls } : {}),
    };
    const usage = JsonObject(data['usage']);
    result.usage = ReadUsage(usage?.['input_tokens'], usage?.['output_tokens'], usage?.['total_tokens']);
    return Success(result);
}

/** 推送可见文本，并用结束事件中的完整响应更新上下文。 */
async function ReadGenerationStream(response: Response, on_text_delta: TextDeltaHandler,
    signal?: AbortSignal): Promise<Result<Record<string, unknown>>> {
    for await (const result of ReadEvents(response, 'The model server', signal)) {
        if (!result.ok) {
            return result;
        }
        const event = result.value;
        const type = event['type'];
        if (typeof type !== 'string') {
            return Failure('The model server returned an invalid streaming event.');
        }
        if (type === 'response.output_text.delta') {
            const delta = event['delta'];
            if (typeof delta !== 'string') {
                return Failure('The model server returned an invalid text delta.');
            }
            const delivered = on_text_delta(delta);
            if (!delivered.ok) {
                return delivered;
            }
        } else if (type === 'response.completed' || type === 'response.incomplete' || type === 'response.failed') {
            const final = JsonObject(event['response']);
            if (!final) {
                return Failure('The model server returned an invalid final response.');
            }
            if (final['error'] || type === 'response.failed') {
                return Failure(String(JsonObject(final['error'])?.['message'] ?? 'The model server generation failed.'));
            }
            return Success(final);
        } else if (type === 'error') {
            return Failure(String(event['message'] ?? 'The model server generation failed.'));
        }
    }
    return Failure('The model server stream ended before returning a final response.');
}
