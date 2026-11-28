---
"@aikitstudio/agul-chat": minor
"@aikitstudio/agul-core": minor
"@aikitstudio/agul-react": minor
---

New package `@aikitstudio/agul-chat`: chat state with no UI and no runtime dependency. It has a message model and reducer (text, reasoning, tool calls, approvals), stream readers (SSE, NDJSON, text), AG-UI and AI SDK UI message stream adapters, `createChatClient` (requests, stop, approvals, history) and the `useAgulChat` React hook on `@aikitstudio/agul-chat/react`.

`@aikitstudio/agul-core`: `x-agul-stream` also takes `ag-ui` and `ai-sdk`; an AI SDK stream is detected from its declared response header.

`@aikitstudio/agul-react`: `ChatView` runs on the agul-chat client. For AG-UI and AI SDK agents it shows tool calls, reasoning and an approval card (Approve, Deny); a stopped reply says it may be cut short. Fields the protocol fills stay out of Settings. Plain chat endpoints work as before.
