# @aikitstudio/agul-mcp

Agentic DX v2 MCP server for [AGUL](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL) — works out of the box with Claude Code, Cursor, VS Code, Windsurf, Codex, and Gemini CLI (see [`docs/mcp-configs.json`](../../docs/mcp-configs.json)).

## Quick Start (1 Command)

```json
{ "mcpServers": { "agul": { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp"] } } }
```

Streamable HTTP (loopback-only with strict `Host` validation):

```bash
npx -y @aikitstudio/agul-mcp --http            # http://127.0.0.1:3333/mcp
npx -y @aikitstudio/agul-mcp --http --port 8080 --allowed-host my-tunnel.example.com
```

## Tools (6 Default + 1 Opt-In)
- **`agul_get_started`** — single-call agent onboarding (`topic`: `overview | principles | packages | install | benchmarks | security`), returning SSOT `#8033` Core Principles (`version` + SHA-256 `hash`), install commands, and verified metrics.
- **`agul_list_packages`** — machine-readable catalog of all 10 publishable AGUL packages (`filter`: `all | zero-dep | ui | mcp`, plus `fields`/`limit` projection).
- **`agul_validate_spec`** — fast dry-run OpenAPI 3 / Swagger 2 validator & resource/page summary with instructive errors (`errorCode`, `why`, `remediation`, `example`).
- **`generate_ui_from_openapi`** — generates routes, menu, resources, action/chat pages, layout decisions, and React embed code from OpenAPI 3 / Swagger 2 (`fields`/`limit` projection + MCP Apps `ui://agul/view.html`).
- **`generate_ui_from_json_schema`** — generates the same `GeneratedUIConfig` directly from a plain JSON Schema (`fields`/`limit` projection + MCP Apps view).
- **`agul_plan_info_card`** — validates and normalizes static non-interactive `InfoCard` payloads via `@aikitstudio/agul-core` `readInfoCard`, emitting zero-`antd` `@aikitstudio/agul-react/primitives` embed code.
- **`agul_aggregate`** *(opt-in via `AGUL_ENABLE_ANALYTICS=1`)* — columnar frame aggregation.

## Read-Only Resources (6)
- `agul://principles/core` — SSOT Core Principles (`version` + SHA-256 hash, identical to server `instructions` and `agul_get_started`).
- `agul://llms.txt` — concise machine-readable AGUL overview.
- `agul://llms-full.txt` — full machine reference (all 10 packages, recipes, MCP API, benchmarks).
- `agul://benchmarks/30-axis` — verified 11-library × 30-axis benchmark JSON.
- `agul://docs/quickstart` — copy-paste quickstart snippets.
- `ui://agul/view.html` — self-contained MCP Apps preview view.

## Workflow Prompts (3)
- `generate-admin-from-openapi`
- `audit-ui-a11y-sec`
- `benchmark-10m-stream`

## Programmatic Usage

```ts
import { createAGULMcpServer, generateUIFromOpenAPI, AGUL_PRINCIPLES_HASH } from '@aikitstudio/agul-mcp';
const ui = await generateUIFromOpenAPI(spec);
```

[MIT](../../LICENSE) © 2026 AI Kit LLC
