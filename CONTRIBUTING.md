# Contributing

Thanks for helping build AGUL. This guide covers setup, everyday commands, and what a pull request needs.

## Prerequisites

- Node.js `^22.18.0 || ^24.11.0 || >=26.0.0` (see `engines` in `package.json`)
- npm 10+

## Setup

```bash
git clone https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL.git
cd Adaptive-Generative-UI-Library-AGUL
npm install
```

## Repository layout

```text
packages/core/            @aikitstudio/agul-core — parser, generator (no React)
packages/react/           @aikitstudio/agul-react — AGULRenderer, CRUD views
packages/mcp/             @aikitstudio/agul-mcp — MCP server for agents
apps/demo/                @aikitstudio/agul-demo — Vite demo app
apps/validate-consumer/   ship-validate: workspace import smoke test
```

## Everyday commands

```bash
npm run dev          # turbo: watch all packages + demo at :5173
npm run build        # build core → react → demo
npm run test         # vp test (Vite+ / Vitest 5)
npm run test:e2e     # Playwright demo + MCP validation
npm run typecheck    # turbo typecheck
npm run verify-pack  # npm pack + validate-consumer build
```

Run a single package's tests with a workspace filter, e.g.:

```bash
npm run test --workspace=@aikitstudio/agul-core
```

## Changesets

Changes that affect a published package need a changeset. Run `npm run changeset`, pick the packages and bump type, and commit the generated file. Maintainers publish through the `Publish` workflow, either manually or by pushing a `vX.Y.Z` tag from the default branch that matches a package version. See [docs/releasing.md](docs/releasing.md).

## Picking an issue

- `good first issue` — small, well-scoped tasks for first-time contributors.
- `help wanted` — tasks the maintainers would like help with.
- The `swarm` label marks issues picked up by the agent workflow described in [AGENTS.md](AGENTS.md).

## Pull requests

Follow the checklist in [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md): the build must pass, tests must pass, typecheck must pass, and the summary must say what changed and why. Link the issue your PR closes.

Every pull request needs a **Before / After** section. AGUL is a UI library, so reviewers and users need to see what changed, and green tests do not prove the UI is right. Add a screenshot or short GIF of the same screen before and after your change. For a new screen, write "Before: n/a (new screen)". If the PR changes no UI, write "No UI change" and give the reason in one line instead of leaving the section empty; reviewers check that claim against the diff. Dragging images into the PR description or a comment is the easiest way to attach them.

### Screenshots without a local browser

Why: AI agents and some contributors cannot run a browser locally, and a temp branch per PR leaves branches behind that nobody can delete. So previews and PR pictures live on one long-lived branch, `preview/media`. It holds only built, minified demo pages (`previews/`) and real PNG files (`shots/pr-<n>/`): no repo source, no `.env`, no secrets. The script refuses symlinks and non-PNG files, and pushes only to `origin` when that is this repo (from a fork, attach pictures by hand instead). It never merges into `main` and is never force-pushed. Each page is about 1.5 MB, so publish a page only when the screen changed.

1. `npm run build`, then `node scripts/preview-media.mjs page integrations` (or `genui`, `chat`). It prints a raw.githack link to the page, pinned to a commit.
2. Open the link and take the screenshots. `integrations.html` draws the same `agul_form` call with every adapter (AI SDK, CopilotKit, assistant-ui, A2UI); add `?answered` to see each adapter after the user answered.
3. Save the screenshots as PNG files on the machine where you run the script (agents: the browser tool's saved picture path). Then `node scripts/preview-media.mjs shots <pr-number> before.png after.png` stores the pictures and prints Markdown image links, pinned to a commit, for the PR body.

For a "before" picture, run step 1 from `main` first. Links stay valid when the branch moves on, because they point at a commit.

For larger changes, open an issue first so the approach can be discussed before you build it.
