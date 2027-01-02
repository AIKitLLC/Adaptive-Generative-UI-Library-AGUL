# AGUL — Adaptive Generative UI Library

**OpenAPI in. Working React admin out.** Point AGUL at any OpenAPI 3.0 / Swagger 2.0 spec and get a complete admin UI — CRUD, action forms, streaming chat, sign-in and role-based access — with **zero code generation to maintain**. Your spec stays the single source of truth; the UI is derived from it at runtime.

[![npm — agul-react](https://img.shields.io/npm/v/@aikitstudio/agul-react?label=%40aikitstudio%2Fagul-react)](https://www.npmjs.com/package/@aikitstudio/agul-react)
[![npm — agul-mcp](https://img.shields.io/npm/v/@aikitstudio/agul-mcp?label=%40aikitstudio%2Fagul-mcp)](https://www.npmjs.com/package/@aikitstudio/agul-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Architecture report: arcade-agent](https://img.shields.io/badge/architecture%20report-arcade--agent-4c6ef5)](https://github.com/tuannx/arcade-agent-action)

```bash
npm install @aikitstudio/agul-react
```

```tsx
import { AGULRenderer } from '@aikitstudio/agul-react';

<AGULRenderer specUrl="/openapi.json" baseUrl="https://api.example.com" />
```

![A full CRUD admin generated from the Swagger Petstore spec — menu, searchable list, view/edit/delete](site/assets/crud-list.webp)

## Why AGUL

- **No generated code.** Codegen admin scaffolds rot the moment the API changes. AGUL reads the spec at runtime, so the admin your team uses is always the API you actually ship.
- **Measured on real APIs, not toy specs.** 19 public specs — Stripe, GitHub, Twilio, Kubernetes, NetBox, Jira, Keycloak, … — **9,500 endpoints**: 19/19 parse, **519 resources with full CRUD**, 2,020 list pages, 1,027 create forms, 3,168 action pages, every non-hidden operation reachable. Slowest spec (GitHub, 1,242 endpoints) builds in 246 ms. Full methodology: [docs/real-world-coverage.md](./docs/real-world-coverage.md).
- **More than CRUD.** Non-CRUD operations become action forms (table / record / text / live-stream results) or full chat UIs with SSE/NDJSON streaming. Layout is decided in three layers: `x-agul-view` in your spec → an optional decision provider (an LLM or your own API) → built-in rules.
- **Auth is in the spec, so auth is in the UI.** API key, Basic, Bearer, OAuth 2 (authorization code + PKCE, password, client credentials) and OpenID Connect — with token refresh and 401 re-login. Operations the user's scopes or `x-agul-roles` don't cover disappear from menus, pages and buttons.
- **Built for agents.** The same spec also becomes MCP tools (below), and an agent can answer a user with one editable AGUL view inside a chat thread instead of a wall of text.
- **Dogfooded in production.** `@aikitstudio/agul-core` is vendored into the AI Kit Studio frontend (`lumilink-fe/src/vendor/agul-core`), where it powers Studio's dynamic-apps feature — AGUL renders real product UI, not just demos.

## 10M-Token Stress Benchmarks & Multi-Framework Race

**[▶ Try the Live Bouncing-Ball LAPS Race & 10M-Token Playground](https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/)** — runs `$0` seeded synthetic streams directly in your browser using real AGUL packages (including a **"Race LIVE in this browser"** mode on your own CPU).

Full tables, methodology & raw JSON: **[docs/benchmarks.md](./docs/benchmarks.md)** · Parser decision: **[ADR 0001](./docs/adr/0001-incremental-markdown-parser.md)** · Developer press kit: **[docs/press-kit-10m-benchmarks.md](./docs/press-kit-10m-benchmarks.md)** · AI index: **[llms.txt](https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/llms.txt)**.

| Scenario (Node `v26.15.1`, Apple M5 Pro) | **AGUL Alien WASM** | AGUL Hermes JS | `deltadown@1.1.0` | `markdown-it@15.3` | `marked@18.4` | `streamdown@2.8` / `react-markdown@10.1` |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| **S1a (100K tok, 64-tok frames)** | **3.04 ms** | 3.11 ms | 38.33 ms (`12.6×`) | 9,780 ms (`3,217×`) | 10,825.5 ms (`3,561×`) | `TIMEOUT > 12s` |
| **S1 (1M tok)** | **18.04 ms** (`84 MB`) | 20.12 ms | 255.87 ms (`14.2×`, `163 MB`) | `TIMEOUT > 15s` | `TIMEOUT > 15s` | `TIMEOUT > 15s` |
| **S6 (10M Marathon, 40 MB)** | **133.51 ms** (`364 MB`, `192 KiB` WASM) | 136.73 ms | 2,423.75 ms (`18.2×`, `1,408 MB`) | `TIMEOUT > 18s` | `TIMEOUT > 18s` | `TIMEOUT > 18s` |
| **S5 (Hostile: 10k nesting + 5 MB line)** | **4.53 ms · OK** | 12.70 ms · OK | **CRASH** *(stack)* | 12.68 ms · OK | **CRASH** *(stack)* | **CRASH** *(stack)* |

- **S3 (10,000-Tool Storm):** AGUL AI SDK batch **11.37 ms** · AGUL AG-UI batch **15.07 ms** vs `assistant-stream` `59.96 ms` (`5.27×`), `@ag-ui/client` `40,596 ms` (`3,570×`), `ai` `readUIMessageStream` `TIMEOUT > 12s`.
- **3-View Brutal Red-Team 10-Competitor × 30-Axis Benchmark (`main@1ac42bd`, `30/30` competitor best strengths SHIPPED):**
  - **View 1 (Red-Team 30):** **#1/11 AGUL `81.70 / 100` (`A-`)** · **View 2 (Strictly Neutral 30):** **#2/11 AGUL `76.91 / 100` (`B+`, Home-Field Bias Delta `+4.79 pts`)** · **View 3 (Hostile Production-Buyer Stress):** **#4/11 AGUL `70.48 / 100` (`B`, gap `+11.22 pts`)** — keeping `0` stars, `216/wk` npm downloads, `4/14` npm published (Owner-only), and `521.33 KB gz` `AGULRenderer+antd` uninflated — [full 3-view breakdown](./docs/benchmarks.md#2-3-view-brutal-red-team-10-competitor--30-axis-benchmark-head-1ac42bd).
- **WASM, Security & Compression Vitals:** `6,641 B` raw / `2,952 B` gz zero-import SHA-256-pinned Alien SWAR WASM (`192 KiB` cap) · **`alien-pit` v2.0.0 (`--kinds standard`, `0` unviable)**: `undo` **`41/41` (`100%`, `0` sup)**, `access` **`50/50` (`100%`, `0` sup)**, `desktop` 7-mod **`476/476` (`100%`, `17` sup → `96.55%` eff)**, `markdown` **`277/278` (`99.64%`, `56` sup → `82.93%` eff)** · Lean 4 (`0 sorry`) · **`210/210`** Rust `rulite-columns 0.6.0` interop (**`94.63×`** 5 MiB `localStorage`) · `14/14` live Chrome CDP scenarios locked **`16.7–16.8 ms` p99** (`0` dropped 60 Hz frames, `0` Long Tasks >50 ms, `0` XSS).

## Screenshots

| | |
|---|---|
| ![CRUD list generated from Swagger Petstore](site/assets/crud-list.webp) **CRUD, generated** — the Swagger Petstore spec becomes a menu, a searchable/filterable list and view/edit/delete actions. Nothing was written by hand. | ![Create/edit form generated from the request schema](site/assets/form.webp) **Forms from schemas** — nested objects, arrays of objects, enums, `multipart` and `x-www-form-urlencoded` bodies are sent exactly as the spec declares. |
| ![A non-CRUD operation rendered as an action page](site/assets/action.webp) **Actions, not dead ends** — operations outside CRUD get their own page; results render as a table, a record, text, or a live stream. | ![A streaming chat UI generated from a chat-style endpoint](site/assets/chat.webp) **Streaming chat** — chat-style endpoints (Box `/ai/ask`, OpenAI `/chat/completions`, …) become chat UIs with history, SSE/NDJSON streaming and session ids. |
| ![Sign-in driven by the spec's securitySchemes](site/assets/signin.webp) **Sign-in from the spec** — AGUL signs users in with whatever your `securitySchemes` declare: API key, Basic, Bearer, OAuth 2 or OIDC. | ![Menus and buttons filtered by the user's roles and scopes](site/assets/roles.webp) **Roles gate the UI** — operations outside the user's OAuth scopes or `x-agul-roles` vanish from menus, pages and buttons. |
| ![The Kubernetes API rendered as an admin, searchable menu](site/assets/k8s.webp) **APIs at Kubernetes scale** — 19 real-world specs measured, 9,500 endpoints; the slowest (GitHub, 1,242 endpoints) builds in 246 ms. | ![The generated admin on a phone-sized screen](site/assets/mobile.webp) **Responsive by default** — the generated admin works on a phone, not just a desktop. |

### An agent that answers with a screen

One request, answered as text **and** as one AGUL view the user can edit and confirm — inside a multi-thread chat, the confirmed result returns as the next message in the same thread. (Demo content is mocked.)

![Sick day: six app actions in one view](docs/media/genui-sick-day.png)
![Dinner: free times, tables and rides as choice cards](docs/media/genui-dinner.png)
![Several threads; a long form opens at the question that asked for it](docs/media/genui-chat-threads.png)
![Once confirmed, the form folds to one line and the result is the next message](docs/media/genui-chat-form-done.png)

## Works with your API

| Your API | What AGUL does with it |
|---|---|
| OpenAPI 3.0 / 3.1, JSON or YAML | Full pipeline: resources, routes, menu, forms |
| Swagger 2.0 (incl. `formData`) | Converted and rendered the same way |
| CRUD REST (`GET/POST/PUT/PATCH/DELETE` on collections) | List, detail, create, edit, delete — wired automatically, including lists nested under path params (`/orgs/{org}/members`) |
| Action / RPC-style endpoints | Action pages with typed result rendering (table, record, text, stream) |
| Chat / LLM endpoints (SSE, NDJSON) | Chat UI with history, streaming and session handling |
| Secured APIs (API key, Basic, Bearer, OAuth 2, OIDC) | Sign-in flows, token refresh, scope/role-gated menus and buttons |
| Giant APIs (1,000+ endpoints) | Measured: GitHub's 1,242-endpoint spec builds in 246 ms; Stripe's dense `$ref` graph no longer blows up memory |
| JSON Schema only (no spec at all) | `generate_ui_from_json_schema` (MCP) / core APIs derive routes, menu and an embed snippet from a bare schema |
| APIs without CORS | Point `baseUrl` / `proxyUrl` at a same-origin proxy — the demo ships a Cloudflare Worker proxy with a host allowlist |

Real-world quirks already handled: trailing-slash paths (Django REST), format suffixes (`/Calls.json`, Twilio), non-standard list envelopes, update-via-POST (Stripe, OpenAI), `oneOf` bulk-create bodies, and `$ref`s into `components/responses` / `parameters` / `requestBodies`. Details and known gaps: [docs/real-world-coverage.md](./docs/real-world-coverage.md).

## MCP: your agent generates the UI

`@aikitstudio/agul-mcp` exposes AGUL to any MCP client — no manual wiring, the server generates routes, menu, pages and a ready-to-paste React embed snippet from a spec or a bare JSON Schema.

```jsonc
// Claude Code / Cursor / VS Code / Windsurf — one block, works everywhere MCP does (pinned @0.2.0)
{ "mcpServers": { "agul": { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp@0.2.0"] } } }
```

| Tool | Input | Output |
|---|---|---|
| `generate_ui_from_openapi` | OpenAPI 3.0 / Swagger 2.0 JSON (+ optional layout `decisions`) | routes, menu, pages (CRUD / action / chat), React embed snippet, optional preview URL |
| `generate_ui_from_json_schema` | a JSON Schema object + `baseUrl` | the same generated routes, menu and embed snippet |

Also available as a remote server over **Streamable HTTP**. Full client-by-client setup: [docs/integrations.md](./docs/integrations.md).

## Packages (14 Publishable — 12 Zero-External-Dep Leaves)

| Package | What it is | Runtime Deps |
|---|---|---:|
| [`@aikitstudio/agul-core`](https://www.npmjs.com/package/@aikitstudio/agul-core) | Spec → resources/routes planner, widget readers & `./live-query` URL codec + pub/sub (`19.35 KB gz`; `./live-query` `2.16 KB gz`). Pure TS, zero React. | `0` |
| [`@aikitstudio/agul-chat`](https://www.npmjs.com/package/@aikitstudio/agul-chat) | O(1) normalized chat state, AG-UI RFC 6902 & AI SDK adapters, `./tree`, `./object` (`DeepPartial<T>`), opt-in `./compress` (`16.93 KB gz`). | `0` |
| `@aikitstudio/agul-markdown` | Incremental `O(delta)` streaming markdown parser (`6,641 B` Alien SWAR zero-import WASM + Hermes JS + Lean 4 proof, `15.15 KB gz`). | `0` |
| `@aikitstudio/agul-codec` | `rul-sqlite` wire-compatible `CRC32C`, `LZ4`, `RULZ` Zstd, F1 columnar tiles & `RULB1` snapshots (`11.70 KB gz`). | `0` |
| `@aikitstudio/agul-desktop` | Pure-Alien desktop Surface IR, Component Node IR, 256-LUT WCAG 2.2 tokens, AlienTouch & SwiftUI 6 emitters (`9.90 KB gz` root; `./dynamic-renderer` `10.17 KB gz`). | `0` |
| `@aikitstudio/agul-production` | Framework-free widgets for long/paid jobs: task list, quote review, forms, voice cast (`7.15 KB gz`). | `0` |
| `@aikitstudio/agul-canvas` | Framework-free interactive card board (`createBoard`: drag, connect, group, zoom, keyboard, `6.24 KB gz`). | `0` |
| `@aikitstudio/agul-patch` | RFC 6902/6901 JSON Patch with CoW structural sharing, atomic rollback & proto/DoS guards (`2.95 KB gz`). | `0` |
| `@aikitstudio/agul-highlight` | Single-pass O(N) zero-ReDoS 10+ language syntax tokenizer (`0` raw HTML, `2.60 KB gz`). | `0` |
| `@aikitstudio/agul-access` | Pure-Alien verified default-deny RBAC/ABAC `can()` + secret-redacting ring-buffer audit log (`1.95 KB gz`, `100%` `alien-pit`, `0` `pit:ignore`). | `0` |
| `@aikitstudio/agul-undo` | Pure-Alien verified bounded undoable/optimistic mutation queue with logical clock & atomic batch rollback (`1.77 KB gz`, `100%` `alien-pit`, `0` `pit:ignore`). | `0` |
| `@aikitstudio/agul-frame-loop` | Re-entrant shared `requestAnimationFrame` scheduler (`0.67 KB gz`). | `0` |
| [`@aikitstudio/agul-react`](https://www.npmjs.com/package/@aikitstudio/agul-react) | `AGULRenderer` (`521.33 KB gz` w/ `antd`), `ChatView` (`47.93 KB` antd ext / `238.12 KB` `+antd`), zero-`antd` `./primitives` (`26.04 KB` full / `16.86 KB` MD / `2.98 KB` `ComposerAttachments` / `2.53 KB` `SlashCommandMenu`), `./headless`, `./analytics`. | workspace leaves |
| [`@aikitstudio/agul-mcp`](https://www.npmjs.com/package/@aikitstudio/agul-mcp) | MCP server (stdio + Streamable HTTP, bundled `dist/ssot/` resources, `4 MiB` spec cap, 6 default tools, 6 resources, 3 prompts). | MCP SDK |

## See it before you install

Turn an OpenAPI operation into a React form an agent can show and a user can confirm.

- [See the mocked agent workflow](apps/demo/src/genui/README.md).
- [See the same interaction in a multi-thread chat](apps/demo/src/genui-chat/README.md).

The walkthrough uses mock actions. No LLM or external app is called in the demo.

## Install

```bash
npm install @aikitstudio/agul-react
```

`@aikitstudio/agul-react` includes `@aikitstudio/agul-core` as a dependency. Peer dependencies (install in your app):

```bash
npm install react react-dom antd @ant-design/icons axios dayjs swr react-router-dom
```

## Quick Start

```bash
npm install
npm run dev          # turbo: watch all packages + demo at :5173
npm run build        # build core → react → demo
npm run test         # vp test (Vite+ / Vitest 5)
npm run test:e2e     # Playwright demo + MCP validation
npm run verify-pack  # npm pack + validate-consumer build
npm run swarm:next   # pick next GitHub swarm task
```

## Demo: an agent that answers with a screen

One request, answered as text and as one AGUL view the user can edit and confirm. Everything is mocked.

![Sick day: six app actions in one view](docs/media/genui-sick-day.png)

![Dinner: free times, tables and rides as choice cards](docs/media/genui-dinner.png)

Code and details: [`apps/demo/src/genui`](apps/demo/src/genui/README.md).

### The same forms inside a chat with several threads

Why: agent apps are chats with many conversations at once. The form sits inside the agent's message, and the
confirmed result comes back as the next message in the same thread.

![Several threads; a long form opens at the question that asked for it](docs/media/genui-chat-threads.png)

![Once confirmed, the form folds to one line and the result is the next message](docs/media/genui-chat-form-done.png)

![A reply that lands in another thread shows an unread badge](docs/media/genui-chat-unread.png)

Code and details: [`apps/demo/src/genui-chat`](apps/demo/src/genui-chat/README.md). Refresh the sick day and
dinner pictures with `npm run media:genui` (needs a Playwright Chromium and ffmpeg). The chat pictures were taken
by hand from `node scripts/build-genui-preview.mjs '' chat` in a 1280 x 900 window.

New to AGUL? [Build your first admin app in a few minutes](./docs/tutorial-first-app.md).

## Library Usage (Agent-friendly)

```tsx
import { AGULRenderer } from '@aikitstudio/agul-react';

<AGULRenderer specUrl="/openapi.json" baseUrl="https://api.example.com" />
```

Inside an existing router, mount it under a splat route — AGUL detects the host router and links stay under `/admin`:

```tsx
<Route path="/admin/*" element={<AGULRenderer spec={openApiJson} token={jwt} />} />
```

Or programmatic:

```ts
import { createAGULFromSpec } from '@aikitstudio/agul-react';

const { api, resources, routes, menu } = await createAGULFromSpec(openApiJson);
```

## How It Works

`@aikitstudio/agul-core` turns the spec into **resources** (`buildResources`): endpoints are grouped by collection path, and each
resource carries its `list` / `detail` / `create` / `update` / `remove` operations plus a fully dereferenced record schema.

| Spec | Generated page |
|------|----------------|
| `GET /pets` (array response) | list at `/pets` |
| `GET /pets/{id}` | detail at `/pets/:id`, edit form prefilled from it at `/pets/:id/edit` |
| `POST /pets` | create form at `/pets/new` |
| `PUT\|PATCH /pets/{id}` (or body-only `PUT /pets`) | submit target of the edit form |
| `DELETE /pets/{id}` | delete actions in list and detail |
| `GET /store/inventory` (object response) | key/value singleton page |

A list like `GET /pet/findByStatus` with no item endpoints of its own borrows them from its parent (`/pet/{petId}`)
when both return the same schema, which is how Swagger Petstore gets full CRUD.

Specs can be JSON or YAML. Lists nested under a path param (`/orgs/{org}/members`) appear in the menu and
ask for the param. Request bodies are sent as JSON, `x-www-form-urlencoded` or `multipart` per the spec.
See [docs/real-world-coverage.md](./docs/real-world-coverage.md) for results on 19 public APIs
(Stripe, GitHub, Twilio, Kubernetes, …) and known gaps — notably **CORS**: for APIs that can't be called
from a browser, set `baseUrl` to a same-origin proxy.

The demo accepts `?spec=<url>` (or paste a URL in the toolbar) to try any spec.

### Beyond CRUD: actions, chat, and LLM-decided layout

Every operation gets a page. Operations outside CRUD become **action** forms (result shown as a table,
record, text or live stream) or a **chat** UI (history, SSE/NDJSON streaming, session id, and for AG-UI or AI SDK
agents tool calls with approvals). How each operation
is shown is decided in three layers — `x-agul-view` in the spec, then an optional decision provider
(an LLM or your own decision API), then built-in rules:

```tsx
<AGULRenderer specUrl="/openapi.json" decisionProvider={createHttpDecisionProvider({ url: '/decide' })} />
```

The Cloudflare Worker includes a `/decide` route backed by Claude (`wrangler secret put ANTHROPIC_API_KEY`).
Details, provider API and limits: [docs/ui-decisions.md](./docs/ui-decisions.md). The chat layer on its own (no
UI, for any React or plain JS app): [docs/chat-sdk.md](./docs/chat-sdk.md). Click **Tarot Chat** in the
demo for a worked example (CRUD + actions + streaming chat), and **Agent Chat** for tool calls and approvals.

### Presenting data

Read-only values are formatted from the schema: money, percent, numbers, dates, emails, links, images, and
status values as coloured tags (`format`, then the field name, then the value). Pin a field with
`x-agul-display: currency | percent | number | date | datetime | status | email | url | image | tags | text`
(or `{ kind: currency, currency: EUR }`).

Names only suggest money (`price`, `amount`, `cost`, `fee`, …) and percent (`percent`, `pct`). Without a
currency code, money shows as a plain number with 2 decimals, not as USD. A percent value of 42 means 42%; set
`maximum: 1` or `{ kind: percent, scale: fraction }` when 0.42 means 42%. `total`, `balance`, `rate` and `ratio`
stay plain numbers unless `format` or `x-agul-display` says otherwise.

Data also gets a presentation, not only a table: a record with several numbers shows KPI cards on top, rows
with a title and an image can switch to a card grid, dated rows to a timeline. Lists keep the table by default
and offer the other view; set `x-agul-present: cards | timeline | table` on the item schema (or `stats | record`
on a record schema) to pick it. The planner is pure (`planPresentation` in `@aikitstudio/agul-core`), so headless hosts
draw the same thing. Every extension AGUL reads is listed in [docs/extensions.md](./docs/extensions.md).

### Sign-in and permissions

AGUL signs users in with whatever the spec's `securitySchemes` declare — API key, Basic, Bearer, OAuth 2
(authorization code + PKCE, password, client credentials) or OpenID Connect — refreshes tokens, and asks again on a 401.
Operations whose OAuth scopes or `x-agul-roles` the user lacks disappear from menus, pages and buttons:

```tsx
<AGULRenderer specUrl="/openapi.json" auth={{ oauth: { clientId: 'admin-ui' } }} />
// or tell AGUL what the user may do:
<AGULRenderer specUrl="/openapi.json" token={jwt} authorities={['admin']} />
```

Details: [docs/auth.md](./docs/auth.md). Click **Helpdesk (secured)** in the demo to sign in as an admin, agent or viewer.

## Deploy the demo to Cloudflare

`apps/demo` ships as a Cloudflare Worker: static SPA assets plus a same-origin CORS proxy at
`/proxy/<absolute-url>` (`apps/demo/worker/`). In that build the demo routes API calls through the
proxy (toggle "Proxy / Direct" in the toolbar); the library equivalent is `<AGULRenderer proxyUrl="/proxy/" />`.

```bash
# From your machine (opens a browser to log in once):
npx wrangler login
npm run build && npm run deploy --workspace=@aikitstudio/agul-demo
# → https://agul-demo.<your-subdomain>.workers.dev

# Local check with the real Workers runtime:
npm run build && npm run cf:dev --workspace=@aikitstudio/agul-demo   # http://localhost:8787
```

Or from GitHub: copy `docs/github-workflows/deploy-demo.yml` to `.github/workflows/`, add repository
secrets `CLOUDFLARE_API_TOKEN` (template "Edit Cloudflare Workers") and `CLOUDFLARE_ACCOUNT_ID`, then run
**Actions → Deploy demo (Cloudflare) → Run workflow** (it also runs on every push to `main`).

The proxy forwards only to hosts in `PROXY_ALLOWED_HOSTS` (`apps/demo/wrangler.jsonc`, or Settings →
Variables in the Cloudflare dashboard). Add your own API's host there; never set it to `*` on a public URL.

## MCP Server (Agents)

```bash
npm install @aikitstudio/agul-mcp@0.2.0
# Cursor MCP config: { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp@0.2.0"] }
```

Tool `generate_ui_from_openapi` — pass OpenAPI JSON, get routes, menu, React embed snippet.

Tool `generate_ui_from_json_schema` — pass a JSON Schema object and `baseUrl`, get the same generated routes, menu, and React embed snippet.

## Publishing

Packages `@aikitstudio/agul-core`, `@aikitstudio/agul-chat`, `@aikitstudio/agul-react`, and `@aikitstudio/agul-mcp` are versioned with [Changesets](https://github.com/changesets/changesets) and published by the `Publish` workflow with npm trusted publishing (no `NPM_TOKEN`). It runs only on a `v*` tag or a manual run. Steps, including the one-time setup, are in [docs/releasing.md](docs/releasing.md).

```bash
npm run changeset          # describe your change
npm run version-packages   # bump versions and changelogs, then commit
npm run verify-pack        # verify tarballs before publish
```

## Monorepo Structure

```
packages/core/       @aikitstudio/agul-core       — parser, generator, widget readers, ./live-query (0 deps)
packages/chat/       @aikitstudio/agul-chat       — chat state/client, AG-UI & AI SDK, ./tree, ./object, ./compress (0 deps)
packages/markdown/   @aikitstudio/agul-markdown   — Alien SWAR WASM (6,641 B) + Hermes JS markdown (0 deps)
packages/codec/      @aikitstudio/agul-codec      — CRC32C, LZ4, RULZ Zstd, F1 tiles, RULB1 (0 deps)
packages/desktop/    @aikitstudio/agul-desktop    — Pure-Alien Surface IR, Component IR, 256-LUT WCAG 2.2 tokens, AlienTouch/SwiftUI 6 (0 deps)
packages/patch/      @aikitstudio/agul-patch      — RFC 6902/6901 JSON Patch with CoW structural sharing (0 deps)
packages/highlight/  @aikitstudio/agul-highlight  — single-pass O(N) 10+ lang syntax tokenizer (0 deps)
packages/access/     @aikitstudio/agul-access     — Pure-Alien verified default-deny RBAC/ABAC & redacting audit log (0 deps)
packages/undo/       @aikitstudio/agul-undo       — Pure-Alien verified bounded undoable/optimistic mutation queue (0 deps)
packages/frame-loop/ @aikitstudio/agul-frame-loop — re-entrant shared rAF scheduler (0 deps)
packages/production/ @aikitstudio/agul-production — task list, check before a run, small forms, voice cast table (0 deps)
packages/canvas/     @aikitstudio/agul-canvas     — card board: drag, connect, group, zoom, keyboard, list on phones (0 deps)
packages/react/      @aikitstudio/agul-react      — AGULRenderer, ChatView, zero-antd ./primitives, ./headless, ./analytics
packages/mcp/        @aikitstudio/agul-mcp        — MCP server for agents (bundled dist/ssot/ + 4 MiB spec cap)
apps/demo/           @aikitstudio/agul-demo       — Vite demo app + live /stress-10m/ playground
apps/validate-consumer/                           — ship-validate: workspace import smoke test
```

## Swarm Development

Work is tracked via GitHub Issues (`swarm` label). See [AGENTS.md](./AGENTS.md).

```bash
node scripts/swarm-bootstrap.mjs   # create roadmap issues (once)
npm run swarm:status               # view open tasks by phase
npm run swarm:next                 # next unassigned task for agents
```

Phases: `phase:0-infra` → `phase:1-library` → `phase:2-agent-api` → `phase:3-features` → `phase:4-production`

## Tech Stack

- TypeScript 7, Turbo, Vite+ (Vite 8, Vitest 5, Oxlint), Playwright
- React 19, Ant Design 6
- OpenAPI 3.0 / Swagger 2.0

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, everyday commands, and what a pull request needs.

## Related

- [Game & Product Design Skills — AI Kit Edition](https://github.com/AIKitLLC/game-product-design-skills) — A skill for AI coding agents covering game and product design: engagement tactics, user psychology, game economies, polish, system maps, and 3D scene prompting. Install with `npx skills add AIKitLLC/game-product-design-skills`.

## License

[MIT](./LICENSE) © 2026 AI Kit LLC
