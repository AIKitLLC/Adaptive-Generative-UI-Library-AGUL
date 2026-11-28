---
"@aikitstudio/agul-chat": minor
"@aikitstudio/agul-core": minor
"@aikitstudio/agul-react": minor
---

New package `@aikitstudio/agul-chat`: chat state with no UI and no runtime dependency. It has a message model and reducer (text, reasoning, tool calls, approvals), stream readers (SSE, NDJSON, text), AG-UI and AI SDK UI message stream adapters, `createChatClient` (requests, stop, approvals, retry, history) and the `useAgulChat` React hook on `@aikitstudio/agul-chat/react`. A pending approval expires when the user sends a new message or its `expiresAt` passes, so an old card can never run the call.

`@aikitstudio/agul-core`: `x-agul-stream` also takes `ag-ui` and `ai-sdk`; an AI SDK stream is detected from its declared response header.

`@aikitstudio/agul-react`: `ChatView` runs on the agul-chat client. For AG-UI and AI SDK agents it shows tool calls, reasoning and an approval card (Deny, Approve); a stopped reply says it may be cut short, and a failed one offers Retry. Colours follow the antd theme, including dark mode, and screen readers hear each reply once it ends. Fields the protocol fills stay out of Settings. Plain chat endpoints work as before.
