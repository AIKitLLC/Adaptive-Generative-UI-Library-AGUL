# @aikitstudio/agul-react

## 0.2.0

### Minor Changes

- 0aa5531: Why: A2UI 1.0, the declarative agent-to-UI standard that CopilotKit and other hosts render, just went stable. Its basic catalog has single inputs (`TextField`, `CheckBox`...) but no "whole form from a schema", so an agent had to lay out, bind and wire every field of a CRUD form. AGUL's schema-to-form is that missing piece.

  New entry point `@aikitstudio/agul-react/a2ui`:

  - `AgulForm`, an A2UI 1.0 component: `schema` (JSON Schema, cleaned with `cleanFormSchema`), `value` (data binding the form starts from and writes back to), `action` (fired on submit; bind its context to the same path to get the values), optional `title`, `description`, `submitLabel`, `weight`. Drawn with AGUL's form renderer inside an error boundary, with a double-submit guard. Bad input shows an alert and is reported once on the surface as `VALIDATION_FAILED`.
  - `createAgulCatalog({ id, base, components, functions })` to use `AgulForm` alone (`AGUL_CATALOG_ID`) or next to the basic catalog, `agulFormDefinition()` for the agent's prompt, plus `AgulFormApi`, `readAgulFormProps` and `submitAgulForm` for custom hosts.
  - `@a2ui/react` and `@a2ui/web_core` `^0.17` and `zod` (`^3.25.76 || ^4`, for `zod/v3`) are optional peer dependencies, needed only for this entry point.

  Known risk: `@a2ui/*` 0.17 depend on zod 3, which has advisory GHSA-mrhx-c7xc-m3w5 (memory use on oversized constrained collections) with no zod 3 fix. Every A2UI host already carries it through `@a2ui/*`. AGUL ships no zod and bundles no A2UI code (they are optional peers; zod 3 is only a dev dependency, to match the A2UI types), and its own schema adds no size-capped checks, so it does not widen that exposure.

- 0a404b4: `x-agul-submit` on an operation sets the text of its action button (e.g. "Confirm and send"); `OperationPage.submitLabel` carries it. Default stays "Run".
- 26f54d2: `ActionView` takes `appearance="chat"` (no method tag, endpoint or HTTP status; the button reads Done after a
  successful run) and `renderResult` to show the result as a plain reply.
- 0d1c81a: Why: a chat host needs to know when a form inside a message was confirmed, so it can post the follow-up in the
  same thread. `ActionView` takes `onResult(outcome)`, called once a run succeeds; `ActionOutcome` is exported.
- 2775e08: Why: in a Vercel AI SDK `useChat` app, a tool that needs the user's answer has no server `execute`, so the page must draw a form and send the answer back with `addToolOutput`. That glue was hand-written per tool.

  - `@aikitstudio/agul-core`: the `agul_form` tool contract (`AGUL_FORM_TOOL_NAME`, `AGUL_FORM_TOOL_DESCRIPTION`, `agulFormToolInputSchema`, `readFormToolInput`, `cleanFormSchema`). Model input is untrusted: keywords with the wrong type are dropped and nesting and field count are capped, so a bad form can't crash the chat. The model writes a JSON Schema; any agent framework can reuse it.
  - `@aikitstudio/agul-react/ai-sdk`: `<AgulToolPart part addToolOutput />` draws an `agul_form` tool part as an AGUL form (loader, form, sent answers, error), plus `readAgulToolPart`, `agulToolOutput` and `agulToolError` for custom hosts. A form that can't be drawn is reported back as `output-error` so the model can retry; approved calls (`needsApproval`) show the form. No dependency on `ai`; types checked against `ai` 7.1.3.

- 86dfe9d: Move to Ant Design 6 and @ant-design/icons 6 (peer `antd ^6`, `@ant-design/icons ^6`). Alerts use `title`, details use `Descriptions` items. YAML specs now load with js-yaml 5 (YAML 1.2 core plus `<<` merge keys), so dates stay strings.
- eecc409: Why: assistant-ui's human tools pause the agent run until the page calls `addResult`, but every app still has to hand-build the form for each tool. AGUL already draws a whole form from a JSON Schema, so assistant-ui apps get the same `agul_form` contract the AI SDK and CopilotKit adapters use, with no form code per tool.

  New entry point `@aikitstudio/agul-react/assistant-ui`:

  - `agulFormToolkit({ name, description, disabled })` returns a toolkit with one human tool (`agul_form` by default) for `Tools({ toolkit })`; `agulFormHumanTool()` returns the tool alone.
  - The tool draws a loader while the arguments stream, the form while the run waits, and the read-only form with the sent values once answered. A double submit is dropped; a failed send can be tried again. An untrusted schema is cleaned with `cleanFormSchema`; when nothing drawable is left, or the form throws while drawing, the call answers once with an error result so the model can retry.
  - `AgulAssistantForm`, `readAgulAssistantToolCall` and `agulAssistantError` for custom renderers.

  AGUL does not import assistant-ui. The tool object was type-checked against a hand-copied subset of the `@assistant-ui/react` 0.15.38 types, and its runtime code was read, but it has not yet run in a real assistant-ui app.

- c2c140d: Sign-in and access control from the spec. `@aikitstudio/agul-core` parses `securitySchemes` (Swagger 2.0 `securityDefinitions` too), applies document-level `security`, and `planUi(api, decisions, { grants })` leaves out operations whose OAuth scopes or `x-agul-roles` the user lacks (`canAccessEndpoint`, `grantsFromClaims`, `decodeJwt`). `<AGULRenderer>` gets a built-in sign-in for API keys, Basic, Bearer, OAuth 2 (authorization code + PKCE, implicit, password, client credentials) and OpenID Connect (discovery, refresh tokens, end-session), opens it on a 401, retries once after a token refresh, sends credentials only to the API's origin, and hides menus, pages and buttons the signed-in user may not use (`auth`, `authorities` props, `useAgulAuth()`).
- 1c2ff46: New package `@aikitstudio/agul-chat`: chat state with no UI and no runtime dependency. It has a message model and reducer (text, reasoning, tool calls, approvals), stream readers (SSE, NDJSON, text), AG-UI and AI SDK UI message stream adapters, `createChatClient` (requests, stop, approvals, retry, history) and the `useAgulChat` React hook on `@aikitstudio/agul-chat/react`. A pending approval expires when the user sends a new message or its `expiresAt` passes, so an old card can never run the call.

  `@aikitstudio/agul-core`: `x-agul-stream` also takes `ag-ui` and `ai-sdk`; an AI SDK stream is detected from its declared response header.

  `@aikitstudio/agul-react`: `ChatView` runs on the agul-chat client. For AG-UI and AI SDK agents it shows tool calls, reasoning and an approval card (Deny, Approve); a stopped reply says it may be cut short, and a failed one offers Retry. Colours follow the antd theme, including dark mode, and screen readers hear each reply once it ends. Fields the protocol fills stay out of Settings. Plain chat endpoints work as before.

- 27d1a54: Add `proxyUrl` to `AGULRenderer` (and `withProxy`, `createAgulHttp(getAuth, getProxyUrl)`) to route API and spec requests through a same-origin CORS proxy. AGUL navigation now keeps the host page's query string (e.g. `?spec=`), so deep links and reloads stay on the same spec.
- 3c0c582: Why: CopilotKit is one of the most used agent-UI frameworks for React. Its v2 hooks let a page draw a tool call and send the user's answer back to the agent (human in the loop), but each form was still hand-written. AGUL's framework-neutral `agul_form` contract already does that job for the Vercel AI SDK, so a thin adapter gives every CopilotKit app the same form with one hook call.

  New entry point `@aikitstudio/agul-react/copilotkit`:

  - `agulFormTool(options?)`: the argument for CopilotKit's `useHumanInTheLoop` (`useHumanInTheLoop(agulFormTool())`), with the core tool name, description and input schema. `name`, `description`, `agentId`, `followUp` and `available` can be set.
  - `AgulCopilotForm`, its render: a loader while the arguments stream in, the form while the call waits, the sent values when complete. Submitting calls `respond` once with the values object; a second fast submit is dropped. A schema with nothing drawable shows an alert and responds once with `Error: ...` so the model can retry; render errors are caught by the error boundary.
  - `agulFormParameters`: `agulFormToolInputSchema` as a Standard Schema with Standard JSON Schema, so no zod is needed. Plus `readAgulCopilotToolCall` and `agulCopilotError` for custom renders.
  - No new dependency or peer: AGUL does not import CopilotKit. Written and type-checked against `@copilotkit/react-core` 1.92.0 types (`/v2`), not yet run in a real CopilotKit app.

- 96ac9e7: Add JSON Schema-only input path: `parseJsonSchema`, `AGULRenderer jsonSchema` prop, and MCP `generate_ui_from_json_schema` tool.
- 91e2b35: Add API-backed pagination, search, and filter query param support in ListView.
- 086485c: Add configurable JWT/Bearer auth via `token` or `getAuthHeaders` props on `AGULRenderer`, backed by a shared axios interceptor module.
- c69cc97: Add plugin registry for custom field renderers, wizard form layout via schema extensions, and demo third-party field plugins.
- 161d1dd: Presentation for read-only data. `@aikitstudio/agul-core` adds `resolveDisplay` / `formatDisplayValue` / `statusTone` (money, percent, numbers, dates, emails, links, images, status tags from `format`, field name, value or `x-agul-display`) and `planPresentation` / `planRows` / `planRecord` (KPI stats, card grid, timeline, table, record; pin with `x-agul-present`). `@aikitstudio/agul-react` formats list cells, detail and action results with them, shows KPI cards for numeric records, and lets lists switch to a card grid or timeline when the rows suit it (table stays the default).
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

- 585699f: UX and bug fixes. Toasts and confirm dialogs now render under React 19 (antd's static `message`/`Modal.confirm` rendered nothing; AGUL now uses `App.useApp()`). API errors read the response body (`message`, `detail`, `error_description`, …) and validation errors from common shapes (`errors[]`, `errors{}`, FastAPI `detail[]`, `violations[]`) land on the matching form fields; network/CORS failures say so. Forms edit arrays of objects, validate `minLength`/`maxLength`/`pattern`/`minimum`/`maximum`/`minItems`, and ask before discarding unsaved changes. Lists remember search, filters and page when you come back from a record, debounce server search, sort columns, refresh, bulk-delete selected rows, and show a useful empty state instead of a stray button while loading. Large menus get a search box; small menus open all groups. `SchemaObject` types the JSON Schema validation keywords.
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

- 1796600: Why: a list of objects draws one row of inputs per element of its value array, and that array can come from a model or an agent. About 4 KB of `[0,0,0,...]` under a 20-field row drew 45,000 inputs and froze the tab for half a minute, again on every reload of the chat. Model forms now stay small, and a form that would draw too much shows an alert instead of freezing.

  - `cleanFormSchema` drops a list `default` under a list of objects (plain values cannot fill an object row) and cuts a list of plain values to `maxItems` and 500. `x-agul-*` lists such as `x-agul-choices` are cut to 500 too.
  - New `formFitsBudget(schema, values, limit?)` and `FORM_MAX_DRAWN_FIELDS` (500) count the inputs, list rows, fieldsets and top-level widget options drawn all at once (such as choice cards) a form would draw, stopping as soon as it goes over.
  - `readFormToolInput` (the AI SDK and CopilotKit adapters) refuses a schema that alone draws too much, so the model is told its form could not be drawn.
  - `AgulForm` (A2UI) shows an alert and reports `VALIDATION_FAILED` once when the agent stores too many rows; it no longer draws them. Rows the user adds while editing are not counted, so the form does not lock them out, and when the agent sends smaller values the form starts again from those. `AgulToolPart` (AI SDK) and `AgulCopilotForm` (CopilotKit) show "This answer is too large to show here." for an oversized stored answer, and draw a fresh form without its defaults when the defaults alone are too large. Nothing is trimmed, so a user never sends back fewer rows than the agent stored.

- 915aa34: Fix a crash in the chat view on newer Chromium: `scrollIntoView` now returns a Promise, which React then called as an effect cleanup and unmounted the whole app.
- eecc409: Why: in the CopilotKit form, a send that failed showed "try again" but every later click was dropped, so the user was stuck. A failed send can now be tried again; a successful one still cannot be sent twice.
- 7dd0613: Fixes found while capturing E2E proof screenshots: specs whose pages all need a path param show a welcome page instead of 404; a chat message sent while a reply is still streaming explains why it was not sent; the sidebar becomes an overlay drawer on narrow screens; the HTTP decision provider names its URL in error tooltips.
- 0d1c81a: Why: forms an agent sends in chat showed field keys ("From", "Kind") instead of the agent's wording. Form fields now
  use the schema's `title` as the label when it has one, and fall back to the humanized key.
- 6492c36: Add @aikitstudio/agul-mcp MCP server with generate_ui_from_openapi tool, Playwright E2E suite, and restore Petstore example spec.
- a845832: Fix Petstore CRUD routing (path params, DELETE routes), SWR cache invalidation, and add Playwright CRUD E2E coverage.
- d4bcfe8: Why: two more regexes backtracked on text AGUL doesn't control. An error body full of `<` from a server froze the error message for about 4 s on 100k characters, and a model reply with an open code fence and a long run of spaces froze `parseDecisionResponse` for over a second. Both now run in linear time and give the same results as before (fuzz-checked against the old regexes).
- 2fc1b3d: Why: specs, server URLs and API values can come from untrusted sources (an uploaded spec, an agent through MCP, a hostile API). Several regexes backtracked on crafted input, so one path key, server URL or field value could freeze parsing, planning or rendering for seconds (from about 3 s to over 20 s in review). These now run in linear time:

  - trailing-slash trims (path keys, server URL, base URL, mount path, sign-in URL) use a loop; `trimTrailingSlashes` is exported from core;
  - the image-URL guess uses `hasFileExtension` (exported from core), so long signed image URLs still show as images;
  - `{param}` matching no longer re-scans across braces (a parameter name never holds `{` or `}`);
  - the menu label's `/:param` cut uses `indexOf`;
  - the email guess skips values longer than 320 characters (RFC 5321 allows 254).

  Results are the same as before for every path whose parameter names hold no `{` or `}`, and for every value under the email cap.

- 787a842: Why: the built package contained type files for six `*.test.tsx` test files (for example `dist/assistant-ui/AgulAssistantForm.test.d.ts`). They are noise in the package and in editor auto-imports. Test files are no longer emitted.
- f5cadc5: Relative URLs in `securitySchemes` (`openIdConnectUrl`, OAuth flow URLs) resolve against the spec document, like `servers`. Packages ship a README, homepage and Node engine range.
- ffb1f75: Forms no longer freeze on a slow `pattern` in an API spec. A spec's `pattern` is now checked in the browser only when its shape has a bounded worst case (no backreferences or lookarounds, and a repeated group must match one fixed shape), and only on values short enough to stay fast. Other patterns, and longer values, are left to the server. This means some common shapes, such as a dotted name `^[a-z]+(\.[a-z]+)*$`, patterns with `\b`, and email-style patterns on values past a few dozen characters, are no longer checked in the browser. A non-string value is not tested, since JSON Schema `pattern` applies only to strings. New in core: `compileSafePattern` and `passesSafePattern`.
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
  - @aikitstudio/agul-chat@0.2.0
