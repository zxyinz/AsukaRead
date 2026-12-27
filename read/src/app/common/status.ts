export enum StatusCode {
    UNKNOWN = 'UNKNOWN',
    SUCCESS = 'SUCCESS',
    NOT_FOUND = 'NOT_FOUND',
    INVALID_ARGUMENT = 'INVALID_ARGUMENT',
    TIMEOUT = 'TIMEOUT',
    INTERNAL = 'INTERNAL',
}

export interface Status<T> {
    code: StatusCode;
    message: string;
    data: T | undefined;
}

export function SuccessStatusBuilder<T>(data: T): Status<T> {
    return { code: StatusCode.SUCCESS, message: '', data };
}

export function ErrorStatusBuilder<T>(code: StatusCode, message: string): Status<T> {
    return { code, message, data: undefined };
}
