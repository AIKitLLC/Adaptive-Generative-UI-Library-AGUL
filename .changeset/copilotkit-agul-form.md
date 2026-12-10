---
'@aikitstudio/agul-react': minor
---

Why: CopilotKit is one of the most used agent-UI frameworks for React. Its v2 hooks let a page draw a tool call and send the user's answer back to the agent (human in the loop), but each form was still hand-written. AGUL's framework-neutral `agul_form` contract already does that job for the Vercel AI SDK, so a thin adapter gives every CopilotKit app the same form with one hook call.

New entry point `@aikitstudio/agul-react/copilotkit`:

- `agulFormTool(options?)`: the argument for CopilotKit's `useHumanInTheLoop` (`useHumanInTheLoop(agulFormTool())`), with the core tool name, description and input schema. `name`, `description`, `agentId`, `followUp` and `available` can be set.
- `AgulCopilotForm`, its render: a loader while the arguments stream in, the form while the call waits, the sent values when complete. Submitting calls `respond` once with the values object; a second fast submit is dropped. A schema with nothing drawable shows an alert and responds once with `Error: ...` so the model can retry; render errors are caught by the error boundary.
- `agulFormParameters`: `agulFormToolInputSchema` as a Standard Schema with Standard JSON Schema, so no zod is needed. Plus `readAgulCopilotToolCall` and `agulCopilotError` for custom renders.
- No new dependency or peer: AGUL does not import CopilotKit. Written and type-checked against `@copilotkit/react-core` 1.92.0 types (`/v2`), not yet run in a real CopilotKit app.
