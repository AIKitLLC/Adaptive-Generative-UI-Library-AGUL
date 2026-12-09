---
'@aikitstudio/agul-core': patch
---

Why: a model form's `pattern` is checked on every keystroke with JavaScript's backtracking regex engine. A pattern like `^(a+)+$` takes exponential time on a short input, so a model, or a prompt injection that reaches it, could freeze the user's tab. JavaScript can't time a regex out, so `cleanFormSchema` now drops a `pattern` that could backtrack forever. That covers the AI SDK, A2UI and CopilotKit adapters.

- New `isSafePattern(pattern)` (and `FORM_PATTERN_MAX_LENGTH`, 256): no backreferences, and no repeated group that holds a quantifier or an alternation. It is conservative like `safe-regex`, so some harmless patterns are dropped too. A dropped pattern only removes the client-side format hint; the server still validates.
- OpenAPI specs from the developer are not changed.
