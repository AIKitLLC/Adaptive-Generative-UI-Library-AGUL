# @aikitstudio/agul-mcp

## 0.2.0

### Minor Changes

- 6492c36: Add @aikitstudio/agul-mcp MCP server with generate_ui_from_openapi tool, Playwright E2E suite, and restore Petstore example spec.
- 96ac9e7: Add JSON Schema-only input path: `parseJsonSchema`, `AGULRenderer jsonSchema` prop, and MCP `generate_ui_from_json_schema` tool.
- 96c30f7: MCP Apps support: both tools now point to a `ui://agul/view.html` view (`_meta.ui.resourceUri`), served with the `text/html;profile=mcp-app` MIME type. Hosts that support MCP Apps (Claude, ChatGPT, VS Code and others) show the generated resources, pages and layout decisions instead of raw JSON. Clients without MCP Apps support see the same text result as before. Built on `@modelcontextprotocol/ext-apps` 1.7.5.
- 02dacb9: Why: the MCP TypeScript SDK v2 is now the maintained line, and MCP Apps (`@modelcontextprotocol/ext-apps`) 2.x only works with it. Staying on SDK v1 meant AGUL could not be added to a server built on SDK v2, and it carried an old, heavy dependency tree. The critical `cross-spawn` advisory came in through the SDK v1 tree; the v2 client still uses `cross-spawn`, but only the patched version.

  - Moved to `@modelcontextprotocol/server` 2.5, `@modelcontextprotocol/node` 2.1 (Streamable HTTP) and `@modelcontextprotocol/ext-apps` 2.1. The SDK v1 package `@modelcontextprotocol/sdk` is gone, which removes 67 packages from a fresh install.
  - The MCP Apps wire protocol is unchanged, so Claude, ChatGPT, VS Code and other hosts show the AGUL view as before.
  - Breaking for code that imports the server: `createAGULMcpServer()` now returns an SDK v2 `McpServer`. The package also needs Node.js 20 or later.
  - Behaviour change from SDK v2: calling an unknown tool now returns a JSON-RPC error (`-32602`), not a result with `isError: true`.
  - The bundled MCP Apps view is about 20% larger (262 KB to 318 KB), because ext-apps 2.x bundles its own dependencies.

- 54a149f: `agul-mcp --http` serves MCP over Streamable HTTP at `http://127.0.0.1:3333/mcp` (stateless), for hosts that add servers by URL. It binds to this machine only by default and rejects Host headers other than localhost unless listed with `--allowed-host`. stdio stays the default. New exports: `startAGULHttpServer`, `startAGULStdioServer`.
- f6eab37: Both tools now declare an `outputSchema` and return the generated config as `structuredContent`, so UI-capable hosts can read it without parsing text. The same JSON is still sent as a text block for older clients. Each tool now lives in its own file under `src/tools/`.
- 40a032e: Generalise beyond Petstore, measured on 19 public specs (full-CRUD resources 162 → 519, see docs/real-world-coverage.md).

  - core: bounded, memoised `$ref` inlining (Stripe no longer runs out of memory); resolve `$ref`s to components/responses, parameters, requestBodies and path items; Swagger 2.0 `formData` → request body; group trailing-slash and `.json`-suffixed paths; detect list envelopes generically (`ResourceOperation.rowsPath`); update via item `POST`; pick the object variant of `oneOf` bodies; `ResourceOperation.contentType`; menu entries for nested lists carry `params`.
  - react: YAML specs (`parseSpecText`, js-yaml loaded on demand); menu asks for path params of nested lists; bodies encoded per content type (`encodeBody`); list rows read via `rowsPath`; list revalidation scoped to path params.
  - mcp: `resources[].params`.

- 5a88a8b: Introduce a resource model (`buildResources`, `buildMenu`, `dereferenceSchema`) as the single source of CRUD wiring.

  - core: fix API URLs dropping the server base path (`/v2`) on delete; deep `$ref`/`allOf` resolution; server variables; path-level parameters; Swagger 2.0 path-level `parameters` no longer parsed as an HTTP method; `ParsedAPI.title`/`version`; `parseOpenAPISync`.
  - react: `ListView`/`DetailView`/`FormView` now take a `resource` prop (breaking for direct users of the views). Edit pages are deep-linkable and use the spec's PUT/PATCH method; nested objects render as fieldsets; date fields round-trip correctly; columns come from the schema; list totals read `X-Total-Count`.
  - react: `AGULRenderer` parses inline specs synchronously, no longer re-runs on new `onReady`/`onError` identities, works inside a host router (`<Route path="/admin/*">`), accepts `basename`, scopes auth per instance, and resolves relative `servers[].url` against `specUrl`. `@ant-design/icons` and `dayjs` are now declared peer dependencies.
  - mcp: output includes API title/version and a `resources` summary; install snippet lists all peers.

- ac4bc46: Every operation now gets a page: CRUD, **action** (form → result or live stream) or **chat** (conversation UI with SSE/NDJSON streaming), or is hidden.

  - core: `planUi`, `heuristicDecisions`, `resolveDecisions`, `mergeDecisions`, `summarizeOperations`, `UiDecisionProvider`; providers `createHttpDecisionProvider`, `createLlmDecisionProvider`, `withDecisionCache`; `DECISION_JSON_SCHEMA` / `DECISION_SYSTEM_PROMPT`; `x-agul-view` / `x-agul-chat` / `x-agul-stream` spec extensions. Chat detection (incl. OpenAI-style `messages[]`), POSTs that don't return the record they create become actions, undocumented standalone GETs (`/user/logout`) become actions instead of list pages. `generateRoutes` follows the plan and includes action/chat routes.
  - react: `ActionView`, `ChatView`, `ResultView`, `readStream`; `AGULRenderer` props `decisionProvider`, `cacheDecisions`, `onDecisions`; header shows layout source; menu opens the current page's group; schema `default`s prefill forms; lists refetch after an action.
  - mcp: `includeOperationSummaries` and `decisions` inputs; output adds `pages`, `decisions`, `decisionInput`.

- Major performance, WASM analytics, flexible caching/preloading, and multi-level hierarchy upgrades:

  - **Core planner performance & tree-shaking (`@aikitstudio/agul-core`)**: 2.9× faster warm `planUi` (1,200 ops in ~8.4 ms), `sideEffects: false`, and new multi-level resource hierarchy module (`inferResourceHierarchy`, `applyResourceHierarchy`, `getResourceAncestors`, `ResourceHierarchyConfig`) supporting parent/child path inference (e.g. `orgs -> projects -> child resources`) and declarative config overrides.
  - **Lazy views, 2-tier spec cache, TTL, 1-hop preload, standard paging & hierarchy UI (`@aikitstudio/agul-react`)**:
    - `React.lazy()` code-splitting for heavy views (`-233.8 kB` / `-72.4 kB` gzip on consumer initial load).
    - 2-tier LRU + IndexedDB spec cache (`spec-cache.ts`) and configurable cache policy props on `AGULRenderer` (`cacheTtlMs`, `specCacheTtlMs`, `staleWhileRevalidate`, `preloadNextLevel`, `preloadConcurrency`, `defaultPageSize`).
    - Parallel 1-hop sibling & child resource preloading (`preloadSiblingResources`, `preloadChildResources`) and standard pagination envelope normalization (`toListPage`, `fetchListPage`).
    - Multi-level hierarchy navigation: parent/child breadcrumbs, child drill-down buttons in `DetailView`, and nested sidebar hierarchy in `AppLayout`.
  - **Opt-in WASM analytics subpath (`@aikitstudio/agul-react/analytics`) & MCP aggregate tool (`@aikitstudio/agul-mcp`)**:
    - Zero-cost-when-unused lazy `rul-sqlite-wasm` analytics engine (`createAgulAnalyticsEngine`, `useAgulAnalytics`) delivering up to 28.5× speedup on 1M-row group-by aggregations with automatic pure-JS fallback.
    - New `agul_aggregate` MCP tool for fast filter/group/aggregate queries over tabular datasets.

### Patch Changes

- f73a44d: Move to zod 4 (fixes the high-severity memory advisory in zod 3). Tool inputs and their JSON schema stay the same.
- f5cadc5: Relative URLs in `securitySchemes` (`openIdConnectUrl`, OAuth flow URLs) resolve against the spec document, like `servers`. Packages ship a README, homepage and Node engine range.
- e7997bc: Build with Vite+ 1.5.0 (`vp pack`, tsdown) instead of tsup. Same ESM entry files and externals; no API change.
- Updated dependencies [0a404b4]
- Updated dependencies [2775e08]
- Updated dependencies [c2c140d]
- Updated dependencies [1796600]
- Updated dependencies [1c2ff46]
- Updated dependencies [7dd0613]
- Updated dependencies [96ac9e7]
- Updated dependencies [91e2b35]
- Updated dependencies [a845832]
- Updated dependencies [d4bcfe8]
- Updated dependencies [2fc1b3d]
- Updated dependencies [f5cadc5]
- Updated dependencies [161d1dd]
- Updated dependencies [40a032e]
- Updated dependencies [5a88a8b]
- Updated dependencies [549bd5d]
- Updated dependencies [ffb1f75]
- Updated dependencies [1388d9a]
- Updated dependencies [ac4bc46]
- Updated dependencies [585699f]
- Updated dependencies
- Updated dependencies [e7997bc]
  - @aikitstudio/agul-core@0.2.0
