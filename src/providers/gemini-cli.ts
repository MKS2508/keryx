/**
 * Gemini CLI provider — calls the `gemini` binary via stdin.
 * @module providers/gemini-cli
 */

import { tryCatchAsync, type Result, type ResultError } from '@mks2508/no-throw';
import { ProviderDeadlineError } from './deadline.js';
import type { IAIProvider, IGenerateOptions, ProviderName } from '../types/index.js';

/**
 * Provider that pipes prompts to the local `gemini` CLI binary.
 * This is the original provider from the v1.0 wizard.
 * No API key required — just needs the `gemini` binary in PATH.
 *
 * @example
 * ```typescript
 * const provider = new GeminiCliProvider();
 * if (provider.isAvailable()) {
 *   const result = await provider.generate(prompt);
 * }
 * ```
 */
export class GeminiCliProvider implements IAIProvider {
    /** @inheritdoc */
    name = 'Gemini CLI';
    /** @inheritdoc */
    id: ProviderName = 'gemini-cli';
    /** @inheritdoc */
    model = 'cli-default';

    /**
     * Check if the `gemini` binary is available in PATH.
     * @returns Whether the gemini CLI binary was found
     */
    isAvailable(): boolean {
        try {
            const result = Bun.spawnSync(['which', 'gemini'], {
                stdout: 'pipe',
                stderr: 'pipe',
            });
            return result.exitCode === 0;
        } catch {
            return false;
        }
    }

    /**
     * Generate a response by piping the prompt to the gemini CLI via stdin.
     * @param prompt - The prompt text to send
     * @param options - Deadline for the call (timeout and/or abort signal).
     *   `timeoutMs` is a hard kill: Bun terminates the CLI when the
     *   deadline expires. The spawn blocks the event loop, so an abort
     *   signal is honoured when the call starts, not while it runs.
     * @returns The CLI output text
     * @throws ProviderDeadlineError when the deadline expires
     */
    async generate(prompt: string, options: IGenerateOptions = {}): Promise<string> {
        if (options.signal?.aborted) {
            throw new ProviderDeadlineError('aborted');
        }

        const result = Bun.spawnSync(['gemini'], {
            cwd: process.cwd(),
            stdin: Buffer.from(prompt) as any,
            stdout: 'pipe',
            stderr: 'pipe',
            ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}),
        });

        // A null exit code means the process died by signal — with a
        // deadline in place, that is the deadline.
        if (result.exitCode === null) {
            if (options.timeoutMs) {
                throw new ProviderDeadlineError('timeout', options.timeoutMs);
            }
            throw new Error('Gemini CLI was killed by a signal');
        }

        if (result.exitCode !== 0) {
            const error = result.stderr?.toString() || 'Gemini CLI failed';
            throw new Error(`Gemini CLI error: ${error}`);
        }

        return result.stdout?.toString() || '';
    }

    /**
     * Generate with Result pattern wrapping.
     * @param prompt - The prompt text to send
     * @param options - Deadline for the call (timeout and/or abort signal)
     * @returns Result with the generated text or a PROVIDER_ERROR
     */
    async safeGenerate(
        prompt: string,
        options: IGenerateOptions = {},
    ): Promise<Result<string, ResultError<'PROVIDER_ERROR'>>> {
        return tryCatchAsync(async () => this.generate(prompt, options), 'PROVIDER_ERROR');
    }
}
