---
'@aikitstudio/agul-core': patch
---

Why: a model form's `pattern` was tested on every keystroke with JavaScript's backtracking regex engine. A pattern like `^(a+)+$` takes seconds on a short input, so a model, or a prompt injection that reaches it, could freeze the user's tab, and JavaScript can't time a regex out. A static safety check was tried and reviewed four times; each round found new shapes that slipped past it (stacked `?`, chains of `(a|a)`, lookaheads with `{n}`). So `cleanFormSchema` now drops `pattern` from model forms. That covers the AI SDK, A2UI and CopilotKit adapters.

- `format` (email, uri, date, date-time) is still kept and checked by the form's built-in validators, which are safe. The server still validates the submitted values.
- OpenAPI specs from the developer are unchanged and keep their patterns.
