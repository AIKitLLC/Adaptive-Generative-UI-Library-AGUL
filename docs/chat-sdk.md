# Chat SDK: `@aikitstudio/agul-chat`

Why: products that embed an agent (AI Kit Studio agents in other products, a customer site, a page AGUL
generates) need the same chat state whatever the backend streams. AGUL's `ChatView` is one UI on top of it,
not the only one.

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
  After a normal finish it stays answerable, because AG-UI asks at the end of a run.
- AG-UI and the AI SDK stream must be declared (`x-agul-stream`) or, for the AI SDK, detected from its
  response header. AG-UI over SSE looks like any other SSE.

## Open

- **Transport:** every turn is one HTTP request with a streamed reply. WebSocket (for example a Cloudflare agent
  over `agents`) is not built; the client only needs a `fetch`, so a WebSocket adapter can come later
  without changing the model.
- Not shown yet in `ChatView`: `data-*` parts, sources and files (they are in the state).
- `ActionView` still reads AG-UI and AI SDK streams as text only.
