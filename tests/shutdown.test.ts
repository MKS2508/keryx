/**
 * The graceful shutdown of the CLI entry points.
 *
 * Without a handler, Ctrl-C kills the process where it stands and the
 * log lines already written go with it (better-logger writes through an
 * async pipeline). The handler drains the logger and leaves with the
 * exit code the shell expects for that signal.
 *
 * @module tests/shutdown
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installShutdownHandlers, signalExitCode } from '../src/utils/shutdown';

let dispose: (() => void) | undefined;

afterEach(() => {
    dispose?.();
    dispose = undefined;
});

describe('signalExitCode', () => {
    it('uses 128 + the signal number', () => {
        expect(signalExitCode('SIGINT')).toBe(130);
        expect(signalExitCode('SIGTERM')).toBe(143);
    });
});

describe('installShutdownHandlers', () => {
    it('drains the logger and exits 130 on SIGINT', async () => {
        const drain = vi.fn(async () => {});
        const exit = vi.fn();
        dispose = installShutdownHandlers({ drain, exit });

        process.emit('SIGINT');
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(drain).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(130);
    });

    it('drains the logger and exits 143 on SIGTERM', async () => {
        const drain = vi.fn(async () => {});
        const exit = vi.fn();
        dispose = installShutdownHandlers({ drain, exit });

        process.emit('SIGTERM');
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(drain).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(143);
    });

    it('leaves the process even when the drain fails', async () => {
        const drain = vi.fn(async () => {
            throw new Error('broken transport');
        });
        const exit = vi.fn();
        dispose = installShutdownHandlers({ drain, exit });

        process.emit('SIGINT');
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(exit).toHaveBeenCalledWith(130);
    });

    it('removes the handlers again', async () => {
        const drain = vi.fn(async () => {});
        const exit = vi.fn();
        const remove = installShutdownHandlers({ drain, exit });

        remove();
        process.emit('SIGINT');
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(drain).not.toHaveBeenCalled();
        expect(exit).not.toHaveBeenCalled();
    });
});
