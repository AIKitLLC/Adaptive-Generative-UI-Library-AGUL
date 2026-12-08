# Taste rubric for AGUL chat

Why: an embedded agent chat speaks and acts for the person using it. When the UI hides what the agent is
doing, mixes its thinking into the answer, or lets someone approve a step they cannot see, people stop
trusting the product, and trust is the whole product for an agent. "Looks fine in the demo" is not a test.
This rubric turns taste into checks a reviewer (human or agent) can repeat on every chat PR, so quality goes
up on purpose and does not depend on who reviews.

It covers `@aikitstudio/agul-chat` (headless state, transports) and every UI built on it
(`ChatView` in `@aikitstudio/agul-react`, hosts such as AI Kit Studio).

## How to score

Each criterion has a WHY (the user problem and the cost of ignoring it), then a 0-3 scale.

| Score | Meaning |
|-------|---------|
| 0 | Missing or broken: it stops or misleads someone. |
| 1 | Present, but slows or confuses. |
| 2 | Works; rough edges a careful user notices. |
| 3 | Effortless, and checked (keyboard, screen reader, 390 px, dark theme). |
| n/a | The PR does not touch this area. |

Headless PRs (model, reducer, transports) are scored on one question per criterion: **does the state carry
what a UI needs to reach 3?** A reducer that cannot tell "stopped" from "finished" caps every UI on top at 1
for T2, so it scores 1.

Severity in review comments:

- **BLOCK**: any 0 on T3 or T5, or a PR that makes a shipped screen worse.
- **Should**: a score of 1, or a 0 on any other criterion.
- **Nit**: 2 to 3, or a matter of taste (say it is taste).

Each review comment starts with the WHY (what the user sees and what it costs), then the fix.

## Criteria

### T1. Run status: heard, thinking, writing, done

Why: after Send, silence reads as "it did not work", and people send twice or leave. Feedback must come
within 1 s, and a wait near 10 s needs progress and a way out (NN/g response time limits; heuristic 1,
visibility of system status).

- 0: no change between Send and the first token.
- 1: one generic spinner for every phase.
- 2: distinct "waiting for reply" (sent, no token yet) and "writing" states.
- 3: plus a calm long-wait message after about 10 s, and tool or reasoning progress shown as its own state.

Headless needs: a status that separates submitted (no token yet) from streaming, ready and error.

### T2. Stop and partial replies

Why: people stop a reply that went the wrong way. If Stop wipes the text, or leaves it looking finished,
they lose work or trust a half answer (heuristic 3, user control and freedom).

- 0: no Stop, or Stop leaves an empty or broken bubble.
- 1: Stop works, but the partial reply looks complete.
- 2: the partial reply is kept and marked "Stopped".
- 3: plus Retry, Esc stops from the keyboard, and open tool calls show as cancelled, not still running.

Headless needs: an explicit "stopped by user" end of a run, and open parts closed when a run ends.

### T3. Errors mid-stream and retry

Why: networks and models fail mid-reply. An error that shows as normal text, or that drops silently,
makes people act on a broken answer (heuristic 9; WCAG 2.2 SC 3.3.1 Error Identification).

- 0: the error is dropped, or shown as if it were the answer.
- 1: a generic error away from the message that failed.
- 2: the error sits at the failed message, partial text kept, says what happened in plain words.
- 3: plus Retry with the same input, and copy that depends on the cause (sign in again, wait, try later).

Headless needs: error tied to a message or run, open parts closed, an error code or retryable flag when the
backend sends one.

### T4. Tool calls: who is doing what

Why: an agent that acts without showing it feels like a black box; raw JSON feels like a crash. People need
to see, in their own words, what the agent is doing and what came back (heuristics 1 and 2).

- 0: tool calls invisible, or their raw arguments leak into the answer text.
- 1: shown as raw JSON or internal tool names only.
- 2: a human label, a short summary of inputs, running / done / failed states.
- 3: plus expandable details, results linked to the step, failures that say what to do next.

Headless needs: tool name, streamed and final input, output, error text, a title when the backend gives one.

### T5. Approvals: safe and unambiguous (safety gate)

Why: an approval is the user saying "yes, act in my name". If the card does not show exactly what will
happen, or still accepts a click after the run died, the user approves something they did not mean
(heuristic 5, error prevention). A 0 here always blocks.

- 0: approval possible without seeing the action and its inputs, or a stale approval can still be sent.
- 1: action shown, but no reason or risk, or Approve and Deny look alike.
- 2: action, inputs and the server's reason shown; Deny is as easy as Approve; one click only (no double send).
- 3: plus destructive steps styled as such, a deny reason field, and a clear record after the answer
  ("Approved by you", "Denied").

Headless needs: approval reason and title from the server, approvals only while the run is live, answers
that move forward only.

### T6. Message structure and markdown

Why: long answers are read by scanning. Text that jumps while streaming, or thinking mixed into the answer,
makes the answer hard to read and hard to trust (heuristic 8).

- 0: reasoning, tool arguments or tool output appear inside the answer text.
- 1: plain text only, or markdown that reflows badly while streaming.
- 2: markdown renders, code blocks have Copy, reasoning is separate and collapsed.
- 3: plus no layout jump while streaming, and lists, tables and links readable at 390 px.

Headless needs: separate parts for text, reasoning, tool and data, in stream order.

### T7. Perceived speed

Why: chat feels fast when the user's own message appears at once and the view never yanks them away while
they read (NN/g 0.1 s limit for direct manipulation).

- 0: the user's message appears only after the server answers.
- 1: shown at once, but the view jumps to the bottom while the user reads older messages.
- 2: optimistic user message; auto-scroll only when already at the bottom.
- 3: plus a "new messages" jump button, and no flicker when the reply starts.

### T8. Empty, loading and first-run states

Why: an empty chat box gives no clue what the agent can do, so people guess or give up (heuristics 6 and 10).

- 0: blank area.
- 1: generic "Start the conversation".
- 2: says what this agent is for, from the spec summary.
- 3: plus 2 to 4 example prompts, and required settings asked for before the first send.

### T9. Accessibility

Why: a screen reader user must hear the reply without it reading every token, and a keyboard user must
send, stop and approve without a mouse. Fixing this late is expensive.

Measures (WCAG 2.2, W3C Recommendation 12 December 2024):

- message list is a log region; the finished reply (not each token) is announced politely
  (SC 4.1.3 Status Messages, AA);
- every action works from the keyboard (SC 2.1.1, A), focus is visible (SC 2.4.7, AA) and not hidden by the
  sticky composer (SC 2.4.11, AA); focus returns to the input after Send and Stop;
- text contrast at least 4.5:1, icons and control edges at least 3:1 (SC 1.4.3, 1.4.11, AA);
- targets at least 24 by 24 CSS px (SC 2.5.8, AA); aim for 44 px on touch;
- typing indicators and motion respect reduced motion (SC 2.2.2, A, for anything moving over 5 s;
  SC 2.3.3, AAA, as good practice);
- icon-only buttons and avatars have names (SC 4.1.2 Name, Role, Value).

Scale: 0 = several fail; 1 = one A or AA failure; 2 = all pass on inspection; 3 = all pass with a real screen
reader and keyboard-only run.

### T10. Microcopy

Why: words are the interface of a chat. Vague errors and changing names make people unsure what happened
(heuristic 4, consistency and standards).

- 0: "Something went wrong", raw exceptions, or stack traces.
- 1: correct but technical or inconsistent (Stop here, Cancel there).
- 2: verbs on buttons, errors say what happened and how to fix it, one name per thing.
- 3: plus calm tone under failure, and words ready for translation (no idioms, room for longer text).

### T11. Design tokens and themes

Why: hard-coded colours break dark mode and the host's brand; AGUL is embedded in other products, so it
must look like them, not like a demo.

- 0: hard-coded colours that fail contrast in one theme.
- 1: hard-coded colours that happen to pass.
- 2: theme tokens (`theme.useToken()` in antd) for colour, radius and spacing.
- 3: plus checked in light and dark, and a host can restyle without overriding internals.

### T12. Mobile (390 px)

Why: embedded chats are opened on phones. A composer under the keyboard or bubbles that scroll sideways
make the chat unusable there.

- 0: horizontal scroll, or the input is hidden by the on-screen keyboard.
- 1: usable but cramped (tiny targets, bubbles too narrow to read).
- 2: no sideways scroll, composer stays visible, targets 44 px.
- 3: plus long code and tables scroll inside their block, and approvals fit without zooming.

## Review routine

1. Read the diff and the PR's Why.
2. Score every touched criterion; write n/a for the rest.
3. For UI PRs: run the demo locally (no CI), look at 1280 px and 390 px, light and dark, keyboard only; take
   screenshots. Measure contrast and sizes on the page, do not guess from a picture.
4. Comment on the PR with a table (criterion, score, one line), then BLOCK / Should / Nit items, each WHY
   first. Record the head SHA reviewed. A new push needs a new look.

## Sources

- W3C, Web Content Accessibility Guidelines (WCAG) 2.2, Recommendation 12 December 2024:
  https://www.w3.org/TR/WCAG22/ and https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html
- Jakob Nielsen, NN/g, 10 Usability Heuristics for User Interface Design (1994, last reviewed 30 Jan 2024):
  https://www.nngroup.com/articles/ten-usability-heuristics/
- Jakob Nielsen, NN/g, Response Times: The 3 Important Limits (1993, web update 2014):
  https://www.nngroup.com/articles/response-times-3-important-limits/
- Protocol shapes checked from the published type files: `ai` 7.0.184 (`ChatStatus` is
  `submitted | streaming | ready | error`; `tool-approval-request` carries `reason`), `@ag-ui/core` 1.0.5
  (`TOOL_CALL_ARGS` and `REASONING_MESSAGE_CONTENT` carry `delta`; `RUN_ERROR` carries `message`, `code`).
