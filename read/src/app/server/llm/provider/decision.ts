import { Failure, Success, type Result } from '../../../common/result';
import { LLMDecisionType, type LLMChoiceRequest } from '../../../generation/interface/decision';
import { InternalLLMKey } from '../credentials';
import { JsonObject, ReadResponse, ResolveEndpoint, SendRequest } from '../http';
import { LLMProvider } from '../provider';

const decision_model = 'gpt-6-luna';

/** 使用固定的 OpenAI 服务和决策模型从给定选项中作出决策。 */
export async function Decide(
    request: LLMChoiceRequest,
    signal?: AbortSignal,
): Promise<Result<Record<string, string>>> {
    const endpoint = ResolveEndpoint({
        provider: LLMProvider.GPT,
        api_key: InternalLLMKey(LLMProvider.GPT),
        model: decision_model,
    });
    if (!endpoint.ok) {
        return endpoint;
    }
    const response = await SendRequest(endpoint.value, 'decisions', {
        model: decision_model,
        input: request.input,
        questions: request.questions.map(question => ({ ...question, type: LLMDecisionType.CHOICE })),
    }, signal);
    if (!response.ok) {
        return response;
    }
    const data = await ReadResponse(response.value, endpoint.value.name, signal);
    if (!data.ok) {
        return data;
    }

    const payload = data.value['answers'];
    const answers = (Array.isArray(payload) ? payload : []).map(JsonObject);
    const choices: Record<string, string> = {};
    for (const question of request.questions) {
        const answer = answers.find(answer => answer?.['name'] === question.name);
        if (!answer) {
            return Failure(`The decision model returned an invalid answer for ${question.name}.`);
        }
        if (answer['type'] === LLMDecisionType.REFUSAL) {
            return Failure(`The decision model declined to answer ${question.name}.`);
        }
        if (answer['type'] !== LLMDecisionType.CHOICE) {
            return Failure(`The decision model did not return a choice answer for ${question.name}.`);
        }
        const selected = question.choices.find(choice => choice.value === answer['choice']);
        if (!selected) {
            return Failure(`The decision model returned a value outside the supplied choices for ${question.name}.`);
        }
        choices[question.name] = selected.value;
    }
    return Success(choices);
}
