# AGUL - Adaptive Generative UI Library

> **OpenAPI → React UI** for AI Agents. Monorepo with `@aikitstudio/agul-core`, `@aikitstudio/agul-react`, and demo app.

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
npm install @aikitstudio/agul-mcp
# Cursor MCP config: { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp"] }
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
packages/core/   @aikitstudio/agul-core   — parser, generator (no React)
packages/chat/   @aikitstudio/agul-chat   — chat state and client, AG-UI and AI SDK adapters, React hook (no UI)
packages/react/  @aikitstudio/agul-react  — AGULRenderer, CRUD views
packages/mcp/    @aikitstudio/agul-mcp    — MCP server for agents
apps/demo/       @aikitstudio/agul-demo   — Vite demo app
apps/validate-consumer/      — ship-validate: workspace import smoke test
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

## License

[MIT](./LICENSE) © 2026 AI Kit LLC
