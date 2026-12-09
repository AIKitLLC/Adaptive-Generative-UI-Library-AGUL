---
'@aikitstudio/agul-core': patch
---

Why: a spec's `operationId` can come from an untrusted source (an uploaded spec, or an agent through MCP). Turning it into a page path trimmed dashes with a regex that backtracks, so an id like `a` + 100,000 dashes + `b` froze `planUi` for about 5 seconds. Page paths are now made in linear time and capped at 200 characters, and many ids with the same path no longer slow planning down (3000 took about 10 seconds before). Paths for ids up to 200 characters are unchanged, unless a longer id now cuts down to the same path.
