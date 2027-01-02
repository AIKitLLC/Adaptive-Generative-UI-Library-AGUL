---
name: agul
description: Use AGUL (Adaptive Generative UI Library) to build OpenAPI/JSON-Schema React admin UIs, zero-antd tokenized UI primitives, O(1) streaming AI chat, zero-dep undo/access/live-query leaves, zero-import Alien SWAR WASM markdown rendering, rul-sqlite wire-compatible compression, and native Pure-Alien desktop shells.
---

# AGUL — Agentic Engineering Skill

AGUL canonical engineering principles (`AGUL_CORE_PRINCIPLES` v2.0.0 — Root WHY, SKY, SSOT, Non-Friction, Untrusted Tool Data, Security First, Agentic DX First; optional governance reference: `lumilink-be#8033`).

## 1. Connect AGUL MCP (1 Command, Pinned to `@0.2.0`)
- **Stdio (Claude Code, Cursor, VS Code, Windsurf, Codex, Gemini CLI)**:
  ```json
  { "mcpServers": { "agul": { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp@0.2.0"] } } }
  ```
- **Streamable HTTP (local loopback)**:
  ```bash
  npx -y @aikitstudio/agul-mcp@0.2.0 --http --port 3333
  ```
- See `docs/mcp-configs.json` for exact pinned client-specific snippets for all 6 ADEs.

## 2. Package Selection (Choose the Lightest Leaf First — 14 Publishable Packages, 12 Zero-Dep Leaves)
| Package | External Deps | Gzip-9 Size | Use When |
| --- | ---: | ---: | --- |
| `@aikitstudio/agul-frame-loop` | `0` | `0.67 KB` | Coalescing high-frequency streaming updates into one re-entrant rAF tick |
| `@aikitstudio/agul-undo` | `0` | `1.77 KB` | Bounded undoable/optimistic mutation queue (logical clock, atomic batch rollback, `100%` `alien-pit`, `0` `pit:ignore`) |
| `@aikitstudio/agul-access` | `0` | `1.95 KB` | Default-deny RBAC/ABAC `can()` + secret-redacting ring-buffer `createAuditLog` (`100%` `alien-pit`, `0` `pit:ignore`) |
| `@aikitstudio/agul-highlight` | `0` | `2.60 KB` | Single-pass O(N) zero-ReDoS syntax tokenizer for 10+ languages (0 raw HTML) |
| `@aikitstudio/agul-patch` | `0` | `2.95 KB` | RFC 6902 / RFC 6901 JSON Patch with CoW structural sharing, atomic rollback & proto/DoS guards |
| `@aikitstudio/agul-canvas` | `0` | `6.24 KB` | Framework-free interactive card board (`createBoard`: drag, connect, group, pan/zoom, keyboard, list) |
| `@aikitstudio/agul-production` | `0` | `7.15 KB` | Framework-free UI widgets for long/paid jobs (`createTaskList`, `createReview`, `createForm`, `createCast`, en/vi) |
| `@aikitstudio/agul-desktop` | `0` | `9.90 KB` (`./dynamic-renderer` `10.17 KB`) | Pure-Alien desktop Surface IR, Component Node IR, 256-LUT WCAG 2.2 tokens, AlienTouch & SwiftUI 6 emitters |
| `@aikitstudio/agul-codec` | `0` | `11.70 KB` | `rul-sqlite` wire-compatible CRC32C, LZ4, RULZ Zstd, AGUC envelope, F1 columnar tiles + RULB1 |
| `@aikitstudio/agul-markdown` | `0` | `15.15 KB` | O(delta) streaming markdown with `6,641 B` (`2,952 B` gz) zero-import Alien SWAR WASM (`192 KiB` cap) + Hermes JS |
| `@aikitstudio/agul-chat` | `0` | `16.93 KB` (`./tree` `0.98 KB`, `./object` `1.87 KB`, `./compress` `9.07 KB`) | Headless O(1) chat state, AI SDK / AG-UI RFC 6902 adapters, message tree, `DeepPartial<T>` object stream & `94.63×` localStorage |
| `@aikitstudio/agul-core` | `0` | `19.35 KB` (`./live-query` `2.16 KB`) | OpenAPI 3 / Swagger 2 / JSON Schema planner, widget readers, URL table query codec & live pub/sub channel |
| `@aikitstudio/agul-react/primitives` | `0` (`antd`) | `16.86 KB` (`MarkdownContent`) / `2.98 KB` (`ComposerAttachments`) / `2.53 KB` (`SlashCommandMenu`) / `26.04 KB` (full suite) | Zero-`antd` tokenized primitives (`ChoiceCards`, `InfoCard`, `ScoreMeter`, `ProgressXp`, `PromptChips`, `ThoughtChain`, `MessageActions`, `Callout`, `ComposerAttachments`, `SlashCommandMenu`, `MarkdownContent`, WCAG 2.2 Light/Dark/HC themes) |
| `@aikitstudio/agul-react` | `2` (+ peer) | `47.93 KB` (`ChatView`, antd ext) / `238.12 KB` (`+antd`) / `521.33 KB` (`AGULRenderer+antd`) | Full `<AGULRenderer />` CRUD/action/chat admin UI, `<ChatView />`, `./headless`, `./analytics` |
| `@aikitstudio/agul-mcp` | `5` | — | MCP server (6 default tools, 6 bundled `dist/ssot/` resources, 3 prompts, `4 MiB` spec cap, MCP Apps `ui://agul/view.html`) |

## 3. Recommended Agent Workflow
1. Call `agul_get_started` (or read `agul://principles/core`) to sync Core Principles and live verified metrics.
2. For OpenAPI specs, call `agul_validate_spec` first (fast dry-run, `4 MiB` UTF-8 byte cap), then `generate_ui_from_openapi` with `fields` / `limit` on large specs.
3. For static non-interactive cards, call `agul_plan_info_card` and render `<InfoCard />` from `@aikitstudio/agul-react/primitives`.
4. For streaming AI chat, combine `@aikitstudio/agul-chat` (`./tree`, `./object`, `./compress`), `@aikitstudio/agul-markdown`, `@aikitstudio/agul-undo`, and `@aikitstudio/agul-access`.

## 4. Non-Negotiable Security & Quality Gates
- **0 unsafe DOM sinks**: never introduce `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval`, or `new Function`.
- **Untrusted URLs & attachments**: validate URLs through `sanitizeUrl` (`@aikitstudio/agul-markdown`) and files through `ComposerAttachments` (unconditional SVG/HTML/JS/XML deny-list).
- **Zero-import WASM**: `npm --workspace=@aikitstudio/agul-markdown run verify:wasm` must pass (`6,641 B` raw, `0` imports, SHA-256 pinned, `<= 192 KiB` linear memory).
- **Zero-`antd` primitives**: `@aikitstudio/agul-react/primitives` must keep `0 B antd` (verified via `primitives.no-antd.test.ts` — full suite `26.04 KB gz`, standalone `MarkdownContent` `16.86 KB gz`).
- **Mutation & pack gates**: `npm run build && npm run test && npm run typecheck && npm run lint && npm run verify-pack` (`14/14`) + `test:mutation` (`--kinds standard >= 95%`, disclosing suppressed counts) on `undo` (`0` sup), `access` (`0` sup), `desktop`, and `markdown`.
