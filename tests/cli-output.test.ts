/**
 * The CLI's output must arrive through a pipe, whole.
 *
 * better-logger writes through a transport queue: the bytes leave the
 * process a tick AFTER the call that produced them. A `process.exit()`
 * right after a log call kills the process before that happens, so the
 * output disappears when stdout/stderr is a pipe — which is how an
 * agent or a CI job runs the CLI.
 *
 * These tests spawn the real entry points as subprocesses with their
 * output piped and check that what comes out is the whole thing: not
 * empty, and not truncated at the tail.
 *
 * @module tests/cli-output
 */
import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

interface IRunResult {
    stdout: string;
    stderr: string;
    code: number | null;
}

/**
 * Run the CLI as a subprocess with its output piped.
 * @param args - Arguments after the entry point.
 * @returns What came out of the pipes and the exit code.
 */
function runCli(entry: string, args: string[]): Promise<IRunResult> {
    return new Promise((resolveRun) => {
        const child = spawn('bun', [entry, ...args], {
            cwd: REPO_ROOT,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
        child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
        child.on('close', (code) => resolveRun({ stdout, stderr, code }));
    });
}

/** stdout and stderr together: the CLI writes its human output to one of them. */
function all(result: IRunResult): string {
    return result.stdout + result.stderr;
}

describe('CLI output through a pipe', () => {
    it('keryx --help writes the whole help', async () => {
        const result = await runCli('src/commit-generator.ts', ['--help']);

        expect(result.code).toBe(0);
        expect(all(result).length).toBeGreaterThan(0);
        expect(all(result)).toContain('Usage: keryx');
        // The tail of the help: if the output were cut short, this is
        // the line that would be missing.
        expect(all(result)).toContain('8  staging error');
    });

    it('keryx --list-providers writes the whole provider table', async () => {
        const result = await runCli('src/commit-generator.ts', ['--list-providers']);

        expect(result.code).toBe(0);
        expect(all(result)).toContain('anthropic-compatible');
        expect(all(result)).toContain('Decision providers');
        // The tail of the table.
        expect(all(result)).toContain('jev');
    });

    it('keryx release-notes --help writes the whole help', async () => {
        const result = await runCli('src/commit-generator.ts', ['release-notes', '--help']);

        expect(result.code).toBe(0);
        expect(all(result)).toContain('Usage: keryx release-notes');
        expect(all(result)).toContain('--prerelease');
    });

    it('keryx-init --help writes the whole help', async () => {
        const result = await runCli('src/setup-wizard.ts', ['--help']);

        expect(result.code).toBe(0);
        expect(all(result)).toContain('Setup Wizard');
        expect(all(result)).toContain('--dry-run');
    });

    it('keryx-version --help writes the whole help', async () => {
        const result = await runCli('src/version-manager.ts', ['--help']);

        expect(result.code).toBe(0);
        expect(all(result)).toContain('Version Manager');
        expect(all(result)).toContain('--prefix');
    });

    it('keryx-version writes the error message before exiting non-zero', async () => {
        const result = await runCli('src/version-manager.ts', ['--type', 'bogus']);

        expect(result.code).toBe(1);
        expect(all(result)).toContain('Invalid version type: bogus');
    });
});
