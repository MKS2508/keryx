/**
 * Graceful shutdown for the CLI entry points.
 *
 * better-logger writes through an async pipeline: the bytes leave the
 * process a tick AFTER the call that produced them. A process that dies
 * without draining loses them — which is what a Ctrl-C during a long
 * AI call used to do.
 *
 * The package's documented recipe for a clean process shutdown is
 * `await logger.cleanup()` (drain of the transports + reset of the
 * logger state) right before `process.exit()`:
 * https://mks2508.github.io/advanced-logger/docs/transports.md
 *
 * @module utils/shutdown
 */

import logger from '@mks2508/better-logger';

export interface IShutdownOptions {
    /** Drain the transports. Defaults to the logger's `cleanup()`. */
    drain?: () => Promise<void>;
    /** Leave the process. Defaults to `process.exit`. */
    exit?: (code: number) => void;
}

/**
 * The exit code a shell expects for a signal: 128 + the signal number.
 *
 * @param signal - The signal that arrived.
 * @returns The exit code.
 */
export function signalExitCode(signal: NodeJS.Signals): number {
    return 128 + (signal === 'SIGINT' ? 2 : 15);
}

/**
 * Wire SIGINT/SIGTERM to a clean shutdown: drain the logger's transports,
 * then leave with the exit code the shell expects for that signal.
 *
 * Without a handler, Ctrl-C kills the process where it stands and the
 * buffered log lines are lost.
 *
 * @param options - Injectable drain/exit (the test seam).
 * @returns A function that removes the handlers again.
 */
export function installShutdownHandlers(options: IShutdownOptions = {}): () => void {
    const drain = options.drain ?? (() => logger.cleanup());
    const exit = options.exit ?? ((code: number) => process.exit(code));

    // One closure per signal: the signal name is not read from the
    // listener's argument (a programmatic `process.emit` carries none).
    const shutdown = (signal: NodeJS.Signals): void => {
        void drain()
            // A broken transport must not keep the process alive.
            .catch(() => {})
            .finally(() => exit(signalExitCode(signal)));
    };

    const onInterrupt = (): void => shutdown('SIGINT');
    const onTerminate = (): void => shutdown('SIGTERM');

    process.on('SIGINT', onInterrupt);
    process.on('SIGTERM', onTerminate);

    return () => {
        process.off('SIGINT', onInterrupt);
        process.off('SIGTERM', onTerminate);
    };
}
