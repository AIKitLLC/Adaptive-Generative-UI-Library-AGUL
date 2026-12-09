---
'@aikitstudio/agul-core': patch
'@aikitstudio/agul-react': patch
---

Why: a list of objects draws one row of inputs per element of its value array, and that array can come from a model or an agent. About 4 KB of `[0,0,0,...]` under a 20-field row drew 45,000 inputs and froze the tab for half a minute, again on every reload of the chat. Model forms now stay small, and a form that would draw too much shows an alert instead of freezing.

- `cleanFormSchema` drops a list `default` under a list of objects (plain values cannot fill an object row) and cuts a list of plain values to `maxItems` and 500. `x-agul-*` lists such as `x-agul-choices` are cut to 500 too.
- New `formFitsBudget(schema, values, limit?)` and `FORM_MAX_DRAWN_FIELDS` (500) count the inputs, list rows, fieldsets and top-level widget options drawn all at once (such as choice cards) a form would draw, stopping as soon as it goes over.
- `readFormToolInput` (the AI SDK and CopilotKit adapters) refuses a schema that alone draws too much, so the model is told its form could not be drawn.
- `AgulForm` (A2UI) shows an alert and reports `VALIDATION_FAILED` once when the agent stores too many rows; it no longer draws them. Rows the user adds while editing are not counted, so the form does not lock them out, and when the agent sends smaller values the form starts again from those. `AgulToolPart` (AI SDK) and `AgulCopilotForm` (CopilotKit) show "This answer is too large to show here." for an oversized stored answer, and draw a fresh form without its defaults when the defaults alone are too large. Nothing is trimmed, so a user never sends back fewer rows than the agent stored.
