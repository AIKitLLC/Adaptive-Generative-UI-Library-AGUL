---
'@aikitstudio/agul-react': minor
---

Why: A2UI 1.0, the declarative agent-to-UI standard that CopilotKit and other hosts render, just went stable. Its basic catalog has single inputs (`TextField`, `CheckBox`...) but no "whole form from a schema", so an agent had to lay out, bind and wire every field of a CRUD form. AGUL's schema-to-form is that missing piece.

New entry point `@aikitstudio/agul-react/a2ui`:

- `AgulForm`, an A2UI 1.0 component: `schema` (JSON Schema, cleaned with `cleanFormSchema`), `value` (data binding the form starts from and writes back to), `action` (fired on submit; bind its context to the same path to get the values), optional `title`, `description`, `submitLabel`, `weight`. Drawn with AGUL's form renderer inside an error boundary, with a double-submit guard. Bad input shows an alert and is reported once on the surface as `VALIDATION_FAILED`.
- `createAgulCatalog({ id, base, components, functions })` to use `AgulForm` alone (`AGUL_CATALOG_ID`) or next to the basic catalog, `agulFormDefinition()` for the agent's prompt, plus `AgulFormApi`, `readAgulFormProps` and `submitAgulForm` for custom hosts.
- `@a2ui/react` and `@a2ui/web_core` `^0.17` and `zod` (`^3.25.76 || ^4`, for `zod/v3`) are optional peer dependencies, needed only for this entry point.

Known risk: `@a2ui/*` 0.17 depend on zod 3, which has advisory GHSA-mrhx-c7xc-m3w5 (memory use on oversized constrained collections) with no zod 3 fix. Every A2UI host already carries it through `@a2ui/*`. AGUL ships no zod and bundles no A2UI code (they are optional peers; zod 3 is only a dev dependency, to match the A2UI types), and its own schema adds no size-capped checks, so it does not widen that exposure.
