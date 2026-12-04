---
'@aikitstudio/agul-react': patch
---

Why: forms an agent sends in chat showed field keys ("From", "Kind") instead of the agent's wording. Form fields now
use the schema's `title` as the label when it has one, and fall back to the humanized key.
