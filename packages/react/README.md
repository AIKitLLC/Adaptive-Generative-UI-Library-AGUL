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

Guides: [sign-in and access control](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/auth.md),
[UI decisions](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/ui-decisions.md).

MIT
