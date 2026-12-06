# Changelog

All notable changes to keryx are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.0.0] - 2026-12-06

The rename to **keryx**, the v3.1 hybrid pipeline, and a deadline on every
AI call.

### Breaking

- **The package is now `@mks2508/keryx`.** The unscoped `keryx` name on npm
  belongs to an unrelated framework, so the package ships under the
  `@mks2508` scope. `npm install @mks2508/keryx`.
- **The binaries are renamed**: `gemini-commit` → `keryx`,
  `gemini-commit-init` → `keryx-init`, `gemini-version` → `keryx-version`.
  `keryx-gen` is gone — it pointed at the same file as `keryx` since v3
  merged the interactive UI into the single CLI.
- **The interactive UI (`commit-ui.ts`) is removed.** `keryx` is the CLI;
  the old `gemini-commit` dialog flow no longer exists.
- **The TPV release flow and the legacy git layer are removed**
  (`auto-release-gemini.ts`, `git-client.ts`, `git-utils.ts`,
  `github-release-manager.ts`).

### Added

- **Hybrid pipeline (v3.1)**: `jev` (TypeSafe's System One Model) classifies
  the diff into typed decisions; `agy` (a CLI-backed LLM) writes the commit
  body with those decisions as structured context. Text-only mode still
  works when no decision provider is configured.
- **Release-note trailers**: keryx proposes `Release-Note:`, `Breaking:`,
  `Upgrade-Step:` and `Security:` trailers at commit time, so a
  deterministic changelog pipeline can turn commit bodies into release
  prose without an AI in the release path.
- **`keryx release-notes`**: a propose-only subcommand that finds the
  commits of a release plan missing their trailers and proposes the
  missing ones. It never writes: the prose enters the repo through a
  reviewed release PR.
- **New provider `anthropic-compatible`**: any endpoint that speaks the
  Anthropic messages API — the official one or a proxy in front of another
  model. The base URL (`ANTHROPIC_BASE_URL`) and the model
  (`ANTHROPIC_MODEL`) are configurable; proxies authenticate with
  `ANTHROPIC_AUTH_TOKEN` (bearer) and the official API with
  `ANTHROPIC_API_KEY` (`x-api-key`).
- **A deadline on every provider call**: `generate()` takes a `timeoutMs`
  and/or an `AbortSignal`, and every provider honours it. The call ends at
  the deadline even when the transport ignores the signal, and the request
  is cancelled rather than abandoned. `release-notes` uses a 30 s default
  (`KERYX_AI_TIMEOUT_MS`), so a stuck AI call cannot block a release.

### Changed

- **OpenRouter talks to the REST endpoint.** The SDK nests the payload
  under `chatGenerationParams` and wraps the answer in an fp-style
  `Result`; the direct call is the same request with the same answer and
  one less moving part. The `@openrouter/sdk` dependency is gone.
- **better-logger 0.18.2-alpha.1 → 0.19.0.** The pin was an alpha of an
  older line; 0.19.0 is the latest on npm. Two things came with it: the
  logger writes in the caller's tick when no `beforeLog` hook is
  registered, so the CLI's exits no longer need an explicit drain, and
  the graceful shutdown of a CLI (`installShutdownHandlers()`, SIGINT /
  SIGTERM → drain and exit 130/143) is now the package's API instead of a
  local copy.
- The auto-detection order is `agy` → Gemini SDK → Groq → OpenRouter →
  Anthropic-compatible → Gemini CLI.

### Fixed

- **The CLI's output now arrives through a pipe.** better-logger writes
  through a transport queue, so the bytes left the process a tick after the
  call that produced them: `keryx --help`, `keryx --list-providers` and the
  help of the other binaries printed **nothing** when the output was a pipe —
  which is how an agent or a CI job runs the CLI. Every exit of the four CLI
  entry points drains the logger before leaving.
- **Ctrl-C no longer throws the log away.** SIGINT and SIGTERM drain the
  logger and leave with the exit code the shell expects (130 / 143); before,
  a Ctrl-C during a long AI call killed the process and the buffered lines
  with it.
- The suite is hermetic: it runs with no API key in the environment and
  without touching the network.
- The smoke scripts no longer import from an absolute `/tmp/keryx` path,
  which broke `tsc --noEmit` outside the author's machine.
