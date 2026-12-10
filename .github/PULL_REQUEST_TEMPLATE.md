## Summary
<!-- What does this PR do? -->

## Before / After (required)
<!--
AGUL is a UI library: reviewers and users need to see a change, not only read it, and green tests do not prove the UI is right.
Add a screenshot (or short GIF) of the same screen before and after the change:

| Before | After |
|---|---|
| ![before](url) | ![after](url) |

A new screen has no "before": write "Before: n/a (new screen)".
No local browser? Use `node scripts/preview-media.mjs page <name>` and `shots <pr> <png>...` (see CONTRIBUTING, "Screenshots without a local browser"). Adapter changes: use `integrations.html`, plus `?answered`.
If the PR changes no UI, write "No UI change" and say why in one line (for example: build config only, or a timing fix where the screen looks the same, with numbers). A PR that touches packages/react, packages/chat, apps/demo or site/ is expected to show screenshots; the reviewer checks any "No UI change" claim against the diff. Never leave this section empty.
-->

## Related Issue
Closes #

## Type
- [ ] feat
- [ ] fix
- [ ] chore (infra/CI)
- [ ] docs

## Checklist
- [ ] `npm run build` passes locally
- [ ] `npm run test` passes locally
- [ ] `npm run typecheck` passes locally
- [ ] `npm run lint` passes locally
- [ ] Updated AGENTS.md or README if public API changed
- [ ] Before/After screenshots added, or "No UI change" with the reason

## Ship-Validate
<!-- If this ships a pattern, what will iter N+1 validate? -->

## Test plan
- [ ] 
