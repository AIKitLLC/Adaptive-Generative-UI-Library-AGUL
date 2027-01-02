/**
 * Reusable MCP Prompts encoding AGUL's Agentic DX workflows for ADE clients.
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { AGUL_PRINCIPLES_HASH, AGUL_PRINCIPLES_VERSION } from './principles.js';

export function registerAgulPrompts(server: McpServer): void {
  server.registerPrompt(
    'generate-admin-from-openapi',
    {
      title: 'Generate Admin UI from OpenAPI',
      description: 'End-to-end 2-pass AGUL workflow: validate OpenAPI, review operation summaries, then emit routes, decisions, and React embed code.',
      argsSchema: z.object({
        baseUrl: z.string().optional().describe('Optional API base URL override'),
        preferZeroAntd: z.string().optional().describe('Set "true" to prefer @aikitstudio/agul-react/primitives where applicable'),
      }),
    },
    ({ baseUrl, preferZeroAntd }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Follow AGUL Core Principles v${AGUL_PRINCIPLES_VERSION} (sha256:${AGUL_PRINCIPLES_HASH.slice(0, 12)}).`,
              '1. Call `agul_validate_spec` first to inspect operations, resources, and any warnings without bloating context (enforces a 4 MiB UTF-8 byte cap).',
              '2. Call `generate_ui_from_openapi` with `includeOperationSummaries: true` (use `fields` / `limit` on large specs).',
              '3. Review heuristic classifications and re-invoke `generate_ui_from_openapi` with explicit `decisions` for any action/chat/hidden overrides.',
              baseUrl ? `4. Override API baseUrl with "${baseUrl}".` : '4. Confirm baseUrl from the OpenAPI servers array.',
              preferZeroAntd === 'true'
                ? '5. For standalone cards/widgets outside full CRUD, use `@aikitstudio/agul-react/primitives` (0 B antd; 16.86 KB gz standalone MarkdownContent, 23.02 KB gz full suite).'
                : '5. Emit the verified `<AGULRenderer />` React embed snippet and verify zero unsafe DOM sinks.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'audit-ui-a11y-sec',
    {
      title: 'Audit AGUL UI Accessibility & Security',
      description: '7-AXIS security & accessibility audit checklist for generated AGUL views, custom widgets, and streaming chat surfaces.',
      argsSchema: z.object({
        targetPath: z.string().optional().describe('Component or package path to audit (default: packages/react/src)'),
      }),
    },
    ({ targetPath = 'packages/react/src' }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Run a strict 7-AXIS Security & Accessibility audit on \`${targetPath}\` (principles v${AGUL_PRINCIPLES_VERSION}):`,
              '- SEC: Verify 0 occurrences of `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval`, or `new Function`.',
              '- SEC: Verify every user/LLM URL passes `sanitizeUrl` (blocking javascript:, data:, vbscript:, entity/BiDi/control-char obfuscation).',
              '- A11Y: Verify semantic landmarks (`<section aria-labelledby>`, `<dl>/<dt>/<dd>` for static `InfoCard`), accessible names on icon-only buttons/inputs, `role="meter"` / `role="progressbar"`, and keyboard navigation.',
              '- PERF/ARCH: Verify `@aikitstudio/agul-react/primitives` stays 0 B `antd` (verified via `primitives.no-antd.test.ts`) and `ChatView` pulls 0 B analytics/codec code.',
              '- SKY/SSOT: Report only real command outputs and exact file:line citations.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'benchmark-10m-stream',
    {
      title: 'Benchmark 10M-Token Stream & Mutation Gates',
      description: 'Reproducible protocol for verifying AGUL streaming throughput, bounded WASM memory (<= 192 KiB), compression ratios, and alien-pit mutation gates.',
      argsSchema: z.object({
        baselineRef: z.string().optional().describe('Git ref or commit SHA to compare against (default: main)'),
      }),
    },
    ({ baselineRef = 'main' }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Run AGUL reproducible Before (${baselineRef}) vs After verification:`,
              '1. Read `agul://benchmarks/30-axis` for canonical Brutal Red-Team 30-axis baseline targets.',
              '2. Verify zero-import WASM pin: `npm --workspace=@aikitstudio/agul-markdown run verify:wasm` (6,641 B raw / 2,952 B gz, 0 imports, <= 192 KiB linear memory).',
              '3. Run `alien-pit` mutation gates: `npm --workspace=@aikitstudio/agul-markdown run test:mutation` (>= 95% standard, disclose suppressed count) and `npm --workspace=@aikitstudio/agul-desktop run test:mutation` (>= 95% standard, disclose suppressed count).',
              '4. Measure multi-sample (n >= 3) Before vs After speed, heap delta, and esbuild min+gz bundle sizes; separate Work vs Physical counters and fail closed on any regression.',
            ].join('\n'),
          },
        },
      ],
    }),
  );
}
