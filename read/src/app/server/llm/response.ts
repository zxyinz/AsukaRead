import { Failure, type Result } from '../../common/result';
import type { LLMResponse, TextDeltaHandler } from '../../generation/interface/response';
import type { LLMUsage } from '../../generation/interface/usage';
import { ReadResponse, type LLMEndpoint } from './http';

export function IsNonnegativeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** 按模型报告的口径记录用量。 */
export function ReadUsage(input: unknown, output: unknown, total: unknown): LLMUsage | undefined {
    if (!IsNonnegativeInteger(input) || !IsNonnegativeInteger(output)) {
        return undefined;
    }
    return {
        input_tokens: input,
        output_tokens: output,
        total_tokens: IsNonnegativeInteger(total) ? total : input + output,
    };
}

/** 读取生成结果。服务端未启用流式传输时，一次交付全部可见文字。 */
export async function ReadGeneration(
    endpoint: LLMEndpoint,
    response: Response,
    read_stream: (response: Response, on_text_delta: TextDeltaHandler, signal?: AbortSignal) => Promise<Result<Record<string, unknown>>>,
    parse_response: (data: Record<string, unknown>) => Result<LLMResponse>,
    signal?: AbortSignal,
    on_text_delta?: TextDeltaHandler,
): Promise<Result<LLMResponse>> {
    const is_stream = response.ok && response.headers.get('content-type')?.toLowerCase().includes('text/event-stream');
    const data = on_text_delta && is_stream
        ? await read_stream(response, on_text_delta, signal)
        : await ReadResponse(response, endpoint.name, signal);
    if (!data.ok) {
        return data;
    }

    const result = parse_response(data.value);
    const should_deliver = result.ok && on_text_delta && !is_stream && result.value.text;
    if (should_deliver) {
        const delivered = on_text_delta(result.value.text);
        if (!delivered.ok) {
            return delivered;
        }
    }
    return signal?.aborted ? Failure('Request cancelled.') : result;
}
