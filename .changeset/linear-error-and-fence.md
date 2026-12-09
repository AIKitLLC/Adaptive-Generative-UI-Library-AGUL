---
'@aikitstudio/agul-core': patch
'@aikitstudio/agul-react': patch
---

Why: two more regexes backtracked on text AGUL doesn't control. An error body full of `<` from a server froze the error message for about 4 s on 100k characters, and a model reply with an open code fence and a long run of spaces froze `parseDecisionResponse` for over a second. Both now run in linear time and give the same results as before (fuzz-checked against the old regexes).
