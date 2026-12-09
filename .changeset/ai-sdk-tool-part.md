---
"@aikitstudio/agul-core": minor
"@aikitstudio/agul-react": minor
---

Why: in a Vercel AI SDK `useChat` app, a tool that needs the user's answer has no server `execute`, so the page must draw a form and send the answer back with `addToolOutput`. That glue was hand-written per tool.

- `@aikitstudio/agul-core`: the `agul_form` tool contract (`AGUL_FORM_TOOL_NAME`, `AGUL_FORM_TOOL_DESCRIPTION`, `agulFormToolInputSchema`, `readFormToolInput`, `cleanFormSchema`). Model input is untrusted: keywords with the wrong type are dropped and nesting and field count are capped, so a bad form can't crash the chat. The model writes a JSON Schema; any agent framework can reuse it.
- `@aikitstudio/agul-react/ai-sdk`: `<AgulToolPart part addToolOutput />` draws an `agul_form` tool part as an AGUL form (loader, form, sent answers, error), plus `readAgulToolPart`, `agulToolOutput` and `agulToolError` for custom hosts. A form that can't be drawn is reported back as `output-error` so the model can retry; approved calls (`needsApproval`) show the form. No dependency on `ai`; types checked against `ai` 7.1.3.
