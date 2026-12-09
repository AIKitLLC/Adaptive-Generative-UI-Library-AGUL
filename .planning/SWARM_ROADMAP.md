# AGUL Swarm Roadmap

Work tracked via GitHub Issues (`swarm` label). Bootstrap with:

```bash
node scripts/swarm-bootstrap.mjs
npm run swarm:status
```

## Phase 0 — Infra ✅ (this PR)

- [x] npm workspaces monorepo
- [x] TypeScript 7
- [x] turbo pipeline
- [x] vitest for @aikitstudio/agul-core
- [x] GitHub Actions CI
- [x] AGENTS.md + swarm scripts
- [x] AGULRenderer public API

## Phase 1 — Library

- [x] npm publish `@aikitstudio/agul-core`, `@aikitstudio/agul-react` *(trusted-publishing pipeline in `.github/workflows/publish.yml` and `scripts/publish-packages.mjs`; packages at `0.1.0`)*
- [x] Changesets release workflow *(`.changeset/config.json`, `.github/workflows/publish.yml`)*
- [ ] API documentation (typedoc or similar)

## Phase 2 — Agent API

- [x] MCP tool `generate_ui_from_openapi` *(`packages/mcp/src/tools/generate-from-openapi.ts`)*
- [x] JSON Schema-only input (no full OpenAPI) *(`packages/mcp/src/tools/generate-from-json-schema.ts`, `packages/core/src/json-schema.ts`)*
- [ ] Streaming partial UI updates from LLM *(text/SSE response streaming exists in `packages/react/src/http/stream.ts`; partial UI layout streaming is not implemented)*

## Phase 3 — Features

- [x] API-backed pagination/search/filter *(`packages/core/src/list-query.ts`, `packages/react/src/components/ListView.tsx`)*
- [x] JWT/Bearer auth interceptor *(`packages/react/src/auth/session.ts`, `controller.ts`, `oauth.ts`, `packages/react/src/http/client.ts`)*
- [ ] File upload fields *(demo plugin in `apps/demo/src/plugins/imageUploadPlugin.tsx` and `multipart` encoding in `packages/react/src/http/encode.ts`; no built-in `FormView` upload control yet)*
- [x] Nested object editing *(`packages/react/src/components/FormView.tsx` — nested object fieldsets and `Form.List` for arrays of objects with `items.properties`)*

## Phase 4 — Production

- [x] Plugin system for custom renderers *(`packages/react/src/plugins/PluginContext.tsx`, `registry.ts`, `schema-extensions.ts`)*
- [x] Playwright E2E in CI *(`.github/workflows/ci.yml` `e2e` job running `npm run test:e2e`)*
- [ ] 80%+ test coverage on core *(no coverage run or threshold configured yet)*
- [ ] v1.0 release *(packages currently at `0.1.0`)*

## Metrics

| Metric | Current | Target v1.0 |
|--------|---------|-------------|
| npm installable | ⚙️ Pack & OIDC publish workflow ready (`scripts/verify-pack.mjs`, `.github/workflows/publish.yml`) | ✅ |
| Agent 1-liner embed | ✅ `AGULRenderer` (`packages/react/src/AGULRenderer.tsx`) | ✅ |
| Unit tests | 46 `*.test.*` files [^1] | 50+ |
| OpenAPI edge cases | 19/19 specs parse, 87% list columns, 100% menu reachable [^2] | 90% |

[^1]: Measured with `find packages apps -name '*.test.*' | wc -l` (and PowerShell `(Get-ChildItem -Path packages, apps -Recurse -Filter "*.test.*" | Where-Object { $_.FullName -notmatch "\\node_modules\\|\\dist\\|\\playwright-report\\|\\test-results\\" }).FullName.Count`), returning `46`.
[^2]: Measured on 2026-10-15 across 19 public OpenAPI specs via `node scripts/measure-specs.mjs`; see `docs/real-world-coverage.md`.
