# Chat threads demo: several conversations, forms inside them

Why: real agent apps are chats with many conversations going at once, not one screen per request. This demo
shows that AGUL fits there: the agent answers in a thread with either text or a form, AGUL draws the form
inside the message, and the confirmed result comes back as the agent's next message in the same thread.

![Chat threads demo](../../../../docs/media/genui-chat-threads.png)

What you can try in `chat.html`:

- **Several threads:** three conversations are already going (sick day, dinner with Priya, time off). Switch
  between them; each keeps its messages, its half-filled form and its unsent draft.
- **Replies in the background:** start a new chat, send a prompt, open another thread. The reply lands in the
  first thread with an unread badge, and that thread moves to the top of the list.
- **Forms in the chat:** host widgets (sick day, dinner) and a plain AGUL form (time off: dates, a select, a
  switch, text). Nothing is sent until you press the form's button.
- **Easy to read:** a confirmed form folds to one line with a Done tag and opens again on Show; the result is a
  short reply with one line per thing done or skipped.

Everything is mocked: the agent is keyword rules (`agent.ts`) and the apps answer from `../genui/mock-fetch.ts`.

## Design choice

| Option | Reuse by other hosts | Size / risk | API to commit to now |
| --- | --- | --- | --- |
| 1. Thread store + chat shell inside AGUL (`ChatView` grows threads and inline forms) | High | Large; needs a message protocol | Big |
| 2. **Demo shell, plus two small AGUL hooks (chosen)** | Medium: the hooks are generic | Small | `ActionView.onResult`, field labels from `title` |
| 3. Demo only, no library change | None | Smallest | None, but the form result can't reach the thread |

Picked 2. Why: every chat app already has its own thread store, so AGUL should not own one yet. What a host
cannot do without AGUL is learn that a form inside a message was confirmed (`onResult`) and show the agent's own
field wording (`title`). Option 1 stays open once a real host asks for it.

## Files

- `threads.ts`: threads as data and one reducer (titles, unread counts, order, drafts, confirmed forms).
- `agent.ts`: the mock agent and the three starting threads.
- `ThreadList.tsx`, `ThreadView.tsx`, `MessageItem.tsx`, `Composer.tsx`: the chat UI.
- `FormMessage.tsx`: one form inside a message, folding once confirmed.

```bash
npm run build && npm run dev -w @aikitstudio/agul-demo   # then open /chat.html
node scripts/build-genui-preview.mjs "" chat             # one self-contained HTML file
```
