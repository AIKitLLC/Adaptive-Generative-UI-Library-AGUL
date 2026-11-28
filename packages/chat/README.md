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
## AG-UI

`createAgUiDecoder()` turns [AG-UI](https://docs.ag-ui.com) events into the same actions, so an AG-UI agent fills
the same state:

```ts
import { chatReducer, createAgUiDecoder, initialChatState, readStream } from '@aikitstudio/agul-chat';

const decode = createAgUiDecoder();
let state = initialChatState;
await readStream(response, 'sse', {
  onText: () => {},
  onChunk: (event) => { for (const action of decode(event)) state = chatReducer(state, action); },
});
```

- Text, tool calls (with `*_CHUNK` events), tool results, reasoning, `RUN_*` and `CUSTOM` are read. State,
  steps, activity and raw events are ignored for now.
- An interrupt with a `toolCallId` (`RUN_FINISHED` with an interrupt outcome) becomes an approval request.
  Answer it on the next run with `agUiResume(approvalId, approved, reason?)` in `RunAgentInput.resume`. AG-UI does
  not fix the payload, so `{ approved, reason }` is a default you can replace.
- Checked against `@ag-ui/core` 1.0.5: every test fixture is validated with its own schemas. It is a dev
  dependency only.

## AI SDK UI message stream

`createAiSdkDecoder({ messageId? })` reads the stream that the AI SDK's `toUIMessageStreamResponse()` sends
(SSE, header `x-vercel-ai-ui-message-stream: v1`). Feed it the parsed `data:` events the same way as AG-UI.

- Text, reasoning, tool input/output/errors, approval request and the server's record of an answer, `data-*`
  parts (by id; transient ones are not kept), sources and files are read. Preliminary tool outputs, steps,
  metadata and custom chunks are skipped.
- Checked against `ai` 7.0.184: fixtures pass its `uiMessageChunkSchema`, and the tests replay the same chunks
  through its own `readUIMessageStream` and expect the same text and tool states. `ai` is a dev dependency only.

- The package imports only its own files (checked by `src/boundary.arch.test.ts`).

MIT
