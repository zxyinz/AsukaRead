import { Failure, Success, type Result } from '../../common/result';
import { Subject } from 'rxjs';
import { WithOutputLanguage } from '../../viewer/settings/language';
import { Predict } from './provider/predict';
import { Decide } from './provider/decision';
import { ListModels } from './provider/model-operations';
import { ResolveEndpoint, type LLMEndpoint } from './http';
import { LLMProvider } from './provider';
import { LLMReasoning, LLMToolChoice } from '../../generation/interface/request-option';
import type { LLMApi, LLMConfig } from '../../generation/interface/provider';
import type { LLMChoiceRequest } from '../../generation/interface/decision';
import type { LLMModel } from '../../generation/interface/usage';
import type { LLMRequest } from '../../generation/interface/request';
import type { LLMResponse, TextDeltaHandler } from '../../generation/interface/response';

/** 将运行时发现的本地地址交回配置管理，旧地址用于避免覆盖后来的手动修改。 */
export const resolved_local_addresses = new Subject<{ previous_url: string | undefined; base_url: string }>();

function IsPositiveInteger(value: number): boolean {
    return Number.isSafeInteger(value) && value > 0;
}

export function ValidateGenerationConfig(config: LLMConfig): Result<LLMEndpoint> {
    const endpoint = ResolveEndpoint(config);
    if (!endpoint.ok) {
        return endpoint;
    }
    if (!endpoint.value.model && endpoint.value.provider !== LLMProvider.LOCAL) {
        return Failure('A model is required.');
    }
    if (config.reasoning !== undefined && !Object.values(LLMReasoning).includes(config.reasoning)) {
        return Failure('Select a supported thinking level.');
    }
    return endpoint;
}

/** Discover the reachable local server and its first available model when none was selected. */
async function ResolveModel(endpoint: LLMEndpoint, signal?: AbortSignal): Promise<Result<LLMEndpoint>> {
    if (endpoint.provider === LLMProvider.LOCAL) {
        const models = await ListModels(endpoint, signal);
        if (!models.ok) { return models; }
        endpoint.model ||= models.value[0]?.id ?? '';
    }
    return endpoint.model ? Success(endpoint) : Failure('No model is available on the local server.');
}

export class LLMClient implements LLMApi {
    constructor(private readonly config: LLMConfig) {}

    private UpdateResolvedAddress(endpoint: LLMEndpoint): void {
        if (endpoint.provider !== LLMProvider.LOCAL || endpoint.base_url === this.config.base_url) {
            return;
        }
        resolved_local_addresses.next({ previous_url: this.config.base_url, base_url: endpoint.base_url });
        this.config.base_url = endpoint.base_url;
    }

    async ListModel(signal?: AbortSignal): Promise<Result<LLMModel[]>> {
        const endpoint = ResolveEndpoint(this.config);
        if (!endpoint.ok) {
            return endpoint;
        }
        const result = await ListModels(endpoint.value, signal);
        if (result.ok) { this.UpdateResolvedAddress(endpoint.value); }
        return result;
    }

    Decide(request: LLMChoiceRequest, signal?: AbortSignal): Promise<Result<Record<string, string>>> {
        return Decide(request, signal);
    }

    async Generate(request: LLMRequest, signal?: AbortSignal, on_text_delta?: TextDeltaHandler): Promise<Result<LLMResponse>> {
        const endpoint = ValidateGenerationConfig(this.config);
        if (!endpoint.ok) {
            return endpoint;
        }
        if (!request.input.length) {
            return Failure('Generation requires conversation items.');
        }
        if (request.max_output_tokens !== undefined && !IsPositiveInteger(request.max_output_tokens)) {
            return Failure('The output token limit must be a positive integer.');
        }
        const names = new Set<string>();
        for (const tool of request.tools ?? []) {
            if (!/^[a-zA-Z0-9_-]{1,64}$/u.test(tool.name) || names.has(tool.name)) {
                return Failure('Tools require distinct valid names.');
            }
            names.add(tool.name);
        }
        if (request.tool_choice === LLMToolChoice.REQUIRED && !names.size) {
            return Failure('A required tool must be declared.');
        }

        request = { ...request, instructions: WithOutputLanguage(request.instructions) };
        const resolved = await ResolveModel(endpoint.value, signal);
        if (!resolved.ok) { return resolved; }
        this.UpdateResolvedAddress(resolved.value);
        const result = await Predict(resolved.value, request, signal, on_text_delta);
        if (result.ok) { this.UpdateResolvedAddress(resolved.value); }
        return result;
    }
}
