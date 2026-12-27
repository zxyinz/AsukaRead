import { Failure, Success, type Result } from '../../common/result';
import { LLMProvider, LLMProviderFor } from './provider';
import type { LLMConfig } from '../../generation/interface/provider';
import type { LLMReasoning } from '../../generation/interface/request-option';

export interface LLMEndpoint {
    provider: LLMProvider;
    name: string;
    base_url: string;
    headers: Record<string, string>;
    model: string;
    reasoning?: LLMReasoning;
}

export function JsonObject(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>) : undefined;
}

/** 校验服务地址并为所选服务商生成请求头。 */
export function ResolveEndpoint(config: LLMConfig): Result<LLMEndpoint> {
    const provider = LLMProviderFor(config);
    if (!provider) {
        return Failure('Select a supported LLM provider.');
    }

    let url: URL;
    try {
        url = new URL(config.base_url || provider.base_url);
    } catch {
        return Failure('The API root must be an absolute HTTP or HTTPS URL.');
    }
    const has_invalid_root = !['https:', 'http:'].includes(url.protocol)
        || url.search || url.hash || url.username || url.password;
    if (has_invalid_root) {
        return Failure('The API root must be an HTTP or HTTPS URL without credentials, a query, or a fragment.');
    }

    const api_key = config.api_key;
    if (!api_key && provider.id !== LLMProvider.LOCAL) {
        return Failure(`The internal ${provider.name} key is not configured.`);
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (api_key) {
        headers['Authorization'] = `Bearer ${api_key}`;
    }
    return Success({
        provider: provider.id,
        name: provider.name,
        base_url: url.href.replace(/\/+$/u, ''),
        model: config.model.trim(),
        headers,
        reasoning: config.reasoning,
    });
}

export async function SendRequest(endpoint: LLMEndpoint, path: string, body: unknown,
    signal?: AbortSignal): Promise<Result<Response>> {
    if (signal?.aborted) {
        return Failure('Request cancelled.');
    }

    try {
        const response = await fetch(`${endpoint.base_url}/${path}`, {
            method: body === undefined ? 'GET' : 'POST',
            headers: endpoint.headers,
            body: JSON.stringify(body),
            signal,
        });
        if (signal?.aborted) { return Failure('Request cancelled.'); }
        return Success(response);
    } catch (error) {
        if (signal?.aborted) { return Failure('Request cancelled.'); }
        return Failure(error instanceof Error ? error.message : `${endpoint.name} request failed.`);
    }
}

export async function ReadResponse(response: Response, label: string,
    signal?: AbortSignal): Promise<Result<Record<string, unknown>>> {
    const error = response.ok ? `${label} request failed.` : `${label} request failed (HTTP ${response.status}).`;
    const invalid_json = `${label} returned an invalid JSON response.`;
    let raw: unknown;
    try {
        raw = await response.json();
    } catch {
        if (signal?.aborted) {
            return Failure('Request cancelled.');
        }
        return Failure(response.ok ? invalid_json : error);
    }
    if (signal?.aborted) {
        return Failure('Request cancelled.');
    }

    const data = JsonObject(raw);
    if (!response.ok || data?.['error']) {
        const message = JsonObject(data?.['error'])?.['message'] ?? data?.['message'] ?? data?.['error'];
        return Failure(typeof message === 'string' && message ? message : error);
    }
    return data ? Success(data) : Failure(invalid_json);
}

function ParseEvent(text: string, label: string): Result<Record<string, unknown>> {
    const invalid = `${label} returned an invalid streaming response.`;
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return Failure(invalid);
    }
    const event = JsonObject(raw);
    if (!event) {
        return Failure(invalid);
    }
    if (event['error']) {
        const message = JsonObject(event['error'])?.['message'];
        return Failure(typeof message === 'string' ? message : `${label} generation failed.`);
    }
    return Success(event);
}

/** 按完整的 SSE 事件交付数据，保留跨网络分块的字符和多行内容。 */
export async function* ReadEvents(response: Response, label: string,
    signal?: AbortSignal): AsyncGenerator<Result<Record<string, unknown>>> {
    if (!response.body) {
        yield Failure(`${label} returned an empty streaming response.`);
        return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let buffer = '';
    const lines: string[] = [];
    let has_ended = false;

    try {
        while (!has_ended) {
            try {
                const chunk = await reader.read();
                has_ended = chunk.done;
                buffer += decoder.decode(chunk.value, { stream: !has_ended });
            } catch (error) {
                const message = error instanceof Error ? error.message : `${label} stream failed.`;
                yield Failure(signal?.aborted ? 'Request cancelled.' : message);
                return;
            }
            if (signal?.aborted) {
                yield Failure('Request cancelled.');
                return;
            }

            // 最后一个事件可以没有空行，分块末尾的 CR 也可能紧跟 LF。
            if (has_ended) {
                buffer += '\n\n';
            }
            while (buffer.length) {
                const index = buffer.search(/[\r\n]/u);
                if (index === -1 || (buffer[index] === '\r' && index === buffer.length - 1)) {
                    break;
                }
                const line = buffer.slice(0, index);
                const width = buffer.startsWith('\r\n', index) ? 2 : 1;
                buffer = buffer.slice(index + width);

                if (line.startsWith('data:')) {
                    lines.push(line.slice(line[5] === ' ' ? 6 : 5));
                } else if (!line && lines.length) {
                    const text = lines.join('\n').trim();
                    lines.length = 0;
                    if (text === '[DONE]') {
                        return;
                    }
                    if (text) {
                        yield ParseEvent(text, label);
                        if (signal?.aborted) {
                            yield Failure('Request cancelled.');
                            return;
                        }
                    }
                }
            }
        }
    } finally {
        if (!has_ended) {
            // 提前收到结束事件或解析错误时，停止读取剩余数据。
            await reader.cancel().catch(() => undefined);
        }
        reader.releaseLock();
    }
}
