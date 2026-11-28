# Chat SDK: `@aikitstudio/agul-chat`

Why: products that embed an agent (AI Kit Studio agents in other products, a customer site, a page AGUL
generates) need the same chat state whatever the backend streams. AGUL's `ChatView` is one UI on top of it,
not the only one.

## Quick start

React, with your own UI (`npm i @aikitstudio/agul-chat`; React is an optional peer):

```tsx
import { useAgulChat } from '@aikitstudio/agul-chat/react';
import { messageText } from '@aikitstudio/agul-chat';

export function Chat() {
  const chat = useAgulChat({ url: '/api/chat', protocol: 'ai-sdk' });
  const busy = chat.status === 'submitted' || chat.status === 'streaming';
  return (
    <div>
      {chat.messages.map((message) => (
        <div key={message.id}>
          <p>{message.role}: {messageText(message)}</p>
          {message.parts.map((part) =>
            part.type === 'tool' && part.state === 'approval-requested' && part.approval && !part.approval.isAutomatic ? (
              <p key={part.toolCallId}>
                {part.approval.requestReason ?? `Run ${part.toolName}?`}
                <button onClick={() => void chat.respondApproval(part.approval!.id, false)}>Deny</button>
                <button onClick={() => void chat.respondApproval(part.approval!.id, true)}>Approve</button>
              </p>
            ) : null,
          )}
        </div>
      ))}
      {chat.status === 'error' && <button onClick={() => void chat.retry()}>Retry</button>}
      <button onClick={busy ? chat.stop : () => void chat.send('Hello')}>{busy ? 'Stop' : 'Send'}</button>
    </div>
  );
}
```

Plain JavaScript, any framework:

```ts
import { createChatClient, messageText } from '@aikitstudio/agul-chat';

const client = createChatClient({ url: '/api/agent', protocol: 'ag-ui' });
client.subscribe(() => {
  const { messages, status } = client.getState();
  console.log(status, messages.map(messageText));
});
await client.send('Delete record 7');
```

With AGUL, a chat operation in the spec renders as `ChatView` with no code. The demo's **Agent Chat** sample
(`apps/demo/public/examples/agent-chat.json`) has one AG-UI and one AI SDK agent that ask before a delete.

## Layers

| Layer | Where | What |
| --- | --- | --- |
| Model and reducer | `agul-chat` root | Messages with AI SDK-shaped parts (text, reasoning, tool, data), status `submitted / streaming / ready / error`, approvals that only move forward |
| Readers | `agul-chat` root, `/text` | SSE, NDJSON and text framing; the plain-endpoint text heuristic is on `/text` |
| Adapters | `agul-chat` root | AG-UI events (checked against `@ag-ui/core` 1.0.5) and the AI SDK UI message stream (checked against `ai` 7.0.184) |
| Client | `agul-chat` root | `createChatClient`: one request per turn, stop, approval answers, protocol bodies, stored history |
| React hook | `agul-chat/react` | `useAgulChat`, no UI; React is an optional peer |
| UI | `agul-react` | `ChatView` with tool cards and approval cards, on antd |

## Decisions

- Nothing is approved without a press in the UI. An answer counts only while its approval is requested; stored
  history never brings an approval back.
- After a failed or stopped run, that turn's open tool calls end as errors and a pending approval expires.
  After a normal finish a pending approval stays answerable, because AG-UI asks at the end of a run, but only
  until the user sends a new message or the server's `expiresAt` passes. Then it expires as "not run", and an
  answer to it is ignored, so an old card can never send the call.
- An answer given while the reply is still streaming is held and sent when the reply ends. Answers the server
  decides itself (`isAutomatic`) cannot be given from the UI. After a failed request, `retry()` sends the same
  message and any answers that never reached the server.
- AG-UI and the AI SDK stream must be declared (`x-agul-stream`) or, for the AI SDK, detected from its
  response header. AG-UI over SSE looks like any other SSE.

## Open

- **Transport:** every turn is one HTTP request with a streamed reply. WebSocket (for example a Cloudflare agent
  over `agents`) is not built; the client only needs a `fetch`, so a WebSocket adapter can come later
  without changing the model.
- Not shown yet in `ChatView`: `data-*` parts, sources and files (they are in the state).
- `ChatView` gaps still open after the UX review: replies render as plain text, not markdown; Deny takes no
  reason, though AG-UI resume payloads and the AI SDK can carry one; the empty state shows the operation's
  summary and description but no example prompts to tap; approval buttons are 32 px, under a 44 px touch target.
- The e2e suite (`e2e/agent-chat.spec.ts`) has not been run against these changes yet: the same flows run in a
  DOM test of the whole demo app (`apps/demo/src/agent-chat.dom.test.tsx`).
- `ActionView` still reads AG-UI and AI SDK streams as text only.
