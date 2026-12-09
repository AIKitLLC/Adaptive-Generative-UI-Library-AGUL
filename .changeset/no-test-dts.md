---
'@aikitstudio/agul-react': patch
---

Why: the built package contained type files for six `*.test.tsx` test files (for example `dist/assistant-ui/AgulAssistantForm.test.d.ts`). They are noise in the package and in editor auto-imports. Test files are no longer emitted.
