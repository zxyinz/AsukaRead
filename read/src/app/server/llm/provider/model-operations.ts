import { Failure, Success, type Result } from '../../../common/result';
import { JsonObject, ReadResponse, SendRequest, type LLMEndpoint } from '../http';
import { LLMProvider } from '../provider';
import type { LLMModel } from '../../../generation/interface/usage';

/** 按游标读取服务器提供的全部模型。 */
export async function ListModels(endpoint: LLMEndpoint, signal?: AbortSignal): Promise<Result<LLMModel[]>> {
    if (endpoint.provider !== LLMProvider.LOCAL) { return ReadModelCatalog(endpoint, signal); }
    if (signal?.aborted) { return Failure('Request cancelled.'); }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    const request_signal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    try {
        const result = await ReadModelCatalog(endpoint, request_signal);
        if (signal?.aborted) { return Failure('Request cancelled.'); }
        if (result.ok && (result.value.length || endpoint.model)) { return result; }
        const error = controller.signal.aborted ? 'Local model discovery timed out.'
            : result.ok ? 'No local model is available.' : result.error;
        return Failure(`Local model resolution failed. ${error}`);
    } finally { clearTimeout(timeout); }
}

async function ReadModelCatalog(endpoint: LLMEndpoint, signal?: AbortSignal): Promise<Result<LLMModel[]>> {
    const models: LLMModel[] = [];
    const identifiers = new Set<string>();
    const cursors = new Set<string>();
    let path = 'models';
    while (true) {
        const response = await SendRequest(endpoint, path, undefined, signal);
        if (!response.ok) {
            return response;
        }
        const result = await ReadResponse(response.value, endpoint.name, signal);
        if (!result.ok) {
            return result;
        }

        const data = result.value;
        const entries = data['data'];
        const has_more = data['has_more'];
        if (!Array.isArray(entries) || (has_more !== undefined && typeof has_more !== 'boolean')) {
            return Failure(`${endpoint.name} returned an invalid model catalog.`);
        }
        for (const entry of entries) {
            const item = JsonObject(entry);
            const id = item?.['id'];
            if (!item || typeof id !== 'string' || !id || identifiers.has(id)) {
                return Failure(`${endpoint.name} returned invalid or duplicate model identifiers.`);
            }
            identifiers.add(id);
            const input_limit = item['input_token_limit'];
            const output_limit = item['output_token_limit'];
            models.push({
                id,
                ...(typeof item['display_name'] === 'string' ? { display_name: item['display_name'] } : {}),
                ...(typeof item['description'] === 'string' ? { description: item['description'] } : {}),
                ...(typeof input_limit === 'number' && input_limit > 0 ? { context_capacity: input_limit } : {}),
                ...(typeof output_limit === 'number' && output_limit > 0 ? { output_capacity: output_limit } : {}),
            });
        }
        if (!has_more) {
            return Success(models);
        }

        const cursor = data['last_id'] ?? models.at(-1)?.id;
        if (typeof cursor !== 'string' || !cursor || !entries.length || cursors.has(cursor)) {
            return Failure(`${endpoint.name} returned a missing or repeated model catalog cursor.`);
        }
        cursors.add(cursor);
        path = `models?${new URLSearchParams({ after: cursor })}`;
    }
}

