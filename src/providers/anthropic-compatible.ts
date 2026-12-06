/**
 * Anthropic-compatible provider — any endpoint that speaks the
 * Anthropic messages API.
 *
 * The official API (`https://api.anthropic.com`) is one of them; so is
 * a proxy in front of another model that keeps the Anthropic shape.
 * Both the base URL and the model are configurable, because a proxy
 * almost never serves the same model ids as the official API.
 *
 * Auth follows the two conventions in the wild:
 * - `ANTHROPIC_AUTH_TOKEN` → `Authorization: Bearer <token>` (proxies)
 * - `ANTHROPIC_API_KEY`   → `x-api-key: <key>` (the official API)
 *
 * @module providers/anthropic-compatible
 */

import { tryCatchAsync, type Result, type ResultError } from '@mks2508/no-throw';
import { withDeadline } from './deadline.js';
import type { IAIProvider, IGenerateOptions, ProviderName } from '../types/index.js';

/** The official Anthropic API, used when no base URL is configured. */
export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

/** The model used when none is configured. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-4-5';

/** How many tokens the reply may take. */
export const DEFAULT_ANTHROPIC_MAX_TOKENS = 2000;

/**
 * The Anthropic messages API answers with a list of content blocks;
 * only the text ones are of interest here.
 */
interface IAnthropicResponse {
    content?: Array<{ type?: string; text?: string }>;
}

/**
 * Configuration of the provider. Every field falls back to the
 * environment, so the provider can be built with no arguments.
 */
export interface IAnthropicCompatibleOptions {
    /**
     * Base URL of the endpoint. Defaults to `ANTHROPIC_BASE_URL`, then
     * to the official API.
     */
    baseUrl?: string;
    /**
     * Model id. Defaults to `ANTHROPIC_MODEL`, then
     * `ANTHROPIC_DEFAULT_SONNET_MODEL`, then the built-in default.
     */
    model?: string;
    /**
     * Maximum tokens of the reply. Defaults to
     * `ANTHROPIC_MAX_TOKENS`, then to the built-in default.
     */
    maxTokens?: number;
}

/**
 * Provider that talks to an Anthropic-compatible `/v1/messages`
 * endpoint.
 *
 * @example
 * ```typescript
 * const provider = new AnthropicCompatibleProvider({
 *     baseUrl: 'https://proxy.internal',
 *     model: 'my-model',
 * });
 * if (provider.isAvailable()) {
 *   const text = await provider.generate(prompt, { timeoutMs: 30_000 });
 * }
 * ```
 */
export class AnthropicCompatibleProvider implements IAIProvider {
    /** @inheritdoc */
    name = 'Anthropic-compatible';
    /** @inheritdoc */
    id: ProviderName = 'anthropic-compatible';
    /** @inheritdoc */
    model: string;
    /** Base URL of the endpoint, without a trailing slash. */
    baseUrl: string;
    /** Maximum tokens of the reply. */
    maxTokens: number;

    /**
     * @param options - Base URL, model and token budget. Each one falls
     *   back to its environment variable.
     */
    constructor(options: IAnthropicCompatibleOptions = {}) {
        this.baseUrl = (
            options.baseUrl
            ?? process.env.ANTHROPIC_BASE_URL
            ?? DEFAULT_ANTHROPIC_BASE_URL
        ).replace(/\/+$/, '');
        this.model = AnthropicCompatibleProvider.normalizeModel(
            options.model
            ?? process.env.ANTHROPIC_MODEL
            ?? process.env.ANTHROPIC_DEFAULT_SONNET_MODEL
            ?? DEFAULT_ANTHROPIC_MODEL,
        );
        this.maxTokens = options.maxTokens
            ?? Number(process.env.ANTHROPIC_MAX_TOKENS ?? DEFAULT_ANTHROPIC_MAX_TOKENS);
    }

    /**
     * Drop the variant suffix some environments append to the model id
     * (`MiniMax-M3[1m]`); the API rejects it ("unknown model").
     *
     * @param model - The configured model id.
     * @returns The model id the API understands.
     */
    static normalizeModel(model: string): string {
        return model.replace(/\[[^\]]*\]$/, '');
    }

    /**
     * Check if a credential and a base URL are available.
     * @returns Whether the provider can be used
     */
    isAvailable(): boolean {
        return !!(process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY);
    }

    /**
     * Generate a response with the Anthropic-compatible messages API.
     *
     * @param prompt - The prompt text to send
     * @param options - Deadline for the call (timeout and/or abort signal)
     * @returns The model's text response
     * @throws ProviderDeadlineError when the deadline expires or the caller aborts
     */
    async generate(prompt: string, options: IGenerateOptions = {}): Promise<string> {
        const authToken = process.env.ANTHROPIC_AUTH_TOKEN;
        const apiKey = process.env.ANTHROPIC_API_KEY;
        const credential = authToken ?? apiKey;
        if (!credential) {
            throw new Error(
                'ANTHROPIC_AUTH_TOKEN (or ANTHROPIC_API_KEY) environment variable is not set',
            );
        }

        return withDeadline(async (signal) => {
            const headers: Record<string, string> = {
                'content-type': 'application/json',
                'anthropic-version': '2023-06-01',
            };
            // Proxies take a bearer token; the official API takes the key
            // in `x-api-key`.
            if (authToken) headers.authorization = `Bearer ${credential}`;
            else headers['x-api-key'] = credential;

            const res = await fetch(`${this.baseUrl}/v1/messages`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model: this.model,
                    max_tokens: this.maxTokens,
                    messages: [{ role: 'user', content: prompt }],
                }),
                signal,
            });

            if (!res.ok) {
                const detail = (await res.text()).slice(0, 200);
                throw new Error(`Anthropic-compatible ${res.status}: ${detail}`);
            }

            const json = (await res.json()) as IAnthropicResponse;
            return json.content?.map((block) => block.text ?? '').join('') ?? '';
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
