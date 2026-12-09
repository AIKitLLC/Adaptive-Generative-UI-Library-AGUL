---
'@aikitstudio/agul-react': minor
---

Why: assistant-ui's human tools pause the agent run until the page calls `addResult`, but every app still has to hand-build the form for each tool. AGUL already draws a whole form from a JSON Schema, so assistant-ui apps get the same `agul_form` contract the AI SDK and CopilotKit adapters use, with no form code per tool.

New entry point `@aikitstudio/agul-react/assistant-ui`:

- `agulFormToolkit({ name, description, disabled })` returns a toolkit with one human tool (`agul_form` by default) for `Tools({ toolkit })`; `agulFormHumanTool()` returns the tool alone.
- The tool draws a loader while the arguments stream, the form while the run waits, and the read-only form with the sent values once answered. A double submit is dropped. An untrusted schema is cleaned with `cleanFormSchema`; when nothing drawable is left, or the form throws while drawing, the call answers once with an error result so the model can retry.
- `AgulAssistantForm`, `readAgulAssistantToolCall` and `agulAssistantError` for custom renderers.

AGUL does not import assistant-ui. The tool object was type-checked against `@assistant-ui/react` 0.15.38 types but not yet run in a real assistant-ui app.
