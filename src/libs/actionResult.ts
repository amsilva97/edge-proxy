/**
 * What a server action returns when the page should show its error. Next.js hides the message of an
 * error thrown by a server action in production builds, so these actions return it instead.
 */
export type ActionResult<T = void> = { ok: true; value: T } | { ok: false; error: string };

export function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

/** Runs `fn` and turns a thrown error into `{ ok: false, error }`. */
export async function toResult<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
    try {
        return { ok: true, value: await fn() };
    } catch (err: unknown) {
        return { ok: false, error: errorMessage(err) };
    }
}
