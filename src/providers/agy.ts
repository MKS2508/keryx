/**
 * agy provider — calls the `agy` CLI binary in non-interactive mode.
 *
 * v3.1 default text provider. agy is a heavy, general-purpose LLM CLI
 * (the "LLM Gordo" in the project notes); we use it for the commit
 * body, mirroring the `gemini-cli` pattern.
 *
 * No API key required — just needs the `agy` binary in PATH.
 *
 * @module providers/agy
 */

import { tryCatchAsync, type Result, type ResultError } from '@mks2508/no-throw';
import { ProviderDeadlineError } from './deadline.js';
import type { IAIProvider, IGenerateOptions, ProviderName } from '../types/index.js';

/**
 * Provider that pipes prompts to the local `agy` CLI binary in
 * `--print` mode. Mirrors `GeminiCliProvider` but is the v3.1 default
 * for new projects.
 *
 * @example
 * ```typescript
 * const provider = new AgyProvider();
 * if (provider.isAvailable()) {
 *     const result = await provider.generate(prompt);
 * }
 * ```
 */
export class AgyProvider implements IAIProvider {
    /** @inheritdoc */
    name = 'agy';
    /** @inheritdoc */
    id: ProviderName = 'agy';
    /** @inheritdoc */
    model = 'agy-default';

    /**
     * Check if the `agy` binary is available in PATH.
     * @returns Whether the agy CLI binary was found
     */
    isAvailable(): boolean {
        try {
            const result = Bun.spawnSync(['which', 'agy'], {
                stdout: 'pipe',
                stderr: 'pipe',
            });
            return result.exitCode === 0;
        } catch {
            return false;
        }
    }

    /**
     * Generate a response by running `agy -p <prompt>` (non-interactive
     * single-prompt mode) and returning stdout.
     *
     * `--dangerously-skip-permissions` is required because agy (like
     * Claude Code) prompts the user for permission on any tool call
     * (Bash, Read, etc.) — in headless mode, the prompt auto-denies,
     * and agy exits with "no output produced". This skips the prompt
     * gate. Keryx only feeds it a single prompt and discards all tool
     * use, so the safety surface is minimal (no shell, no filesystem).
     *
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

        const result = Bun.spawnSync(
            ['agy', '-p', prompt, '--dangerously-skip-permissions'],
            {
                cwd: process.cwd(),
                stdout: 'pipe',
                stderr: 'pipe',
                ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}),
            },
        );

        // A null exit code means the process died by signal — with a
        // deadline in place, that is the deadline.
        if (result.exitCode === null) {
            if (options.timeoutMs) {
                throw new ProviderDeadlineError('timeout', options.timeoutMs);
            }
            throw new Error('agy CLI was killed by a signal');
        }

        if (result.exitCode !== 0) {
            const error = result.stderr?.toString() || 'agy CLI failed';
            throw new Error(`agy CLI error: ${error}`);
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
