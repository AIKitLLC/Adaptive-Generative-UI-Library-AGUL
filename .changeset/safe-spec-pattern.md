---
'@aikitstudio/agul-core': minor
'@aikitstudio/agul-react': patch
---

Forms no longer freeze on a slow `pattern` in an API spec. A spec's `pattern` is now checked in the browser only when its shape has a bounded worst case (no backreferences or lookarounds, and a repeated group must match one fixed shape), and only on values short enough to stay fast. Other patterns, and longer values, are left to the server. New in core: `compileSafePattern` and `passesSafePattern`.
