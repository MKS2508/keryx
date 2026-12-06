/**
 * Deadline plumbing for provider calls.
 *
 * A provider call that hangs must not hang the caller: the release-notes
 * flow runs inside a release, and a stuck AI call used to block it
 * forever (keryx's `generate()` had no deadline of its own).
 *
 * `withDeadline` gives every provider the same contract:
 *
 * 1. The call gets an `AbortSignal` it can hand to its transport
 *    (`fetch`, the SDKs) so the work is *cancelled*, not just abandoned.
 * 2. The call *ends* at the deadline even when the transport ignores the
 *    signal — the work promise is raced against the abort. A provider
 *    whose transport cannot be aborted (a blocking CLI spawn) still
 *    returns on time, it just leaves the transport running.
 *
 * @module providers/deadline
 */

import type { IGenerateOptions } from '../types/index.js';

/** Why a provider call stopped early. */
export type ProviderDeadlineReason = 'timeout' | 'aborted';

/**
 * The error every provider raises when its deadline is hit.
 *
 * Carries the reason so callers can tell "took too long" from
 * "the caller cancelled".
 */
export class ProviderDeadlineError extends Error {
    /** Stable code for the Result-based error path. */
    readonly code = 'PROVIDER_DEADLINE';

    /**
     * @param reason - Whether the deadline expired or the caller aborted.
     * @param timeoutMs - The deadline that expired, when there was one.
     * @param cause - The underlying error, when the transport reported one.
     */
    constructor(
        readonly reason: ProviderDeadlineReason,
        readonly timeoutMs?: number,
        cause?: unknown,
    ) {
        super(
            reason === 'timeout'
                ? `provider deadline exceeded (${timeoutMs} ms)`
                : 'provider call aborted',
        );
        this.name = 'ProviderDeadlineError';
        if (cause instanceof Error) this.cause = cause;
    }
}

/**
 * Run `work` under a deadline.
 *
 * The signal handed to `work` aborts when the deadline expires or when
 * the caller's signal aborts, so transports that support cancellation
 * stop doing work. The returned promise settles at the deadline either
 * way, so a transport that ignores the signal cannot hang the caller.
 *
 * @param work - The call to run. Receives the abort signal.
 * @param options - Deadline and cancellation signal.
 * @returns Whatever `work` returns.
 * @throws ProviderDeadlineError when the deadline expires or the caller aborts.
 */
export async function withDeadline<T>(
    work: (signal: AbortSignal) => Promise<T>,
    options: IGenerateOptions = {},
): Promise<T> {
    const { timeoutMs, signal: external } = options;
    const controller = new AbortController();

    const abortFromExternal = (): void => controller.abort(external?.reason);
    if (external) {
        if (external.aborted) controller.abort(external.reason);
        else external.addEventListener('abort', abortFromExternal, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
        timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error(`deadline of ${timeoutMs} ms exceeded`));
        }, timeoutMs);
    }

    // The deadline must hold even when the transport ignores the
    // signal, so the work is raced against the abort.
    const aborted = new Promise<never>((_, reject) => {
        const onAbort = (): void => {
            reject(
                timedOut
                    ? new ProviderDeadlineError('timeout', timeoutMs)
                    : new ProviderDeadlineError('aborted'),
            );
        };
        if (controller.signal.aborted) onAbort();
        else controller.signal.addEventListener('abort', onAbort, { once: true });
    });

    try {
        const running = work(controller.signal);
        // The loser of the race must not surface as an unhandled rejection.
        running.catch(() => {});
        return await Promise.race([running, aborted]);
    } finally {
        if (timer !== undefined) clearTimeout(timer);
        external?.removeEventListener('abort', abortFromExternal);
    }
}
