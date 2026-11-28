# @aikitstudio/agul-chat

Why: products that embed an AI agent (AI Kit Studio agents in Nexus CRM, a customer site, a page AGUL generates
from OpenAPI) need the same chat state, whatever the backend streams: plain text, SSE, NDJSON, AG-UI events or the
AI SDK UI message stream. This package is that state, with no UI library, no React and no runtime dependency.

Status: in progress, not published to npm yet. This first part is the message model and a pure reducer. Stream
readers, protocol adapters, a client and a React hook come in later changes.

```ts
import { chatReducer, initialChatState, messageText } from '@aikitstudio/agul-chat';

let state = initialChatState;
state = chatReducer(state, { type: 'user-message', id: 'u1', text: 'Delete record 7' });
state = chatReducer(state, { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'delete_record' });
state = chatReducer(state, { type: 'tool-input', toolCallId: 'c1', input: { id: 7 } });
state = chatReducer(state, { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'ap1' });
// the user presses Approve:
state = chatReducer(state, { type: 'tool-approval-response', approvalId: 'ap1', approved: true });
```

- Parts follow the AI SDK `UIMessage` parts (`text`, `reasoning`, tool states `input-streaming` to `output-*`), so a
  host on the AI SDK maps them one to one.
- Approvals only move forward: an answer counts only while an approval is requested, and a finished tool call never
  reopens. Nothing is ever approved without a `tool-approval-response` from the UI.
- The package imports only its own files (checked by `src/boundary.arch.test.ts`).

MIT
