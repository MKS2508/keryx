/**
 * Tests for the provider deadline and the two REST providers.
 *
 * Hermetic by construction: no network (the global `fetch` is faked),
 * no API keys (the key env vars are unset and restored around every
 * test), no real clock dependency (the deadline is measured with a
 * generous upper bound, never with an exact equality).
 *
 * @module tests/provider-deadline
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    AnthropicCompatibleProvider,
    DEFAULT_ANTHROPIC_BASE_URL,
    DEFAULT_ANTHROPIC_MODEL,
} from '../src/providers/anthropic-compatible';
import { OPENROUTER_ENDPOINT, OpenRouterProvider } from '../src/providers/openrouter';
import { ProviderDeadlineError, withDeadline } from '../src/providers/deadline';

const KEYS = [
    'OPENROUTER_API_KEY',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_BASE_URL',
    'ANTHROPIC_MODEL',
    'ANTHROPIC_DEFAULT_SONNET_MODEL',
    'ANTHROPIC_MAX_TOKENS',
] as const;

let saved: Record<string, string | undefined>;

/** A fetch double that never answers — the transport that hangs. */
function hangingFetch(): ReturnType<typeof vi.fn> {
    return vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>(() => {}));
}

beforeEach(() => {
    saved = {};
    for (const key of KEYS) {
        saved[key] = process.env[key];
        delete process.env[key];
    }
});

afterEach(() => {
    for (const key of KEYS) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

// ─── the deadline itself ─────────────────────────────────────────

describe('withDeadline', () => {
    it('ends a hanging call at the deadline', async () => {
        // A transport that never settles and never looks at the signal.
        const hanging = new Promise<string>(() => {});
        const started = Date.now();

        await expect(withDeadline(() => hanging, { timeoutMs: 100 })).rejects.toThrow(
            /deadline exceeded/,
        );

        expect(Date.now() - started).toBeLessThan(5_000);
    });

    it('reports the deadline as a ProviderDeadlineError with the timeout', async () => {
        const hanging = new Promise<string>(() => {});
        const error = await withDeadline(() => hanging, { timeoutMs: 50 }).catch((e) => e);

        expect(error).toBeInstanceOf(ProviderDeadlineError);
        expect((error as ProviderDeadlineError).reason).toBe('timeout');
        expect((error as ProviderDeadlineError).timeoutMs).toBe(50);
    });

    it('aborts the signal it hands to the transport when the deadline hits', async () => {
        let seen: AbortSignal | undefined;
        const hanging = new Promise<string>(() => {});

        await expect(
            withDeadline((signal) => {
                seen = signal;
                return hanging;
            }, { timeoutMs: 50 }),
        ).rejects.toThrow(/deadline exceeded/);

        expect(seen?.aborted).toBe(true);
    });

    it('rejects when the caller aborts', async () => {
        const controller = new AbortController();
        const hanging = new Promise<string>(() => {});
        const call = withDeadline(() => hanging, { signal: controller.signal });

        controller.abort();

        const error = await call.catch((e) => e);
        expect(error).toBeInstanceOf(ProviderDeadlineError);
        expect((error as ProviderDeadlineError).reason).toBe('aborted');
    });

    it('returns the value when the call finishes inside the deadline', async () => {
        await expect(withDeadline(async () => 'ok', { timeoutMs: 5_000 })).resolves.toBe('ok');
    });
});

// ─── OpenRouter over REST ────────────────────────────────────────

describe('OpenRouterProvider', () => {
    it('returns the message content of the first choice', async () => {
        process.env.OPENROUTER_API_KEY = 'test-key';
        const fetchMock = vi.fn(async () =>
            new Response(
                JSON.stringify({ choices: [{ message: { content: 'feat: hello' } }] }),
                { status: 200 },
            ),
        );
        vi.stubGlobal('fetch', fetchMock);

        const out = await new OpenRouterProvider('anthropic/claude-sonnet-4').generate('prompt');

        expect(out).toBe('feat: hello');
    });

    it('posts to the chat-completions endpoint with the key and the model', async () => {
        process.env.OPENROUTER_API_KEY = 'test-key';
        const fetchMock = vi.fn(async () =>
            new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
                status: 200,
            }),
        );
        vi.stubGlobal('fetch', fetchMock);

        await new OpenRouterProvider('some/model').generate('the prompt');

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe(OPENROUTER_ENDPOINT);
        expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
        expect(JSON.parse(init.body as string)).toEqual({
            model: 'some/model',
            messages: [{ role: 'user', content: 'the prompt' }],
        });
    });

    it('fails with the HTTP status when the endpoint rejects the call', async () => {
        process.env.OPENROUTER_API_KEY = 'test-key';
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response('nope', { status: 429 })),
        );

        await expect(new OpenRouterProvider().generate('prompt')).rejects.toThrow(
            /OpenRouter 429/,
        );
    });

    it('ends at the deadline when the request hangs', async () => {
        process.env.OPENROUTER_API_KEY = 'test-key';
        const fetchMock = hangingFetch();
        vi.stubGlobal('fetch', fetchMock);

        const started = Date.now();
        await expect(
            new OpenRouterProvider().generate('prompt', { timeoutMs: 100 }),
        ).rejects.toThrow(/deadline exceeded/);
        expect(Date.now() - started).toBeLessThan(5_000);

        // The transport was cancelled, not just abandoned.
        const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect((init.signal as AbortSignal).aborted).toBe(true);
    });
});

// ─── Anthropic-compatible over REST ──────────────────────────────

describe('AnthropicCompatibleProvider', () => {
    it('returns the joined text blocks', async () => {
        process.env.ANTHROPIC_API_KEY = 'test-key';
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                new Response(
                    JSON.stringify({
                        content: [
                            { type: 'text', text: 'feat: ' },
                            { type: 'text', text: 'hello' },
                        ],
                    }),
                    { status: 200 },
                ),
            ),
        );

        const out = await new AnthropicCompatibleProvider().generate('prompt');

        expect(out).toBe('feat: hello');
    });

    it('uses the configured base URL and model', async () => {
        process.env.ANTHROPIC_API_KEY = 'test-key';
        const fetchMock = vi.fn(async () =>
            new Response(JSON.stringify({ content: [{ text: 'ok' }] }), { status: 200 }),
        );
        vi.stubGlobal('fetch', fetchMock);

        const provider = new AnthropicCompatibleProvider({
            baseUrl: 'https://proxy.internal/',
            model: 'proxy-model',
        });
        await provider.generate('prompt');

        expect(provider.baseUrl).toBe('https://proxy.internal');
        expect(provider.model).toBe('proxy-model');
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('https://proxy.internal/v1/messages');
        expect(JSON.parse(init.body as string)).toMatchObject({
            model: 'proxy-model',
            messages: [{ role: 'user', content: 'prompt' }],
        });
    });

    it('falls back to the official endpoint and the default model', () => {
        const provider = new AnthropicCompatibleProvider();
        expect(provider.baseUrl).toBe(DEFAULT_ANTHROPIC_BASE_URL);
        expect(provider.model).toBe(DEFAULT_ANTHROPIC_MODEL);
    });

    it('reads the base URL and the model from the environment', () => {
        process.env.ANTHROPIC_BASE_URL = 'https://env.proxy';
        process.env.ANTHROPIC_MODEL = 'env-model';

        const provider = new AnthropicCompatibleProvider();
        expect(provider.baseUrl).toBe('https://env.proxy');
        expect(provider.model).toBe('env-model');
    });

    it('drops the variant suffix the API rejects', () => {
        process.env.ANTHROPIC_MODEL = 'MiniMax-M3[1m]';
        expect(new AnthropicCompatibleProvider().model).toBe('MiniMax-M3');
    });

    it('sends the key as a bearer token for a proxy and as x-api-key for the official API', async () => {
        process.env.ANTHROPIC_AUTH_TOKEN = 'proxy-token';
        const fetchMock = vi.fn(async () =>
            new Response(JSON.stringify({ content: [{ text: 'ok' }] }), { status: 200 }),
        );
        vi.stubGlobal('fetch', fetchMock);

        await new AnthropicCompatibleProvider().generate('prompt');

        const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        const headers = init.headers as Record<string, string>;
        expect(headers.authorization).toBe('Bearer proxy-token');
        expect(headers['x-api-key']).toBeUndefined();
        expect(headers['anthropic-version']).toBe('2023-06-01');

        delete process.env.ANTHROPIC_AUTH_TOKEN;
        process.env.ANTHROPIC_API_KEY = 'official-key';
        await new AnthropicCompatibleProvider().generate('prompt');

        const [, init2] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
        const headers2 = init2.headers as Record<string, string>;
        expect(headers2['x-api-key']).toBe('official-key');
        expect(headers2.authorization).toBeUndefined();
    });

    it('ends at the deadline when the request hangs', async () => {
        process.env.ANTHROPIC_API_KEY = 'test-key';
        const fetchMock = hangingFetch();
        vi.stubGlobal('fetch', fetchMock);

        const started = Date.now();
        await expect(
            new AnthropicCompatibleProvider().generate('prompt', { timeoutMs: 100 }),
        ).rejects.toThrow(/deadline exceeded/);
        expect(Date.now() - started).toBeLessThan(5_000);

        const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect((init.signal as AbortSignal).aborted).toBe(true);
    });
});
