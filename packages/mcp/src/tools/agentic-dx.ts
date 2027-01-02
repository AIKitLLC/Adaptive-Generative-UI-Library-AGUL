/**
 * Agentic DX v2 MCP tools (`agul_get_started`, `agul_list_packages`, `agul_validate_spec`, `agul_plan_info_card`).
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { heuristicDecisions, parseOpenAPI, planUi, readInfoCard } from '@aikitstudio/agul-core';
import { z } from 'zod';
import {
  AGUL_CORE_PRINCIPLES,
  AGUL_PACKAGE_CATALOG,
  AGUL_PRINCIPLES_HASH,
  AGUL_PRINCIPLES_VERSION,
  AGUL_SERVER_VERSION,
  AGUL_VERIFIED_METRICS,
} from '../principles.js';
import { applyLimit, projectFields, stripUndefined, toInstructiveError } from './errors.js';

function jsonResult(payload: Record<string, unknown>) {
  const cleaned = stripUndefined(payload);
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(cleaned, null, 2) }],
    structuredContent: cleaned,
  };
}

export function registerAgulGetStarted(server: McpServer): void {
  server.registerTool(
    'agul_get_started',
    {
      title: 'AGUL Get Started & Core Principles',
      description:
        'Single-call onboarding for coding agents: returns AGUL Core Principles (#8033 SSOT with SHA-256 hash), 1-command install matrix, package guide, security invariants, and verified benchmark telemetry.',
      inputSchema: z.object({
        topic: z
          .enum(['overview', 'principles', 'packages', 'install', 'benchmarks', 'security'])
          .optional()
          .describe('Focused onboarding slice (default: overview)'),
      }),
    },
    async ({ topic = 'overview' }) => {
      const base = {
        serverVersion: AGUL_SERVER_VERSION,
        principlesVersion: AGUL_PRINCIPLES_VERSION,
        principlesHash: AGUL_PRINCIPLES_HASH,
        topic,
      };

      if (topic === 'principles') {
        return jsonResult({ ...base, principles: AGUL_CORE_PRINCIPLES });
      }
      if (topic === 'packages') {
        return jsonResult({ ...base, totalPackages: AGUL_PACKAGE_CATALOG.length, packages: AGUL_PACKAGE_CATALOG });
      }
      if (topic === 'install') {
        return jsonResult({
          ...base,
          mcpStdio: { command: 'npx', args: ['-y', '@aikitstudio/agul-mcp'] },
          mcpHttp: 'npx -y @aikitstudio/agul-mcp --http --port 3333',
          packages: {
            fullAdminUi: 'npm install @aikitstudio/agul-react antd @ant-design/icons axios dayjs swr react-router-dom',
            zeroAntdPrimitives: 'npm install @aikitstudio/agul-react # import from "@aikitstudio/agul-react/primitives" (3.08 KB gz, 0 B antd)',
            headlessChat: 'npm install @aikitstudio/agul-chat @aikitstudio/agul-markdown # 0 runtime deps',
            codecOnly: 'npm install @aikitstudio/agul-codec # 0 runtime deps (LZ4, RULZ Zstd, CRC32C, F1 tiles)',
          },
        });
      }
      if (topic === 'benchmarks') {
        return jsonResult({ ...base, metrics: AGUL_VERIFIED_METRICS });
      }
      if (topic === 'security') {
        return jsonResult({
          ...base,
          invariants: [
            '0 unsafe DOM sinks (zero innerHTML / dangerouslySetInnerHTML / rehype-raw)',
            'Strict URL scheme allowlist rejecting javascript:, data:, vbscript:, entity/BiDi/control-char obfuscation',
            'Zero-import SHA-256-pinned Alien SWAR WASM scanner (6,659 B, permanent 192 KiB linear memory cap)',
            'Fail-closed CRC32C integrity + zip-bomb maxDecompressedBytes guards across AGUC, RULZ, and RULB1',
            'Loopback-only HTTP MCP transport with strict Host header validation',
          ],
        });
      }

      return jsonResult({
        ...base,
        principles: AGUL_CORE_PRINCIPLES,
        zeroDepPackageCount: AGUL_PACKAGE_CATALOG.filter((p) => p.externalRuntimeDeps === 0).length,
        totalPackageCount: AGUL_PACKAGE_CATALOG.length,
        recommendedTools: [
          'agul_list_packages',
          'agul_validate_spec',
          'generate_ui_from_openapi',
          'generate_ui_from_json_schema',
          'agul_plan_info_card',
        ],
        resources: [
          'agul://principles/core',
          'agul://llms.txt',
          'agul://llms-full.txt',
          'agul://benchmarks/30-axis',
          'agul://docs/quickstart',
          'ui://agul/view.html',
        ],
        metrics: AGUL_VERIFIED_METRICS,
      });
    },
  );
}

export function registerAgulListPackages(server: McpServer): void {
  server.registerTool(
    'agul_list_packages',
    {
      title: 'List AGUL Packages',
      description:
        'List all publishable AGUL packages with dependency counts, gzip sizes, and subpath exports. Supports `filter`, `fields`, and `limit` for low-token agent queries.',
      inputSchema: z.object({
        filter: z
          .enum(['all', 'zero-dep', 'ui', 'mcp'])
          .optional()
          .describe('Filter packages by dependency tier (default: all)'),
        fields: z
          .array(z.string())
          .optional()
          .describe('Optional subset of package fields to return (e.g. ["name", "gzipKb", "subpaths"])'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of packages to return'),
      }),
    },
    async ({ filter = 'all', fields, limit }) => {
      const filtered =
        filter === 'all'
          ? AGUL_PACKAGE_CATALOG
          : AGUL_PACKAGE_CATALOG.filter((pkg) => pkg.category === filter);
      const sliced = applyLimit(filtered, limit);
      const packages = fields?.length
        ? sliced.map((pkg) => projectFields(pkg as unknown as Record<string, unknown>, fields))
        : sliced;
      return jsonResult({
        filter,
        total: filtered.length,
        returned: packages.length,
        packages,
      });
    },
  );
}

export function registerAgulValidateSpec(server: McpServer): void {
  server.registerTool(
    'agul_validate_spec',
    {
      title: 'Validate OpenAPI Spec (Dry-Run)',
      description:
        'Fast dry-run validator and resource/page planner for OpenAPI 3 / Swagger 2 specs without emitting full React embed payloads. Returns instructive errors on malformed specs.',
      inputSchema: z.object({
        spec: z.record(z.string(), z.unknown()).describe('OpenAPI 3.0 or Swagger 2.0 specification object'),
        limit: z.number().int().min(1).max(200).optional().describe('Cap returned resource/page summary entries'),
      }),
    },
    async ({ spec, limit }) => {
      if (!spec || typeof spec !== 'object' || (!('openapi' in spec) && !('swagger' in spec))) {
        return toInstructiveError(
          'INVALID_OPENAPI_SPEC',
          'Specification object is missing required `openapi` (3.x) or `swagger` (2.0) version field.',
          'Provide a parsed OpenAPI 3.0+ or Swagger 2.0 JSON object with `openapi`/`swagger`, `info`, and `paths`.',
          {
            spec: {
              openapi: '3.0.0',
              info: { title: 'Pets', version: '1.0.0' },
              paths: { '/pets': { get: { operationId: 'listPets', responses: { '200': { description: 'OK' } } } } },
            },
          },
        );
      }

      try {
        const parsed = await parseOpenAPI(spec);
        const decided = heuristicDecisions(parsed);
        const plan = planUi(parsed, decided);
        const warnings: string[] = [];
        if (!parsed.baseUrl) {
          warnings.push('No server URL found in spec; pass `baseUrl` explicitly when rendering <AGULRenderer />.');
        }
        if (parsed.endpoints.length === 0) {
          warnings.push('Spec contains 0 operations under `paths`.');
        }
        const resources = applyLimit(
          plan.resources.map((r) => ({
            key: r.key,
            label: r.label,
            fields: Object.keys(r.recordSchema?.properties ?? {}),
          })),
          limit,
        );
        const pages = applyLimit(
          plan.pages.map((p) => ({
            operationId: p.operationId,
            kind: p.kind,
            path: p.path,
            method: p.method,
          })),
          limit,
        );

        return jsonResult({
          valid: true,
          title: parsed.title,
          version: parsed.version,
          baseUrl: parsed.baseUrl,
          operationCount: parsed.endpoints.length,
          resourceCount: plan.resources.length,
          pageCount: plan.pages.length,
          warnings,
          resources,
          pages,
        });
      } catch (err) {
        return toInstructiveError(
          'OPENAPI_PARSE_ERROR',
          err instanceof Error ? err.message : 'Failed to parse OpenAPI specification.',
          'Verify `paths` entries contain valid HTTP method objects and well-formed JSON Schema `$ref` pointers.',
          {
            spec: {
              openapi: '3.0.0',
              info: { title: 'Example', version: '1.0.0' },
              paths: { '/items': { get: { responses: { '200': { description: 'OK' } } } } },
            },
          },
        );
      }
    },
  );
}

export function registerAgulPlanInfoCard(server: McpServer): void {
  server.registerTool(
    'agul_plan_info_card',
    {
      title: 'Plan Static InfoCard Widget',
      description:
        'Validate and normalize a static non-interactive InfoCard payload via `@aikitstudio/agul-core` `readInfoCard`, returning semantic `<section>/<dl>` data and zero-antd `@aikitstudio/agul-react/primitives` embed code.',
      inputSchema: z.object({
        input: z
          .unknown()
          .describe('Either `{ title?, items: [{ title, body? }] }` or a schema object carrying `x-agul-info`.'),
      }),
    },
    async ({ input }) => {
      const card = readInfoCard(input);
      if (card === null) {
        return toInstructiveError(
          'INVALID_INFO_CARD',
          'Input did not contain a non-empty `title` or any valid `{ title, body? }` item.',
          'Pass `{ title?: string, items: [{ title: string, body?: string }] }` (or `{ "x-agul-info": { ... } }`) with at least one non-empty plain-text title.',
          {
            input: {
              title: 'Release Status',
              items: [
                { title: 'Version', body: '0.2.0' },
                { title: 'Runtime Deps', body: '0 external dependencies' },
              ],
            },
          },
        );
      }

      return jsonResult({
        valid: true,
        card,
        itemCount: card.items.length,
        embed: {
          primitives: `import { InfoCard } from '@aikitstudio/agul-react/primitives';\n\n<InfoCard card={${JSON.stringify(card)}} />`,
          root: `import { InfoCard } from '@aikitstudio/agul-react';\n\n<InfoCard card={${JSON.stringify(card)}} />`,
        },
      });
    },
  );
}
