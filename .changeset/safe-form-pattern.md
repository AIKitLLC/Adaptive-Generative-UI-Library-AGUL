---
'@aikitstudio/agul-core': patch
'@aikitstudio/agul-react': patch
---

Why: a model form's `pattern` is checked on every keystroke with JavaScript's backtracking regex engine. A pattern like `^(a+)+$`, or several adjacent quantifiers like `\d*\d*\d*\d*\d*\d*`, takes seconds on a short input, so a model, or a prompt injection that reaches it, could freeze the user's tab. JavaScript can't time a regex out, so AGUL now refuses unsafe patterns before they run. That covers the AI SDK, A2UI and CopilotKit adapters.

- core: new `isSafePattern(pattern)`. A pattern must compile, be at most 256 characters (`FORM_PATTERN_MAX_LENGTH`), have no backreference, no repeated group that holds a quantifier or an alternation, and at most 2 variable-length quantifiers, `?` included (`FORM_PATTERN_MAX_QUANTIFIERS`), and at most 16 paths through its alternations, the product of each group's branch count (`FORM_PATTERN_MAX_PATHS`). It never throws. `cleanFormSchema` drops a pattern that fails it, and caps the `maxLength` of a field that keeps one at 128 (`FORM_PATTERN_MAX_INPUT`), even when the model asks for more, so even an allowed pattern stays fast. The check is conservative, so some harmless patterns are dropped too (for example a slug `^[a-z0-9]+(?:-[a-z0-9]+)*$` or a full email pattern; `format: email` still validates email). A dropped pattern only removes the client-side format hint; the server still validates.
- react: the form skips the pattern check for a value longer than the field's `maxLength`, which already fails the length rule. Before, a long default or stored value was still run through the pattern.
- OpenAPI specs from the developer are otherwise unchanged.
