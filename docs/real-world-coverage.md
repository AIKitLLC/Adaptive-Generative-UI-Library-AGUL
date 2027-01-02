# Real-world spec coverage

How much usable admin UI `@aikitstudio/agul-core` derives from 19 public OpenAPI specs (Stripe, GitHub, Twilio,
Kubernetes, NetBox, Jira, Keycloak, …; 9,500 endpoints in total). Measured on 2026-10-15.

Reproduce:

```bash
mkdir -p /tmp/specs
grep -v '^#' scripts/real-world-specs.txt | while read name url; do curl -sL -o /tmp/specs/$name "$url"; done
npm run build --workspace=@aikitstudio/agul-core
node scripts/measure-specs.mjs /tmp/specs
```

## Result

| Metric (all 19 specs) | Before | After |
|---|---:|---:|
| Specs that parse without crashing | 18 / 19 (Stripe ran out of memory) | **19 / 19** |
| List pages | 1,671 | **2,020** |
| …with table columns from the schema | 77 % | **87 %** |
| …reachable from the menu | 63 % | **100 %** |
| Create forms | 774 | **1,027** |
| Edit forms | 244 | **728** (×3) |
| Delete actions | 393 | **795** (×2) |
| Resources with full CRUD (list + detail + create + edit + delete) | 162 | **519** (×3.2) |
| Slowest spec (parse + build resources) | 187 ms | 246 ms (GitHub, 1,242 endpoints) |

Since the decision layer (`docs/ui-decisions.md`), operations outside CRUD get pages too: across the
19 specs (9,102 operations) every non-hidden operation is reachable — 3,168 action pages, 5 chat pages
(Box `/ai/ask`, OpenAI `/completions`, `/chat/completions`, `/responses`), 48 deprecated operations hidden.

## What was wrong (and is now handled)

| Pattern | Seen in | Effect before |
|---|---|---|
| Densely cross-referenced schemas | Stripe | Unbounded `$ref` inlining → out of memory (a browser tab would hang) |
| `$ref` to `components/responses`, `parameters`, `requestBodies` | Spotify, RealWorld, GitHub, Asana | Lists had no schema, filters missing |
| Trailing slash on paths (Django REST) | Authentik, NetBox | List and item endpoints never paired → no edit/delete |
| Format suffix (`/Calls.json`) | Twilio, Discourse | Same as above |
| List envelope with a non-standard key (`calls`, `entries`, `articles`, `topic_list.topics`) | Twilio, Box, RealWorld, Discourse | Lists shown as a single key/value record |
| Update via `POST /items/{id}` | Stripe, OpenAI, Twilio | No edit form |
| `oneOf: [Object, Object[]]` bulk-create bodies | NetBox | No create form |
| `application/x-www-form-urlencoded` / `multipart` bodies | Stripe, Twilio, Swagger 2.0 `formData` | Sent as JSON → rejected by the API |
| Collections under a path param (`/orgs/{org}/…`) | GitHub, Keycloak, Twilio, Jira | Not in the menu; the UI now asks for the params |

## CORS

Measured 2026-12-31 by sending an unauthenticated `OPTIONS` preflight to the first server URL, no auth (`Origin: https://example.test`, `Access-Control-Request-Method: GET`). Specs with no absolute `https://` server URL are reported as self-hosted, n/a.

| Spec | First server URL | Status | Allow-Origin | Allow-Methods | Allow-Headers |
|---|---|---:|---|---|---|
| asana.yaml | https://app.asana.com/api/1.0 | 200 | https://example.test | POST, GET, PUT, DELETE, OPTIONS | X-Requested-With, X-Allow-Asana-Client, X-Asana-Client-Lib, Content-Type, Aut... |
| authentik.yaml | (none) | n/a | self-hosted, n/a |  |  |
| box.json | https://api.box.com/2.0 | 204 | * | DELETE, HEAD, GET, OPTIONS, POST, PUT | (none) |
| discourse.json | https://{defaultHost} | n/a | templated URL, n/a |  |  |
| gitea.json | {{AppSubUrl \| JSEscape}}/api/v1 | n/a | self-hosted, n/a |  |  |
| github.json | https://api.github.com | 204 | * | GET, POST, PATCH, PUT, DELETE | Authorization, Content-Type, If-Match, If-Modified-Since, If-None-Match, If-U... |
| immich.json | /api | n/a | self-hosted, n/a |  |  |
| jira.yaml | https://your-domain.atlassian.net | n/a | templated URL, n/a |  |  |
| keycloak.yaml | (none) | n/a | self-hosted, n/a |  |  |
| kubernetes.json | (none) | n/a | self-hosted, n/a |  |  |
| netbox.json | (none) | n/a | self-hosted, n/a |  |  |
| openai.yaml | https://api.openai.com/v1 | 404 | (none) | (none) | (none) |
| petstore-expanded.yaml | https://petstore.swagger.io/v2 | 204 | * | GET, POST, OPTIONS | DNT,X-CustomHeader,Keep-Alive,User-Agent,X-Requested-With,If-Modified-Since,C... |
| petstore3.yaml | https://petstore3.swagger.io/api/v3 | 404 | * | GET, POST, DELETE, PUT | Content-Type, api_key, Authorization |
| realworld.yaml | https://api.realworld.show/api | 200 | https://example.test | DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT, QUERY | (none) |
| spotify.yaml | https://api.spotify.com/v1 | 410 | (none) | (none) | (none) |
| stripe.json | https://api.stripe.com/ | 204 | https://example.test | GET, HEAD, PUT, PATCH, POST, DELETE | (none) |
| twilio.json | https://api.twilio.com | 200 | https://example.test | POST,GET,DELETE,OPTIONS | (none) |
| vault.json | (none) | n/a | self-hosted, n/a |  |  |

Note: this preflight did not send `Access-Control-Request-Headers`, so a missing `Access-Control-Allow-Headers` value does not prove a header like `Authorization` is refused. Requests went to the base server URL, so a 404 or 410 does not describe real API operations.

## Known gaps

- **CORS varies by API.** AGUL calls APIs from the browser. The table above shows an unauthenticated OPTIONS preflight to the first server URL, no auth (2026-12-31): some public APIs return browser-usable CORS headers, others do not. Most public APIs (Stripe, Twilio, OpenAI) are not meant to be called from a browser with a secret key. Use `proxyUrl` with a same-origin proxy — the Cloudflare demo ships one (`apps/demo/worker`, host allowlist). Self-hosted backends that serve their own spec (relative `servers[].url`) work as-is.
- Keycloak lists: only 15 % get columns (schemas are deeper than the 3-hop inlining budget).
- Vault and Spotify are mostly action/read-only APIs; low CRUD counts there are expected.
- Arrays of objects with defined `items.properties` are editable in forms (`Form.List`), as are nested objects with `properties`; arrays of free-form/schemaless objects (missing `items.properties`, such as `additionalProperties`-only schemas or items truncated by the inlining budget) are omitted from forms.
