/**
 * OpenRouter provider — access to 300+ models.
 *
 * v3 talks to the OpenRouter chat-completions endpoint directly
 * instead of going through `@openrouter/sdk`. The SDK nests the
 * completion parameters under `chatGenerationParams` (a flat
 * `model`/`messages` payload fails its validation with
 * "chatGenerationParams: expected object, received undefined") and
 * wraps the response in an fp-style `Result`; the REST call is the
 * same request with the same answer and one less moving part.
 *
 * @module providers/openrouter
 */

import { tryCatchAsync, type Result, type ResultError } from '@mks2508/no-throw';
import { withDeadline } from './deadline.js';
import type { IAIProvider, IGenerateOptions, ProviderName } from '../types/index.js';

/** The chat-completions endpoint of OpenRouter. */
export const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

/**
 * Provider using OpenRouter for access to 300+ models (Claude, GPT, Llama, etc.).
 * Requires the `OPENROUTER_API_KEY` environment variable.
 *
 * @example
 * ```typescript
 * const provider = new OpenRouterProvider('anthropic/claude-sonnet-4');
 * if (provider.isAvailable()) {
 *   const text = await provider.generate(prompt, { timeoutMs: 30_000 });
 * }
 * ```
 */
export class OpenRouterProvider implements IAIProvider {
    /** @inheritdoc */
    name = 'OpenRouter';
    /** @inheritdoc */
    id: ProviderName = 'openrouter';
    /** @inheritdoc */
    model: string;

    /**
     * @param model - Model to use (defaults to anthropic/claude-sonnet-4)
     */
    constructor(model?: string) {
        this.model = model || 'anthropic/claude-sonnet-4';
    }

    /**
     * Check if OPENROUTER_API_KEY is set.
     * @returns Whether the API key is available
     */
    isAvailable(): boolean {
        return !!process.env.OPENROUTER_API_KEY;
    }

    /**
     * Generate a response with the OpenRouter chat-completions endpoint.
     *
     * The call runs under the caller's deadline: the request carries the
     * abort signal, so a hung request is cancelled and not just
     * abandoned.
     *
     * @param prompt - The prompt text to send
     * @param options - Deadline for the call (timeout and/or abort signal)
     * @returns The model's text response
     * @throws ProviderDeadlineError when the deadline expires or the caller aborts
     */
    async generate(prompt: string, options: IGenerateOptions = {}): Promise<string> {
        const apiKey = process.env.OPENROUTER_API_KEY;
        if (!apiKey) {
            throw new Error('OPENROUTER_API_KEY environment variable is not set');
        }

        return withDeadline(async (signal) => {
            const res = await fetch(OPENROUTER_ENDPOINT, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify({
                    model: this.model,
                    messages: [{ role: 'user', content: prompt }],
                }),
                signal,
            });

            if (!res.ok) {
                const detail = (await res.text()).slice(0, 200);
                throw new Error(`OpenRouter ${res.status}: ${detail}`);
            }

            const json = (await res.json()) as {
                choices?: Array<{ message?: { content?: string } }>;
            };
            return json.choices?.[0]?.message?.content ?? '';
        }, options);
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
