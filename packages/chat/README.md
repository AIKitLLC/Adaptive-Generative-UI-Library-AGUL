# @aikitstudio/agul-chat

Why: products that embed an AI agent (AI Kit Studio agents in Nexus CRM, a customer site, a page AGUL generates
from OpenAPI) need the same chat state, whatever the backend streams: plain text, SSE, NDJSON, AG-UI events or the
AI SDK UI message stream. This package is that state, with no UI library, no React and no runtime dependency.

Status: in progress, not published to npm yet. It has the message model, a pure reducer, stream readers, AG-UI and
AI SDK adapters, a client and a React hook. A UI on top of it is in `@aikitstudio/agul-react`.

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
- `status` uses the AI SDK names: `submitted` (sent, nothing back yet), `streaming`, `ready`, `error`.
- `run-abort` is the user's stop: the reply is marked `stopped`, so a UI can say it may be cut short.
- After `run-error` or `run-abort`, tool calls of that turn that never finished end as `output-error` with an
  `endReason` (`stopped`, `run-failed`). An approval still requested ends with `endReason: 'expired'`, because the
  step never ran, so a UI says "not run" and never "failed".
- After a normal `run-finish` an approval stays answerable (AG-UI asks at the end of a run), until the user sends a
  new message: the user moved on, so the old card expires and a later Approve changes nothing.
- A stop before anything arrived still leaves an empty reply marked `stopped`, so the turn keeps a record of it.
- A tool call id seen again in a later turn is a new call; a denied call stays `output-denied` even when the server
  then sends a result for it.
- `run-error` keeps `code` and `messageId` when known; approvals keep the server's `requestReason` and the
  tool call its `title`, so an approval card never asks the user to approve blind.
- Approvals only move forward: an answer counts only while an approval is requested, and a finished tool call never
  reopens. Nothing is ever approved without a `tool-approval-response` from the UI.
## Plain endpoints

`readStream(response, framing, { onText, onChunk?, onError? })` reads SSE, NDJSON or text. `onText` gets answer
text found by a heuristic, for endpoints with no protocol. Tool, reasoning and error events never reach it; an
error chunk calls `onError`, ends the stream, and `readStream` resolves with `{ error }`. The heuristic itself
(`extractChunkText`, `extractChunkError`) is in `@aikitstudio/agul-chat/text`, off the root export.

## Client

`createChatClient` does the requests and keeps the state. It has no UI and works with any of the protocols below.

```ts
import { createChatClient, localStorageHistory } from '@aikitstudio/agul-chat';

const chat = createChatClient({
  url: '/api/chat',
  protocol: 'ag-ui', // or 'ai-sdk', 'sse', 'ndjson', 'text', 'json'; unset = read from the response headers
  init: async () => ({ headers: { Authorization: `Bearer ${await token()}` } }),
  history: localStorageHistory('support-chat'),
});
chat.subscribe(() => render(chat.getState())); // fits useSyncExternalStore
await chat.send('Delete record 7');
chat.stop(); // the reply is marked stopped
await chat.respondApproval(approvalId, true); // AG-UI: resume run; AI SDK: answer inside the tool part
await chat.retry(); // after status 'error': the same request again
```

- Each protocol gets its own request body (`RunAgentInput` for AG-UI, `{ id, messages }` with UIMessage parts for
  the AI SDK, `{ message, messages: [{ role, content }] }` otherwise). Pass `body` for another shape.
- Every reply ends as finished, failed or stopped. A failed request shows the server's own message and the status
  code; a protocol stream that stops without its end event is reported as cut short, not as done.
- Set `protocol` for an AG-UI or AI SDK endpoint. Unset, the reply is still read by its headers, but the request
  is the plain body, which those servers do not take.
- Answers go to the server together, once no call of the latest reply still waits for one; one given while the
  reply still streams goes when it ends. Each answer shows `approval.sent` once the server has it, so a UI can
  say "will be sent when you answer the other request". An answer to an approval nobody asked for, a second
  answer, an answer after `expiresAt`, or one to an approval the server decided (`isAutomatic`) sends nothing.
- A new message abandons the old reply's open approvals, so an old card can never send an answer later.
- When a request fails before the server got it (an HTTP error, no connection), the user's answers stay answered
  and unsent, and `retry()` sends the same message or answers again.
- Stored history is never trusted for approvals: a tool call that was not finished when saved is loaded as an
  error (an approval as `expired`), so nothing can be approved or resent from storage. Storage that throws is
  ignored.

## React

`useAgulChat` from `@aikitstudio/agul-chat/react` is the client in a hook, still with no UI. React is an optional
peer: the root and `/text` entries never import it.

```tsx
import { useAgulChat } from '@aikitstudio/agul-chat/react';

function Chat() {
  const chat = useAgulChat({ url: '/api/chat', protocol: 'ai-sdk' });
  return <Messages messages={chat.messages} busy={chat.status !== 'ready' && chat.status !== 'error'} onSend={chat.send} onStop={chat.stop} />;
}
```

- The hook makes its client once. A new `url`, `init`, `body`, `fetch` or callback in a later render is used from the
  next request on; `history`, `threadId` and `createId` count only on the first render.
- Pass a client made with `createChatClient` to share one conversation between components.
- `send`, `stop`, `respondApproval`, `retry` and `reset` keep the same identity across renders.
- `loaded` is false until stored history has loaded (or failed to), so show a loading state instead of an empty
  chat. It stays false in a server render.
- A client the hook made is stopped when the component unmounts; a shared client keeps running.
- Keep one kind of input for the life of the component. Switching between options and a client throws; give the
  component a new `key` to start over.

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
- The interrupt's `message` (its human prompt) becomes the approval's `requestReason`, and its `expiresAt` the
  approval's `expiresAt`: pass `at: Date.now()` with the answer and a late one does not count. An interrupt for a
  tool call the UI never saw still shows, as a new tool part, so the agent never waits on an invisible question.
- One run is one reply: its reasoning, tool calls and text go into one assistant message (the first assistant
  message id seen, else `<runId>:reply`), whatever order they come in.
- `RUN_FINISHED` with a `cancelled` outcome is read as a stop (`run-abort`); `RUN_ERROR` keeps its `code`.
- Checked against `@ag-ui/core` 1.0.5: every test fixture is validated with its own schemas. It is a dev
  dependency only.

## AI SDK UI message stream

`createAiSdkDecoder({ messageId? })` reads the stream that the AI SDK's `toUIMessageStreamResponse()` sends
(SSE, header `x-vercel-ai-ui-message-stream: v1`). Feed it the parsed `data:` events the same way as AG-UI.

- Text, reasoning, tool input/output/errors, approval request and the server's record of an answer, `data-*`
  parts (by id; transient ones are not kept), sources and files are read. Preliminary tool outputs, steps,
  metadata and custom chunks are skipped.
- `abort` is read as a stop (`run-abort`), not a finished answer; `error` keeps the message id. A tool call's
  `title` and an approval's `reason` (as `requestReason`) are kept, and the tests check both against `ai` itself.
- An approval keeps `signature`, `descriptor` and `inputSchemaInput` as the server sent them, so the answer goes
  back signed and a server that checks signatures accepts it. `isAutomatic: true` means the server already
  decided: show the outcome, not Approve and Deny buttons.
- A stream whose `start` chunk has no `messageId` gets a random one, so it never merges into a stored message.
- Checked against `ai` 7.0.184: fixtures pass its `uiMessageChunkSchema`, and the tests replay the same chunks
  through its own `readUIMessageStream` and expect the same text and tool states. `ai` is a dev dependency only.

- The package imports only its own files (checked by `src/boundary.arch.test.ts`).

MIT
