/** Expected failures are values; callers decide how to present them. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function Success<T>(value: T): Result<T> {
    return { ok: true, value };
}

export function Failure(error: string): { ok: false; error: string } {
    return { ok: false, error };
}

/** Keep a rejected operation local to the item or stage that called it. */
export async function Attempt<T>(call: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
        return await call();
    } catch (error) {
        return Failure(error instanceof Error ? error.message : String(error));
    }
}
