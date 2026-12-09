# @aikitstudio/agul-react

OpenAPI / Swagger spec in, React admin UI out: CRUD pages for every resource, forms for actions, streaming chat
for AI endpoints, and sign-in plus role-based access from the spec's `securitySchemes`.

[Docs](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL#readme)

```bash
npm install @aikitstudio/agul-react react react-dom antd @ant-design/icons axios dayjs swr react-router-dom
```

```tsx
import { AGULRenderer } from '@aikitstudio/agul-react';

export default function Admin() {
  return <AGULRenderer specUrl="/openapi.json" auth={{ oauth: { clientId: 'admin-ui' } }} />;
}

// inside an existing router:
<Route path="/admin/*" element={<AGULRenderer spec={openApiJson} token={jwt} />} />
```

| Prop | What it does |
|---|---|
| `spec` / `specUrl` / `jsonSchema` | The API (JSON or YAML) |
| `baseUrl` | Override the spec's server URL |
| `token` / `getAuthHeaders` | Host-managed auth (no sign-in UI) |
| `auth` | Built-in sign-in: API key, Basic, Bearer, OAuth 2 + PKCE, OpenID Connect |
| `authorities` | The user's roles/scopes; pages and buttons they can't use are hidden |
| `decisionProvider` | Let an LLM or your API decide CRUD / action / chat / hidden per operation |
| `proxyUrl` | Same-origin CORS proxy prefix |
| `plugins` | Custom field widgets |

### Headless flows

`@aikitstudio/agul-react/headless` runs a server-driven flow (`x-agul-view: flow`) with no antd, for a page that draws with its
own components. It needs only `react`; the antd peers above are optional and are not installed for it.

```bash
npm install @aikitstudio/agul-react @aikitstudio/agul-core react react-dom
```

```tsx
import { useAgulFlow } from '@aikitstudio/agul-react/headless';

const flow = useAgulFlow({ startUrl: '/consult/sessions', answerUrl: (id) => `/consult/sessions/${id}/answers`, stepPath: 'flow' });
```

### Vercel AI SDK: forms the model asks for

Why: with `useChat`, a tool that needs the user's answer has no `execute` on the server, so the page must show a form
and send the answer back. `@aikitstudio/agul-react/ai-sdk` draws that form from a JSON Schema the model writes, so you
don't hand-write one per tool. It does not depend on the `ai` package; its types were checked against `ai` 7.1.3.

Server (route handler): register the tool with no `execute`.

```ts
import { jsonSchema, tool } from 'ai';
import { AGUL_FORM_TOOL_DESCRIPTION, agulFormToolInputSchema } from '@aikitstudio/agul-core';

const tools = {
  agul_form: tool({ description: AGUL_FORM_TOOL_DESCRIPTION, inputSchema: jsonSchema(agulFormToolInputSchema) }),
};
```

Client: draw the tool part. Submitting calls `addToolOutput` with the values.

```tsx
import { useChat } from '@ai-sdk/react';
import { lastAssistantMessageIsCompleteWithToolCalls } from 'ai';
import { AgulToolPart } from '@aikitstudio/agul-react/ai-sdk';

const { messages, addToolOutput } = useChat({ sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls });

message.parts.map((part, i) =>
  part.type === 'tool-agul_form' ? <AgulToolPart key={i} part={part} addToolOutput={addToolOutput} /> : null,
);
```

The part shows a loader while the input streams, the form when it is ready, the sent answers after `addToolOutput`,
and an alert on `output-error`. A schema with `$ref` is not resolved yet.

The model's schema is untrusted, so keywords with the wrong type are dropped and nesting is capped (`cleanFormSchema`).
When nothing drawable is left, the part sends an `output-error` once, so with `sendAutomaticallyWhen` the model can
try again. With `needsApproval`, nothing shows while approval is pending or after a denial; the form appears once the
call is approved.

### A2UI: a whole form in one component

Why: [A2UI](https://a2ui.org) 1.0 is the declarative agent-to-UI standard that CopilotKit and other hosts render. Its
basic catalog has single inputs (`TextField`, `CheckBox`...), but no "form from a schema", so an agent that needs a
CRUD form has to lay out, bind and wire every field. `@aikitstudio/agul-react/a2ui` adds `AgulForm`: the agent sends
one JSON Schema, AGUL draws the form, and the submitted object comes back as an A2UI action.

```bash
npm install @aikitstudio/agul-react @a2ui/react@^0.17 @a2ui/web_core@^0.17 zod antd @ant-design/icons dayjs axios swr react-router-dom
```

Host: put `AgulForm` in the catalog the processor uses. `base` keeps the basic catalog's components, functions and
theme; give the combined catalog your own id.

```tsx
import { MessageProcessor } from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import { A2uiSurface } from '@a2ui/react';
import { createAgulCatalog } from '@aikitstudio/agul-react/a2ui';

const catalog = createAgulCatalog({ id: 'https://my.app/a2ui/catalog.json', base: basicCatalog });
const processor = new MessageProcessor([catalog], (action) => sendToAgent(action));
processor.processMessages(agentMessages);
// <A2uiSurface surface={processor.model.surfacesMap.get('order')!} />
```

Agent: write the values to a path with `value`, and bind the action context to the same path.

```json
[
  { "version": "1.0", "createSurface": { "surfaceId": "order", "catalogId": "https://my.app/a2ui/catalog.json" } },
  { "version": "1.0", "updateComponents": { "surfaceId": "order", "components": [
    { "id": "root", "component": "AgulForm", "title": "New order", "submitLabel": "Place order",
      "schema": { "type": "object", "required": ["name"], "properties": {
        "name": { "type": "string", "title": "Customer" },
        "size": { "type": "string", "enum": ["S", "M", "L"] } } },
      "value": { "@path": "/order" },
      "action": { "event": { "name": "save_order", "context": { "values": { "@path": "/order" } } } } }
  ] } },
  { "version": "1.0", "updateDataModel": { "surfaceId": "order", "path": "/order", "value": { "name": "Ann" } } }
]
```

The form starts from the object at `value`, writes the values back on every change and on submit, then fires
`action`, whose context carries the submitted object: `{ "values": { "name": "Ann", "size": "M" } }`. A second
submit while the first is in flight is dropped. Without other components, `createAgulCatalog()` uses `AGUL_CATALOG_ID`;
`agulFormDefinition()` returns the component's JSON Schema definition for the agent's prompt.

The agent's schema is untrusted: it is cleaned with `cleanFormSchema` (wrong-typed keywords dropped, depth and field
count capped). A form with nothing drawable, or no `value` path, shows an alert and is reported once on the surface's
`onError` as `VALIDATION_FAILED`; a render error is caught. A non-object `schema` or a missing `action` is rejected by
the processor like any invalid component. The A2UI packages are optional peers, needed only for this entry point.

### CopilotKit: forms the agent asks for

Why: CopilotKit's v2 `useHumanInTheLoop` lets the page draw a tool call and send the user's answer back to the agent,
but the page still has to build that form. `@aikitstudio/agul-react/copilotkit` gives CopilotKit the same `agul_form`
tool as the AI SDK adapter: the agent sends a JSON Schema, AGUL draws the whole form, and the submitted values go back
as the tool result. One hook call, no form code per tool.

```bash
npm install @aikitstudio/agul-react @copilotkit/react-core antd @ant-design/icons axios dayjs swr react-router-dom
```

```tsx
import { useHumanInTheLoop } from '@copilotkit/react-core/v2';
import { agulFormTool } from '@aikitstudio/agul-react/copilotkit';

function AgulForms() {
  useHumanInTheLoop(agulFormTool());
  return null;
}
// render <AgulForms /> inside <CopilotKitProvider>, next to your <CopilotChat />
```

`agulFormTool({ name, description, agentId, followUp, available })` overrides the defaults. The tool tells the model
to put the form's JSON Schema in `schema` (`agulFormToolInputSchema`, handed to CopilotKit as a Standard JSON Schema,
so no zod is needed). The call shows a loader while the arguments stream in, the form while it waits for the user,
and the form read-only with the sent values when it is complete. A second submit while the first is in flight is
dropped.

The model's schema is untrusted: it is cleaned with `cleanFormSchema`. When nothing drawable is left, the call shows an
alert and responds once with `Error: ...`, so the agent can try again; a render error is caught the same way.

AGUL does not import CopilotKit: the tool object only has the fields `useHumanInTheLoop` reads. It was written and
type-checked against `@copilotkit/react-core` 1.92 types, but not yet run in a real CopilotKit app.

### assistant-ui: forms the agent asks for

Why: assistant-ui's human tools pause the run until the page calls `addResult`, but the page still has to build that
form. `@aikitstudio/agul-react/assistant-ui` gives assistant-ui the same `agul_form` tool as the AI SDK and CopilotKit
adapters: the model sends a JSON Schema, AGUL draws the whole form, and the submitted values go back as the tool result.

```bash
npm install @aikitstudio/agul-react @assistant-ui/react antd @ant-design/icons axios dayjs swr react-router-dom
```

```tsx
import { AssistantRuntimeProvider, AuiConfig, Tools } from '@assistant-ui/react';
import { agulFormToolkit } from '@aikitstudio/agul-react/assistant-ui';

const toolkit = agulFormToolkit(); // once, outside the component

// `runtime` from useLocalRuntime (or another runtime hook), `Thread` from your assistant-ui setup
<AssistantRuntimeProvider runtime={runtime} config={AuiConfig({ tools: Tools({ toolkit }) })}>
  <Thread />
</AssistantRuntimeProvider>;
```

`agulFormToolkit({ name, description, disabled })` overrides the defaults; `agulFormHumanTool()` returns the single tool
if you build the toolkit yourself. The call shows a loader while the arguments stream in, the form while it waits for
the user, and the form read-only with the sent values once answered. A second submit while the first is in flight is
dropped; a send that failed can be tried again. The pending call pauses the run by itself, so no extra runtime option is
needed. assistant-ui keeps an older call that was never answered waiting, so its form stays answerable in the history.

The model's schema is untrusted: it is cleaned with `cleanFormSchema`. When nothing drawable is left, the call answers
once with an error result, so the model can try again; a render error is caught the same way.

AGUL does not import assistant-ui: the tool object only has the fields a toolkit human tool reads. It was written and
type-checked against a hand-copied subset of the `@assistant-ui/react` 0.15.38 types (and its runtime code was read),
but not yet run in a real assistant-ui app.

Guides: [sign-in and access control](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/auth.md),
[UI decisions](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/ui-decisions.md).

MIT
