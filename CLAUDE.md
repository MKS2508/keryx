# Keryx - AI-Powered Commit Generation

v3 of the former `gemini-commit-wizard`. Same multi-provider commit engine,
agent-first: headless CLI, JSON envelopes, exit codes, and release-note
trailers that feed a deterministic changelog pipeline (styx-style:
`bun run release:plan`).

## Architecture

### Multi-Provider System

Text providers share a common `IAIProvider` interface
(`src/types/provider.types.ts`, implementations in `src/providers/`); the
decision provider (`jev`) has its own `IDecisionProvider`:

| Provider | Class | Env Variable | Default Model |
|----------|-------|-------------|---------------|
| agy | `AgyProvider` | _(needs `agy` binary)_ | CLI default |
| Gemini SDK | `GeminiSdkProvider` | `GEMINI_API_KEY` | `gemini-2.5-flash` |
| Groq | `GroqProvider` | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |
| OpenRouter | `OpenRouterProvider` | `OPENROUTER_API_KEY` | `anthropic/claude-sonnet-4` |
| Anthropic-compatible | `AnthropicCompatibleProvider` | `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_API_KEY` | `claude-sonnet-4-5` |
| Gemini CLI | `GeminiCliProvider` | _(needs `gemini` binary)_ | CLI default |
| jev (decision) | `JevProvider` | `JEV_API_KEY` / `TYPESAFE_API_KEY` | `jev-latest` |

**Auto-detection order** (when no `--provider` specified):
1. `agy` binary found -> agy
2. `GEMINI_API_KEY` set -> Gemini SDK
3. `GROQ_API_KEY` set -> Groq
4. `OPENROUTER_API_KEY` set -> OpenRouter
5. `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_API_KEY` set -> Anthropic-compatible
6. `gemini` binary found -> Gemini CLI

Provider selection: `--provider <name>`, `COMMIT_WIZARD_PROVIDER` env var, or `.commit-wizard.json` `provider` field.

New providers slot into `PROVIDER_MAP` in `src/providers/index.ts` — one entry
per name, each mapping to a factory `(model?) => IAIProvider`.

### Deadlines

`generate(prompt, options?)` and `decide(state, questions, options?)` take
an `IGenerateOptions` (`timeoutMs` and/or `signal`). Every provider runs
the call through `withDeadline()` (`src/providers/deadline.ts`): the
transport gets the abort signal, and the call is raced against the abort
so it ends on time even when the transport ignores the signal. The CLI
providers pass the timeout to `Bun.spawnSync`, which kills the process at
the deadline.

### Project Configuration

`src/project-config.ts` loads config from (in priority order):
1. `.commit-wizard.json` in project root
2. `"commitWizard"` key in `package.json`
3. Auto-detected from `package.json` (name, description, dependencies)

Config fields: `name`, `description`, `version`, `techStack`, `targetPlatform`, `components[]`, `commitFormat`, `provider`, `model`.

Components are used as commit scope areas. CommitFormat controls title/body language and inclusion of technical/changelog sections.

## Project Structure

```
keryx/
├── src/
│   ├── providers/            # IAIProvider implementations + factory
│   ├── types/                # Domain type definitions
│   ├── utils/                # Terminal capabilities + output formatting
│   ├── project-config.ts     # Config loader (.commit-wizard.json / package.json)
│   ├── commit-generator.ts   # Core engine: analyzeWithAI(), git operations, CLI
│   ├── staging.ts            # Staging decision + application (spawnSync git)
│   ├── reporter.ts           # Exit codes + JSON envelopes for agents
│   ├── setup-wizard.ts       # .commit-wizard.json generator (keryx-init)
│   ├── prompt-templates.ts   # Prompt construction + response parsing
│   └── version-manager.ts    # Semantic versioning automation (keryx-version)
├── tests/                    # Vitest suite (hermetic, no API keys needed)
└── .temp/                    # Temporary prompt/response files (git ignored)
```

## Commit Message Patterns

### Structure

```
[type]([scope]): [description]

[Body in configured language]

<technical>
[Technical details: files, functions, types modified]
</technical>

<changelog>
## [Type] [Emoji]
[User-facing changelog entry]
</changelog>

Release-Note: [user-facing sentence, when justified]
```

### Release-Note Trailers

`src/trailers.ts` owns the trailer vocabulary: `Release-Note`, `Breaking`,
`Upgrade-Step`, `Security` (one `Key: value` line each, appended at the end
of the commit message, git trailer convention). The key set mirrors the
styx changelog pipeline (`scripts/release/version.ts` `trailers()`) — do not
diverge. feat/fix proposals without `Release-Note` get an advisory WARN via
`missingReleaseNoteWarnings()`; nothing is ever blocked. Toggle with
`commitFormat.includeTrailers`.

### Valid Types
- `feat(` - New functionality
- `fix(` - Bug fix
- `refactor(` - Code refactoring
- `docs(` - Documentation update
- `test(` - Tests
- `feat-phase(` - Incomplete feature (phased development)

### Response Format

The AI responds with structured proposals:

```markdown
### **Propuesta de Commit #1**
type(scope): description

Body text...

<technical>
- Technical details
</technical>

<changelog>
## [Type] [Emoji]
Changelog entry
</changelog>

---

### **Propuesta de Commit #2** (if needed)
[Same format]

---

**DECISION**: [Why single vs multiple commits]
```

## release-notes subcommand

`keryx release-notes` (src/release-notes.ts) proposes missing release-note
trailers for the commits of a styx release plan. Contract with styx is
JSON-over-subprocess: shell out to `bun run release:plan --json` in the
styx root (`--styx-root` flag or `styx.root` in .commit-wizard.json), read
commit bodies with plain git. NEVER import styx code.

Propose-only, always: keryx never amends commits nor writes changelogs —
prose enters styx through the release PR (dec-0123 D5 posture). Detection
(`missingTrailersFor`) mirrors styx semantics: feat/fix → Release-Note,
`!` → Breaking, `sec` → Security, ADDED `migrations/*.sql` → Upgrade-Step.
Range passthrough `--from/--to/--prerelease` exists because tag-less
histories plan from root and produce unbounded candidate sets. Deps
(`runPlan`/`gitBody`/`gitFiles`/`createProvider`) are injectable — tests
run with an embedded plan fixture, no subprocess.

## Commands

```bash
# Headless (auto-detects provider)
bun src/commit-generator.ts

# Specific provider
bun src/commit-generator.ts --provider groq

# Specific provider + model
bun src/commit-generator.ts --provider openrouter --model anthropic/claude-sonnet-4

# Auto-approve mode
bun src/commit-generator.ts --auto-approve --no-push

# List providers
bun src/commit-generator.ts --list-providers

# Version management
bun src/version-manager.ts              # Analyze and bump
bun src/version-manager.ts --type minor # Force minor bump
bun src/version-manager.ts --prefix alpha # Pre-release
```

Installed bins: `keryx` (commit core + `release-notes`), `keryx-init` (setup wizard),
`keryx-version` (version manager).

## SDK Notes

### OpenRouter (REST)
- `POST https://openrouter.ai/api/v1/chat/completions`
- Body: `{ model, messages: [{ role: 'user', content: prompt }] }`
- Response: `json.choices?.[0]?.message?.content`

### Anthropic-compatible (REST)
- `POST ${ANTHROPIC_BASE_URL}/v1/messages` (default base: `https://api.anthropic.com`)
- Body: `{ model, max_tokens, messages: [{ role: 'user', content: prompt }] }`
- Auth: `ANTHROPIC_AUTH_TOKEN` -> `Authorization: Bearer`; `ANTHROPIC_API_KEY` -> `x-api-key`
- Response: `json.content?.map(c => c.text ?? '').join('')`

### Gemini SDK
- `import { GoogleGenAI } from '@google/genai'`
- API: `ai.models.generateContent({ model, contents: prompt })`
- Response: `response.text`

### Groq SDK
- Default export: `import Groq from 'groq-sdk'`
- API: `client.chat.completions.create({ model, messages, temperature: 0.3 })`
- Response: `completion.choices[0]?.message?.content`

## Development

### Dependencies
- **Runtime**: Bun >= 1.0
- **AI SDKs**: `@google/genai`, `groq-sdk`, `@openrouter/sdk` (all bundled)
- **Git**: Required for change analysis

### Checks
```bash
bun install
bun run typecheck
bun run test
```

### Publishing
```bash
# Bump version in package.json (WIZARD_VERSION derives from it)
bun install
npm publish
```

Note: npm strips `.ts` bin entries. Consumers should use `bun node_modules/@mks2508/keryx/src/commit-generator.ts` in their scripts.

## Author Guidelines

- **Author**: MKS2508
- **Clean commits**: No debugging comments or unnecessary explanations
- **Focused scope**: Each commit should have a single clear purpose
