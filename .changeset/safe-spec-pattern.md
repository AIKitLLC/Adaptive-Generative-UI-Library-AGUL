---
'@aikitstudio/agul-core': minor
'@aikitstudio/agul-react': patch
---

Forms no longer freeze on a slow `pattern` in an API spec. A spec's `pattern` is now checked in the browser only when its shape has a bounded worst case (no backreferences or lookarounds, and a repeated group must match one fixed shape), and only on values short enough to stay fast. Other patterns, and longer values, are left to the server. This means some common shapes, such as a dotted name `^[a-z]+(\.[a-z]+)*$`, patterns with `\b`, and email-style patterns on values past a few dozen characters, are no longer checked in the browser. A non-string value is not tested, since JSON Schema `pattern` applies only to strings. New in core: `compileSafePattern` and `passesSafePattern`.
