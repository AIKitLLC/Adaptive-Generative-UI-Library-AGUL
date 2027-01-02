# AGENTS.md — Swarm Development Guide

> Instructions for AI agents working on AGUL (Adaptive Generative UI Library)

## Mission

Transform AGUL from OpenAPI demo into a **publishable library** that AI agents use to generate dynamic React admin UIs from API specs.

## Monorepo Structure

```
packages/
  core/     @aikitstudio/agul-core   — parser, generator, types (no React)
  react/    @aikitstudio/agul-react  — AGULRenderer, ListView, DetailView, FormView
  mcp/      @aikitstudio/agul-mcp    — MCP server for agents
apps/
  demo/     @aikitstudio/agul-demo   — Vite demo app (dogfood target)
```

## Dev Commands (fast path)

```bash
npm install          # once
npm run dev          # turbo: watch core + react + demo
npm run build        # build all packages
npm run test         # vp test (Vite+ / Vitest 5)
npm run test:e2e     # Playwright demo + MCP validation
npm run typecheck    # TS 7 strict across workspace
npm run swarm:status # open GitHub issues by phase
npm run swarm:next   # pick next unassigned swarm task
```

## Swarm Workflow

1. **Pick task**: `npm run swarm:next` or `gh issue list --label swarm`
2. **Branch**: `feat/issue-<number>-<short-slug>`
3. **Implement**: smallest safe diff, match existing conventions
4. **Verify**: `npm run build && npm run test && npm run typecheck && npm run lint && npm run verify-pack` (plus `npm run test:e2e` for UI flows)
5. **PR**: `gh pr create` with `Closes #<number>` in body
6. **Autopilot**: fix review findings, then merge at the merge gate (below)

### Ship-Validate Cycle (2-iter)

- **Iter N (ship)**: land pattern/infrastructure (e.g. library packaging)
- **Iter N+1 (validate)**: apply pattern once (e.g. fresh app imports @aikitstudio/agul-react)

Never ship pattern N+1 until pattern N has one validation.

## Phase Roadmap

| Phase | Label | Focus |
|-------|-------|-------|
| 0 | `phase:0-infra` | Monorepo, TS7, turbo, CI |
| 1 | `phase:1-library` | npm publish, exports |
| 2 | `phase:2-agent-api` | AGULRenderer, MCP tool, JSON Schema |
| 3 | `phase:3-features` | pagination, auth, plugins |
| 4 | `phase:4-production` | E2E, docs, v1.0 |

See `.planning/SWARM_ROADMAP.md` for full backlog.

## Public API (do not break without issue)

```tsx
import { AGULRenderer, createAGULFromSpec } from '@aikitstudio/agul-react';

<AGULRenderer spec={openApiJson} baseUrl="https://api.example.com" />
// sign-in from securitySchemes + role/scope gating (docs/auth.md)
<AGULRenderer specUrl="/openapi.json" auth={{ oauth: { clientId: 'ui' } }} authorities={['admin']} />
```

## MCP Server (for Cursor/Claude agents)

```bash
# Add to MCP config (stdio):
# { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp"] }

# Or from monorepo after build:
node packages/mcp/dist/cli.js
```

**Tool:** `generate_ui_from_openapi`

| Param | Type | Description |
|-------|------|-------------|
| `spec` | object | OpenAPI 3.0 / Swagger 2.0 JSON |
| `baseUrl` | string? | Override API base URL |
| `previewBaseUrl` | string? | Demo URL for preview link |
| `includeOperationSummaries` | boolean? | Also return operation summaries + decision schema/instructions |
| `decisions` | array? | Your layout decisions `{ operationId, kind: crud\|action\|chat\|hidden, label?, group?, chat? }` |

Returns: routes, menu, pages (action/chat), decisions, React embed snippet, optional previewUrl.
See `docs/ui-decisions.md` for the decision layers.

Programmatic (tests):

```ts
import { generateUIFromOpenAPI } from '@aikitstudio/agul-mcp';
const config = await generateUIFromOpenAPI(spec);
```

## Code Conventions

- TypeScript 7 strict, `verbatimModuleSyntax`
- Packages use `.js` extensions in imports
- `@aikitstudio/agul-core` has zero React dependency
- Presentation (crud/action/chat/hidden) is decided in `packages/core/src/decisions.ts` (`planUi`); views never classify endpoints themselves
- CRUD wiring lives in `buildResources` (`packages/core/src/resources.ts`); views receive a `Resource`, never re-derive relations from paths
- Access control is decided in `planUi(api, decisions, { grants })` (`packages/core/src/security.ts`); views only check whether an operation is present
- Credentials are attached in `packages/react/src/auth/` and only to the API origin; never send them elsewhere
- Use `App.useApp()` for `message`/`modal` (antd's static helpers render nothing under React 19)
- Build API URLs with `buildApiUrl`/`joinUrl` (never `new URL(path, base)`, it drops the server base path)
- Components use Ant Design + SWR + axios
- No comments unless non-obvious business logic

## PR Rules

- One issue per PR when possible
- Link issue: `Closes #123`
- No force-push to main
- No automatic CI: AI Kit LLC repos run CI by hand only. Commits and merge titles carry `[skip ci]`; the gate below uses local checks.

## Merge gate (agents merge)

Why: the owner reviews at the high level only (Dec 9 2026). PRs that wait on a person stall, so agents review and merge, and the gate keeps the quality.

An agent may squash-merge its PR into `main` when all of these hold:

1. An independent sub-agent reviewed the diff (correctness, security against untrusted input, tests). Every `block` finding is fixed and re-reviewed; `warn` findings are fixed or listed in the review comment.
2. Local `npm run build`, `test`, `typecheck`, `lint` and `verify-pack` pass at the PR head (e2e too when the PR touches UI flows and a browser is available).
3. A review comment on the PR gives the verdict, the evidence for each claim, what was not run, and the WHY. It tags the review agents: `@tony-aikit` for security, `@tuannx` for UX on UI changes.
4. The PR follows the plan and priority, and has no merge conflict.
5. The PR body has a Before / After section: screenshots of the same screen before and after ("Before: n/a (new screen)" for a new screen), or "No UI change" with a one-line reason. Why: AGUL is a UI library, and green tests do not prove the UI is right. The reviewing sub-agent checks that the screenshots exist and match the diff, and checks any "No UI change" claim against it; a diff under `packages/react`, `packages/chat`, `apps/demo` or `site/` that changes what is drawn needs screenshots. Agents cannot upload images through the API and often have no local browser, so they use the long-lived `preview/media` branch (see CONTRIBUTING, "Screenshots without a local browser"): after `npm run build`, `node scripts/preview-media.mjs page <name>` publishes a demo page there (build from `main` first for a "before" shot, or the page shows the PR's code), the agent opens it in its cloud browser, and `node scripts/preview-media.mjs shots <pr> <png>...` stores the pictures and prints links pinned to a commit. The adapters (AI SDK, CopilotKit, assistant-ui, A2UI) are drawn on `integrations.html`, with `?answered` for the answered view. Never make a temp branch for pictures: GitHub may refuse to let an agent delete it. When no browser is available to take them, the PR says so and is not merged until someone adds them.

Still the owner's call, never merged or done by an agent: npm publish, pushing `v*` tags or release config, deploys (GitHub Pages, Cloudflare), secrets, repository permissions or branch protection, anything that costs money, and work off the plan.

## Agent Spawn Hints

When spawning parallel subagents:

| Agent | Scope | Package |
|-------|-------|---------|
| core-agent | parser, generator, tests | `packages/core` |
| react-agent | components, AGULRenderer | `packages/react` |
| demo-agent | demo app, examples | `apps/demo` |
| infra-agent | CI, turbo, scripts | root `.github/`, `scripts/` |

Avoid two agents editing the same package in one PR.

## Review doctrine

Org doctrine: [red-team doctrine](https://github.com/AIKitLLC/.github/blob/main/doctrine/redteam.md) for every PR (each claim maps to a test, artifact field or SHA) and [UI/UX guidance](https://github.com/AIKitLLC/.github/blob/main/doctrine/ui-ux.md) for UI changes. This repository's rules win on conflict, including the merge gate above.

Pull-request review follows the public ArcadeAttest review loop (https://github.com/arcade-red-team/arcade-attest, MIT License, Copyright (c) 2026 Tony Nguyen), pinned at commit `1ee3049faa6b3b6dfc5f5cf1cab5ad0d32006964`. The analyzer is arcade-agent (https://github.com/arcade-agent/arcade-agent, MIT License, Copyright (c) 2026 Duc Le), run by hand (commits carry `[skip ci]`) as the Action pinned at release v0.4.1 (`2fde72bcf6cd1f861b8f25b09c0a1d7bc83b820d`) in `.github/workflows/architecture.yml`.

The verdict is `pass`, `warn`, or `block`. Every claim must map to evidence: a test name, an artifact field, or a commit SHA. No LLM judge: an agent's review is input, and the verdict stands only on the evidence it cites. Agents merge only at the merge gate above; release and publish stay with the owner. This repository does not run a blocking doctrine workflow and does not use ArcadeAttest's on-chain or EAS features.
