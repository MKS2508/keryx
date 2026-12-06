/**
 * Groq provider — ultra-fast inference via groq-sdk.
 * @module providers/groq
 */

import { tryCatchAsync, type Result, type ResultError } from '@mks2508/no-throw';
import { withDeadline } from './deadline.js';
import type { IAIProvider, IGenerateOptions, ProviderName } from '../types/index.js';

/**
 * Provider using the Groq SDK for ultra-fast LLM inference.
 * Requires the `GROQ_API_KEY` environment variable.
 *
 * @example
 * ```typescript
 * const provider = new GroqProvider('llama-3.3-70b-versatile');
 * if (provider.isAvailable()) {
 *   const text = await provider.generate(prompt);
 * }
 * ```
 */
export class GroqProvider implements IAIProvider {
    /** @inheritdoc */
    name = 'Groq';
    /** @inheritdoc */
    id: ProviderName = 'groq';
    /** @inheritdoc */
    model: string;

    /**
     * @param model - Model to use (defaults to llama-3.3-70b-versatile)
     */
    constructor(model?: string) {
        this.model = model || 'llama-3.3-70b-versatile';
    }

    /**
     * Check if GROQ_API_KEY is set.
     * @returns Whether the API key is available
     */
    isAvailable(): boolean {
        return !!process.env.GROQ_API_KEY;
    }

    /**
     * Generate a response using the Groq SDK.
     * @param prompt - The prompt text to send
     * @param options - Deadline for the call (timeout and/or abort signal)
     * @returns The model's text response
     * @throws ProviderDeadlineError when the deadline expires or the caller aborts
     */
    async generate(prompt: string, options: IGenerateOptions = {}): Promise<string> {
        const apiKey = process.env.GROQ_API_KEY;
        if (!apiKey) {
            throw new Error('GROQ_API_KEY environment variable is not set');
        }

        return withDeadline(async (signal) => {
            const Groq = (await import('groq-sdk')).default;
            const client = new Groq({ apiKey });

            const completion = await client.chat.completions.create(
                {
                    model: this.model,
                    messages: [{ role: 'user', content: prompt }],
                    temperature: 0.3,
                    max_tokens: 4096,
                },
                {
                    signal,
                    ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}),
                },
            );

            return completion.choices[0]?.message?.content || '';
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
