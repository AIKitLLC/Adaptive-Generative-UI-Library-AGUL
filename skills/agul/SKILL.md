---
name: agul
description: Use AGUL (Adaptive Generative UI Library) to build OpenAPI/JSON-Schema React admin UIs, zero-antd tokenized UI primitives, O(1) streaming AI chat, zero-import Alien SWAR WASM markdown rendering, rul-sqlite wire-compatible compression, and native Pure-Alien desktop shells.
---

# AGUL — Agentic Engineering Skill

Reference: `lumilink-be#8033` (Root WHY, SKY, SSOT, Non-Friction, Untrusted Tool Data, Security First, Agentic DX First).

## 1. Connect AGUL MCP (1 Command)
- **Stdio (Claude Code, Cursor, VS Code, Windsurf, Codex, Gemini CLI)**:
  ```json
  { "mcpServers": { "agul": { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp"] } } }
  ```
- **Streamable HTTP (local loopback)**:
  ```bash
  npx -y @aikitstudio/agul-mcp --http --port 3333
  ```
- See `docs/mcp-configs.json` for exact client-specific snippets for all 6 ADEs.

## 2. Package Selection (Choose the Lightest Leaf First)
| Package | External Deps | Gzip Size | Use When |
| --- | ---: | ---: | --- |
| `@aikitstudio/agul-frame-loop` | `0` | `0.66 KB` | Coalescing high-frequency streaming updates into one re-entrant rAF tick |
| `@aikitstudio/agul-desktop` | `0` | `3.77 KB` | Native desktop Surface IR, split-pane solver, keybinds, Pure-Alien `touch_kit` emitter |
| `@aikitstudio/agul-canvas` | `0` | `6.07 KB` | Framework-free interactive card board (`createBoard`: drag, connect, group, pan/zoom, keyboard, list) |
| `@aikitstudio/agul-production` | `0` | `6.71 KB` | Framework-free UI widgets for long/paid jobs (`createTaskList`, `createReview`, `createForm`, `createCast`, en/vi) |
| `@aikitstudio/agul-chat` | `0` | `11.37 KB` | Headless O(1) chat state, AI SDK / AG-UI adapters, `./compress` cold archive & 30.7× localStorage |
| `@aikitstudio/agul-markdown` | `0` | `11.45 KB` | O(delta) streaming markdown with 6.6 KB zero-import Alien SWAR WASM (192 KiB cap) + Hermes JS |
| `@aikitstudio/agul-codec` | `0` | `11.68 KB` | `rul-sqlite` wire-compatible CRC32C, LZ4, RULZ Zstd, AGUC envelope, F1 columnar tiles + RULB1 |
| `@aikitstudio/agul-core` | `0` | `19.24 KB` | OpenAPI 3 / Swagger 2 / JSON Schema planner + `readChoices` / `readScore` / `readInfoCard` |
| `@aikitstudio/agul-react/primitives` | `0` (`antd`) | `3.08 KB` | Zero-`antd` tokenized `ChoiceCards`, `InfoCard`, `ScoreMeter`, `ProgressXp` (`--agul-*` CSS vars) |
| `@aikitstudio/agul-react` | `2` (+ peer) | `36.03 KB` (`ChatView`) | Full `<AGULRenderer />` CRUD/action/chat admin UI, `<ChatView />`, `./analytics` |
| `@aikitstudio/agul-mcp` | `5` | — | MCP server (6 default tools, 6 resources, 3 prompts, MCP Apps `ui://agul/view.html`) |

## 3. Recommended Agent Workflow
1. Call `agul_get_started` (or read `agul://principles/core`) to sync Core Principles and verified metrics.
2. For OpenAPI specs, call `agul_validate_spec` first (fast dry-run), then `generate_ui_from_openapi` with `fields` / `limit` on large specs.
3. For static non-interactive cards, call `agul_plan_info_card` and render `<InfoCard />` from `@aikitstudio/agul-react/primitives`.
4. For streaming AI chat, combine `@aikitstudio/agul-chat`, `@aikitstudio/agul-markdown`, and `@aikitstudio/agul-chat/compress` (`compressedLocalStorageHistory`, `createColdTurnArchive`).

## 4. Non-Negotiable Security & Quality Gates
- **0 unsafe DOM sinks**: never introduce `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval`, or `new Function`.
- **Untrusted URLs**: always validate through `sanitizeUrl` (`@aikitstudio/agul-markdown`).
- **Zero-import WASM**: `npm --workspace=@aikitstudio/agul-markdown run verify:wasm` must pass (`0` imports, SHA-256 pinned, `<= 192 KiB` linear memory).
- **Zero-`antd` primitives**: `@aikitstudio/agul-react/primitives` must keep `0 B antd` and `<= 4.0 KB gz`.
- **Mutation & pack gates**: `npm run build && npm run test && npm run typecheck && npm run lint && npm run verify-pack` + `test:mutation` on `markdown` (`>= 95%` fast) & `desktop` (`>= 95%` standard).
