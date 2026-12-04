---
'@aikitstudio/agul-react': minor
---

Why: a chat host needs to know when a form inside a message was confirmed, so it can post the follow-up in the
same thread. `ActionView` takes `onResult(outcome)`, called once a run succeeds; `ActionOutcome` is exported.
