---
'@aikitstudio/agul-core': patch
'@aikitstudio/agul-react': patch
---

Why: specs, server URLs and API values can come from untrusted sources (an uploaded spec, an agent through MCP, a hostile API). Several regexes backtracked on crafted input, so one path key, server URL or field value could freeze parsing, planning or rendering for seconds (from about 3 s to over 20 s in review). These now run in linear time:

- trailing-slash trims (path keys, server URL, base URL, mount path, sign-in URL) use a loop; `trimTrailingSlashes` is exported from core;
- `{param}` matching no longer re-scans across braces (a parameter name never holds `{` or `}`);
- the menu label's `/:param` cut uses `indexOf`;
- image-URL and email guesses skip values longer than 2048 and 320 characters.

Results are the same for normal input.
