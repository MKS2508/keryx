<div align="center">

# Keryx

**AI-Powered Git Commit Generation with Multi-Provider Support**

[![License](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)
[![npm](https://img.shields.io/npm/v/@mks2508/keryx?style=for-the-badge&logo=npm)](https://www.npmjs.com/package/@mks2508/keryx)
[![Bun](https://img.shields.io/badge/Bun-1.0+-ff69b4?style=for-the-badge&logo=bun)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-blue?style=for-the-badge&logo=typescript)](https://typescriptlang.org)

*Formerly `gemini-commit-wizard`. Transform your git workflow with intelligent commit generation powered by multiple AI providers*

</div>

---

## Features

- **Hybrid Pipeline**: `jev` classifies the diff into typed decisions, `agy` writes the commit body with them
- **Multi-Provider AI**: agy, Gemini SDK, Groq, OpenRouter (300+ models), any Anthropic-compatible endpoint, or Gemini CLI
- **Deadlines**: every AI call takes a timeout and/or an abort signal, and ends on time
- **Auto-Detection**: Automatically selects the best available provider from your environment
- **Per-Project Config**: `.commit-wizard.json` for project-specific context, components, and preferences
- **Agent-First**: `--agent`/`--ci` mode, JSON envelopes on stdout, meaningful exit codes
- **Structured Commits**: Consistent format with `<technical>` and `<changelog>` sections
- **Release-Note Trailers**: Proposes `Release-Note:` / `Breaking:` / `Upgrade-Step:` / `Security:` trailers so a deterministic changelog pipeline (styx-style `release:plan`) can turn commit bodies into release prose
- **Multi-Commit Support**: Automatically separates logical changes into multiple commits
- **Staging Controls**: `--staged-only` / `--all` / `--add <files>` instead of blanket `git add -A`
- **Push Safety**: Push is opt-in (`--confirm-push`), protected branches ask twice
- **Version Management**: Semantic versioning with automated changelog generation
- **Cross-Platform**: Works on macOS, Linux, and Windows

## AI Providers

### Text providers (they write the commit body)

| Provider | `--provider` | Env Variable | Default Model | Notes |
|----------|--------------|-------------|---------------|-------|
| **agy** | `agy` | _(needs `agy` binary)_ | CLI default | v3.1 default; a heavy CLI-backed LLM |
| **Gemini SDK** | `gemini-sdk` | `GEMINI_API_KEY` | `gemini-2.5-flash` | Fast |
| **Groq** | `groq` | `GROQ_API_KEY` | `llama-3.3-70b-versatile` | Ultra-fast, best latency |
| **OpenRouter** | `openrouter` | `OPENROUTER_API_KEY` | `anthropic/claude-sonnet-4` | 300+ models, over REST |
| **Anthropic-compatible** | `anthropic-compatible` | `ANTHROPIC_AUTH_TOKEN` or `ANTHROPIC_API_KEY` | `claude-sonnet-4-5` | Any endpoint with the Anthropic messages API |
| **Gemini CLI** | `gemini-cli` | _(needs `gemini` binary)_ | CLI default | No API key needed |

**Auto-detection order**: agy > Gemini SDK > Groq > OpenRouter >
Anthropic-compatible > Gemini CLI. The first provider with a valid API key
(or binary) is used.

### Decision provider (it classifies the diff)

| Provider | `--decision-provider` | Env Variable | Default Model | Notes |
|----------|-----------------------|-------------|---------------|-------|
| **jev** | `jev` | `JEV_API_KEY` or `TYPESAFE_API_KEY` | `jev-latest` | TypeSafe's System One Model; typed answers with calibrated probabilities |

The decision provider is opt-in: without it keryx runs text-only.

### Anthropic-compatible endpoints

Any endpoint that speaks the Anthropic messages API works — the official
one or a proxy in front of another model:

```bash
export ANTHROPIC_BASE_URL=https://proxy.internal   # optional, defaults to the official API
export ANTHROPIC_MODEL=my-model                     # optional
export ANTHROPIC_AUTH_TOKEN=...                     # proxies (bearer)
# or
export ANTHROPIC_API_KEY=...                        # the official API (x-api-key)
```

### Deadlines

Every provider call takes a deadline, so a hung AI call cannot hang the
caller:

```typescript
const text = await provider.generate(prompt, { timeoutMs: 30_000 });
const text = await provider.generate(prompt, { signal: controller.signal });
```

The call ends at the deadline even when the transport ignores the abort
signal, and the request is cancelled rather than abandoned. `keryx
release-notes` uses a 30 s default (`KERYX_AI_TIMEOUT_MS`).

## Quick Start

### Prerequisites

- [Bun](https://bun.sh) runtime installed
- At least ONE of:
  - the `agy` binary installed (v3.1 default text provider)
  - `GEMINI_API_KEY` environment variable (for Gemini SDK)
  - `GROQ_API_KEY` environment variable (for Groq)
  - `OPENROUTER_API_KEY` environment variable (for OpenRouter)
  - `ANTHROPIC_AUTH_TOKEN` or `ANTHROPIC_API_KEY` (for an Anthropic-compatible endpoint)
  - [Gemini CLI](https://ai.google.dev/gemini-api/docs/gemini-cli) binary installed (fallback)
- Optional, for the hybrid pipeline: `JEV_API_KEY` (or `TYPESAFE_API_KEY`)
  enables the decision provider that classifies the diff.

### Installation

```bash
# Install as a dependency in your project
npm install @mks2508/keryx
# or
bun add @mks2508/keryx

# Or clone for standalone use
git clone https://github.com/MKS2508/keryx.git
cd keryx
bun install
```

### Basic Usage

```bash
# Headless commit generation (auto-detects provider)
keryx

# Use a specific provider
keryx --provider groq

# Use a specific provider + model
keryx --provider openrouter --model anthropic/claude-sonnet-4

# Auto-approve without confirmation
keryx --auto-approve --no-push

# List available providers and their status
keryx --list-providers
```

When running from a checkout instead of an installed bin, use
`bun src/commit-generator.ts [options]`.

### Usage as npm dependency

When installed as a project dependency, invoke via bun:

```bash
# In your package.json scripts:
{
  "commit": "bun node_modules/@mks2508/keryx/src/commit-generator.ts",
  "commit:auto": "bun node_modules/@mks2508/keryx/src/commit-generator.ts --auto-approve --no-push"
}
```

## How It Works

1. **Change Analysis**: Scans your git repository for staged and unstaged changes
2. **Project Context**: Loads `.commit-wizard.json` (or auto-detects from `package.json`)
3. **AI Processing**: Sends structured prompts to the selected AI provider
4. **Commit Generation**: Creates well-formatted commits with technical details and changelog entries
5. **Auto-Execution**: Optionally executes commits and pushes to remote

## Project Configuration

Create a `.commit-wizard.json` in your project root for project-specific AI context:

```json
{
  "name": "my-project",
  "description": "Brief description of your project",
  "version": "1.0.0",
  "techStack": ["TypeScript", "React", "Node.js"],
  "targetPlatform": "Web",
  "components": [
    { "id": "api", "path": "src/api/", "name": "REST API" },
    { "id": "ui", "path": "src/components/", "name": "UI Components" },
    { "id": "db", "path": "src/database/", "name": "Database Layer" }
  ],
  "commitFormat": {
    "titleLanguage": "english",
    "bodyLanguage": "spanish",
    "includeTechnical": true,
    "includeChangelog": true
  },
  "provider": "groq",
  "model": "llama-3.3-70b-versatile"
}
```

### Config Resolution Order

1. `.commit-wizard.json` in project root (highest priority)
2. `"commitWizard"` key in `package.json`
3. Auto-detected from `package.json` name, description, and dependencies

### Components

When `components` are defined, the AI uses component IDs as commit scope areas:

```
feat(api): add pagination endpoint
fix(ui): correct button alignment on mobile
refactor(db): optimize query for user lookup
```

### Commit Format

| Option | Values | Description |
|--------|--------|-------------|
| `titleLanguage` | `english`, `spanish`, etc. | Language for commit title |
| `bodyLanguage` | `english`, `spanish`, etc. | Language for commit description |
| `includeTechnical` | `true`/`false` | Include `<technical>` section |
| `includeChangelog` | `true`/`false` | Include `<changelog>` section |
| `includeTrailers` | `true`/`false` | Propose release-note trailers when justified |

## Commit Format

Generated commits follow a structured format:

```
feat(auth): implement OAuth2 integration with Google

Adds complete OAuth2 authentication flow with Google provider.

<technical>
- Added GoogleOAuthProvider class with token management
- Implemented refresh token rotation in AuthService
- Created user profile synchronization with Google API
</technical>

<changelog>
## [New]
OAuth2 authentication with Google for seamless user login
</changelog>

Release-Note: login with your Google account
```

### Release-Note Trailers

When a change justifies it, keryx appends git trailers at the end of the
commit message. A downstream changelog pipeline reads them to build the
release notes deterministically — no AI in the release path:

| Trailer | When |
|---------|------|
| `Release-Note:` | feat/fix with user-visible impact (one user-facing sentence) |
| `Breaking:` | breaks compatibility, contract, or expected behavior |
| `Upgrade-Step:` | upgrading requires a migration step (contract, schema, config) |
| `Security:` | fixes or hardens security |

A feat/fix proposal without a `Release-Note:` triggers a warning (never a
block) — the release changelog would have no prose for that commit.

## CLI Reference

### Release Notes (propose-only)

```bash
keryx release-notes --styx-root <path> [--from <rev>] [--to <rev>] [--prerelease alpha] [--json] [--dry-run]
```

Analyzes the commits of a styx release plan (`bun run release:plan --json`,
JSON-over-subprocess — no styx code is imported) and proposes the
release-note trailers they are missing, via the configured provider. Output:
human markdown, or a JSON envelope with `--json`.

- The styx checkout path comes from `--styx-root` or `"styx": { "root": "..." }`
  in `.commit-wizard.json`.
- **Never writes**: keryx does not amend commits and does not touch
  changelogs. The prose enters the repo through a release PR reviewed by a
  human (`--dry-run` is the documented posture and the only mode).
- Bound the range with `--from`/`--to`/`--prerelease` (passed through to
  `release:plan`). On tag-less histories the default plan spans every
  commit ever, which makes the candidate set unusably large.

### Commit Generation

```bash
keryx [options]
```

| Option | Description | Values |
|--------|-------------|--------|
| `--provider` | AI provider to use | `agy`, `gemini-sdk`, `groq`, `openrouter`, `anthropic-compatible`, `gemini-cli` |
| `--decision-provider` | Decision provider to use | `jev` |
| `--model` | Override default model | Any model ID supported by the provider |
| `--context` | Describe the work being done | Any descriptive text |
| `--context-file` | Read context from a file | Path |
| `--work-type` | Type of work | `feature`, `fix`, `refactor`, `docs`, `test` |
| `--affected-components` | Components changed | Comma-separated list |
| `--staged-only` / `--all` / `--add` | Staging mode | Mutually exclusive |
| `--agent` / `--ci` | Non-interactive, error on ambiguity | Boolean flag |
| `--auto-approve` | Execute proposed commits | Boolean flag |
| `--confirm-push` | Opt into push (with confirmation) | Boolean flag |
| `--dry-run` | Show proposals, execute nothing | Boolean flag |
| `--json` | JSON envelope on stdout | Boolean flag |
| `--list-providers` | Show available providers | Boolean flag |

Environment variable `COMMIT_WIZARD_PROVIDER` can also be used to set the default provider.

### Version Management

```bash
keryx-version [options]
```

| Option | Description |
|--------|-------------|
| `--type major\|minor\|patch` | Force version bump type |
| `--prefix alpha\|beta` | Add pre-release prefix |
| `--sync` | Sync versions across packages |
| `--init` | Initialize from git history |

## Project Structure

```
keryx/
├── src/
│   ├── providers/            # Multi-provider AI abstraction layer
│   ├── types/                # Domain type definitions
│   ├── utils/                # Terminal capabilities + output formatting
│   ├── project-config.ts     # Project config loader (.commit-wizard.json)
│   ├── commit-generator.ts   # Core commit generation engine + CLI
│   ├── staging.ts            # Staging decision + application
│   ├── reporter.ts           # Exit codes + JSON envelopes for agents
│   ├── setup-wizard.ts       # Interactive .commit-wizard.json generator
│   ├── prompt-templates.ts   # AI prompt templates and response parser
│   └── version-manager.ts    # Semantic versioning system
├── tests/                    # Vitest suite (hermetic)
├── .temp/                    # Generated files (git ignored)
├── package.json
└── README.md
```

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Use keryx to generate your commits:
   ```bash
   bun src/commit-generator.ts
   ```
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

<div align="center">

**Made by [MKS2508](https://github.com/MKS2508)**

</div>
