/**
 * The contract keryx has with @mks2508/better-logger.
 *
 * Two things are pinned here:
 *
 * 1. The version. The package was pinned to `0.18.2-alpha.1` (an alpha of
 *    an older line) while `0.19.0` is the latest on npm — the skill
 *    (`better-logger-usage`) says 0.18.x is a full API reset and that the
 *    version numbers went 5.0.2 → 0.18.x, so a pin has to be read against
 *    that line, not against semver order.
 * 2. The API surface keryx actually calls. The package's documented recipe
 *    for a clean process shutdown is `await logger.cleanup()` (drain of the
 *    transports + reset of the logger state); if a future upgrade drops
 *    one of these, the CLI's exit paths break silently at runtime.
 *
 * @module tests/better-logger-contract
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import logger from '@mks2508/better-logger';
import { installShutdownHandlers, signalExitCode } from '@mks2508/better-logger/node';

const PACKAGE_JSON = new URL('../package.json', import.meta.url);
const INSTALLED = new URL('../node_modules/@mks2508/better-logger/package.json', import.meta.url);

/** The lowest version keryx is written against. */
const MINIMUM_VERSION = '0.19.0';

function readJson(url: URL): Record<string, unknown> {
    return JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>;
}

/** Compare two dotted versions numerically (0.18.5 > 0.18.2). */
function isAtLeast(version: string, minimum: string): boolean {
    const a = version.split('.').map((part) => Number.parseInt(part, 10));
    const b = minimum.split('.').map((part) => Number.parseInt(part, 10));
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const left = a[i] ?? 0;
        const right = b[i] ?? 0;
        if (left !== right) return left > right;
    }
    return true;
}

describe('better-logger — version', () => {
    it('declares the version keryx is written against', async () => {
        const pkg = readJson(PACKAGE_JSON);
        const declared = (pkg.dependencies as Record<string, string>)['@mks2508/better-logger'];

        expect(declared).toBeDefined();
        expect(isAtLeast(declared!, MINIMUM_VERSION)).toBe(true);
    });

    it('has the declared version installed', async () => {
        const pkg = readJson(PACKAGE_JSON);
        const declared = (pkg.dependencies as Record<string, string>)['@mks2508/better-logger'];
        const installed = (readJson(INSTALLED)).version as string;

        expect(installed).toBe(declared);
    });
});

describe('better-logger — API surface keryx uses', () => {
    it('exposes the documented shutdown recipe', () => {
        // https://mks2508.github.io/advanced-logger/docs/transports.md
        expect(typeof logger.cleanup).toBe('function');
        expect(typeof logger.flushTransports).toBe('function');
        expect(typeof logger.closeTransports).toBe('function');
    });

    it('exposes the CLI shutdown helper from the /node subpath', () => {
        expect(typeof installShutdownHandlers).toBe('function');
        expect(typeof signalExitCode).toBe('function');
        expect(signalExitCode('SIGINT')).toBe(130);
        expect(signalExitCode('SIGTERM')).toBe(143);
    });

    it('exposes the verbosity control the CLI uses', () => {
        expect(typeof logger.setVerbosity).toBe('function');
    });

    it('exposes the CLI primitives the CLI uses', () => {
        expect(typeof logger.header).toBe('function');
        expect(typeof logger.blank).toBe('function');
        expect(typeof logger.info).toBe('function');
        expect(typeof logger.divider).toBe('function');
    });
});
