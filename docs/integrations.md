# Integrations

AGUL meets your stack in three places: **your API** (any OpenAPI/Swagger spec), **your React app**
(one component), and **your AI agent** (one MCP server). This page is the map.

## 1. API types

AGUL derives the whole admin from the spec at runtime — no code generation step, nothing to
regenerate when the API changes.

| API style | Support | Notes |
|---|---|---|
| OpenAPI 3.0 / 3.1 — JSON | ✅ Full | Resources, routes, menu, forms, actions, chat |
| OpenAPI 3.0 / 3.1 — YAML | ✅ Full | Same pipeline as JSON |
| Swagger 2.0 | ✅ Full | Including `formData` bodies |
| CRUD collections | ✅ Automatic | `GET` collection → list, `GET /{id}` → detail, `POST` → create form, `PUT`/`PATCH` → edit form, `DELETE` → actions in list + detail. A filtered list with no item endpoints of its own (e.g. Petstore `GET /pet/findByStatus`) borrows them from its parent resource when both return the same schema |
| Nested collections | ✅ Automatic | `/orgs/{org}/members` appears in the menu and asks for the path params |
| Singleton objects | ✅ Automatic | A `GET` returning an object (e.g. `/store/inventory`) renders as a key/value page |
| Action / RPC endpoints | ✅ Action pages | Result rendered as table, record, text or live stream |
| Chat / LLM endpoints | ✅ Chat UI | History, SSE/NDJSON streaming, session id (e.g. Box `/ai/ask`, OpenAI `/chat/completions`) |
| JSON Schema (no spec) | ✅ Via MCP / core | `generate_ui_from_json_schema` derives routes, menu and an embed snippet from a bare schema + `baseUrl` |
| File uploads / form bodies | ✅ Per spec | Request bodies are sent as JSON, `application/x-www-form-urlencoded` or `multipart` exactly as declared |

### Auth, per the spec's `securitySchemes`

| Scheme | Support |
|---|---|
| API key | ✅ |
| HTTP Basic | ✅ |
| HTTP Bearer | ✅ |
| OAuth 2 — authorization code + PKCE | ✅ |
| OAuth 2 — password / client credentials | ✅ |
| OpenID Connect | ✅ |

Tokens refresh automatically and a 401 asks the user to sign in again. Operations whose OAuth
scopes or `x-agul-roles` the signed-in user lacks are removed from menus, pages and buttons —
pass `authorities={[...]}` (or a JWT via `token`) to tell AGUL what the user may do.
See [auth.md](./auth.md).

### Real-world shapes already handled

Measured on 19 public specs (Stripe, GitHub, Twilio, Kubernetes, NetBox, Jira, Keycloak, …;
9,500 endpoints) — see [real-world-coverage.md](./real-world-coverage.md):

- Trailing-slash paths (Django REST: Authentik, NetBox) and format suffixes (`/Calls.json`: Twilio, Discourse) pair list ↔ item endpoints correctly
- Non-standard list envelopes (`calls`, `entries`, `articles`, `topic_list.topics`) still render as lists
- Update-via-`POST /items/{id}` (Stripe, OpenAI, Twilio) still gets an edit form
- `oneOf: [Object, Object[]]` bulk-create bodies (NetBox) still get a create form
- `$ref` into `components/responses`, `parameters`, `requestBodies` resolves (Spotify, GitHub, Asana, …)
- Dense `$ref` graphs (Stripe) are inlined within a budget instead of running out of memory

**CORS:** AGUL calls the API from the browser. For APIs that don't allow browser calls, set
`proxyUrl` to a same-origin proxy — the demo ships a Cloudflare Worker proxy with a host
allowlist (`apps/demo/worker`). Self-hosted backends that serve their own spec (Authentik,
NetBox, Immich, Keycloak) work as-is.

## 2. React app

```bash
npm install @aikitstudio/agul-react
npm install react react-dom antd @ant-design/icons axios dayjs swr react-router-dom  # peers
```

```tsx
import { AGULRenderer } from '@aikitstudio/agul-react';

// Standalone — AGUL brings its own routing:
<AGULRenderer specUrl="/openapi.json" baseUrl="https://api.example.com" />

// Inside an existing router — mount under a splat route, links stay under /admin:
<Route path="/admin/*" element={<AGULRenderer spec={openApiJson} token={jwt} />} />

// With sign-in from the spec's securitySchemes:
<AGULRenderer specUrl="/openapi.json" auth={{ oauth: { clientId: 'admin-ui' } }} />

// With an LLM (or your own API) deciding how each operation is presented:
<AGULRenderer specUrl="/openapi.json"
  decisionProvider={createHttpDecisionProvider({ url: '/decide' })} />
```

Headless / programmatic use:

```ts
import { createAGULFromSpec } from '@aikitstudio/agul-react';
const { api, resources, routes, menu } = await createAGULFromSpec(openApiJson);
```

Presentation is steerable from the spec itself: `x-agul-view` (crud / action / chat / hidden),
`x-agul-present` (cards / timeline / table / stats / record) and `x-agul-display`
(currency / percent / date / status / tags / …). Every extension is listed in
[extensions.md](./extensions.md); the decision layers are documented in
[ui-decisions.md](./ui-decisions.md).

## 3. MCP — automatic for agents

One server, every client. `@aikitstudio/agul-mcp` turns a spec (or a bare JSON Schema) into
routes, a menu, pages and a ready-to-paste React embed snippet, so an agent can stand up an
admin UI for an API it just met.

**Tools**

| Tool | Input | Output |
|---|---|---|
| `generate_ui_from_openapi` | OpenAPI 3.0 / Swagger 2.0 JSON; optional `baseUrl`, `previewBaseUrl`, `includeOperationSummaries`, `decisions[]` (`{ operationId, kind: crud\|action\|chat\|hidden, label?, group?, chat? }`) | routes, menu, pages, decisions, React embed snippet, optional preview URL |
| `generate_ui_from_json_schema` | JSON Schema object + `baseUrl` | routes, menu, React embed snippet |

Programmatic use (e.g. in tests):

```ts
import { generateUIFromOpenAPI } from '@aikitstudio/agul-mcp';
const config = await generateUIFromOpenAPI(spec);
```

**Client setup** — the same stdio block works in every client:

```json
{ "mcpServers": { "agul": { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp"] } } }
```

| Client | Where the block goes |
|---|---|
| Claude Code | `claude mcp add agul -- npx -y @aikitstudio/agul-mcp`, or `.mcp.json` in the project root |
| Claude Desktop | `claude_desktop_config.json` (Settings → Developer → Edit Config) |
| Cursor | `.cursor/mcp.json` in the project, or `~/.cursor/mcp.json` globally |
| VS Code (Copilot) | `.vscode/mcp.json` — same block under a top-level `"servers"` key |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |

**Remote:** the server also runs over **Streamable HTTP** for hosted setups.

## 4. Try it without installing anything

The demo accepts any spec: open it, paste a spec URL in the toolbar (or pass `?spec=<url>`),
and toggle **Proxy / Direct** when the API needs the CORS proxy. The demo itself deploys as a
Cloudflare Worker (static SPA + `/proxy/<absolute-url>`); from the repo:

```bash
npm run build && npm run deploy --workspace=@aikitstudio/agul-demo
# → https://agul-demo.<your-subdomain>.workers.dev
```

Bundled examples in `apps/demo/public/examples/`: `petstore.json` (classic CRUD),
`petstore-plugins.json`, `helpdesk-secured.json` (sign-in + roles), `tarot-chat.json`
(CRUD + actions + streaming chat), `jsonplaceholder.json`.
