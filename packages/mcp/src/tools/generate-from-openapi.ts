import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { generateUIFromOpenAPI } from '../generate-ui.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { generatedUIOutputShape } from '../output-schema.js';
import { AGUL_VIEW_URI } from '../view/resource.js';
import { toInstructiveError } from './errors.js';
import { toToolResult } from './to-tool-result.js';

const specSchema = z.record(z.string(), z.unknown());

const decisionSchema = z.object({
  operationId: z.string(),
  kind: z.enum(['crud', 'action', 'chat', 'hidden']),
  label: z.string().optional(),
  group: z.string().optional(),
  chat: z
    .object({
      messageField: z.string().optional(),
      historyField: z.string().optional(),
      sessionField: z.string().optional(),
      replyPath: z.string().optional(),
    })
    .optional(),
});

export function registerGenerateFromOpenApi(server: McpServer): void {
  registerAppTool(
    server,
    'generate_ui_from_openapi',
    {
      title: 'Generate UI from OpenAPI',
      description:
        'Generate AGUL React admin UI configuration from an OpenAPI/Swagger specification. Every operation becomes a CRUD page, an action form, a chat UI or is hidden. Call once with includeOperationSummaries to see what AGUL decided and why, then again with your own `decisions` to change it. Supports optional `fields` and `limit` projection for large specs.',
      inputSchema: z.object({
        spec: specSchema.describe('OpenAPI 3.0 or Swagger 2.0 specification object'),
        baseUrl: z.string().optional().describe('Override API base URL'),
        previewBaseUrl: z.string().optional().describe('Demo app URL for preview (e.g. http://localhost:5173)'),
        includeOperationSummaries: z
          .boolean()
          .optional()
          .describe('Return per-operation summaries with the decision schema and instructions'),
        decisions: z
          .array(decisionSchema)
          .optional()
          .describe('Your layout decisions; x-agul-view in the spec still wins, invalid entries are ignored'),
        fields: z
          .array(z.string())
          .optional()
          .describe('Optional subset of top-level response fields to return (reduces token usage on large specs)'),
        limit: z
          .number()
          .int()
          .min(0)
          .max(500)
          .optional()
          .describe('Optional cap on items in `menu`, `resources`, `pages`, and `routes`'),
      }),
      outputSchema: z.object(generatedUIOutputShape).partial(),
      _meta: { ui: { resourceUri: AGUL_VIEW_URI } },
    },
    async ({ spec, baseUrl, previewBaseUrl, includeOperationSummaries, decisions, fields, limit }) => {
      if (!('openapi' in spec) && !('swagger' in spec)) {
        return toInstructiveError(
          'INVALID_OPENAPI_SPEC',
          'Specification object is missing required `openapi` (3.x) or `swagger` (2.0) version field.',
          'Provide a valid OpenAPI 3.0+ or Swagger 2.0 JSON object, or call `generate_ui_from_json_schema` for plain JSON Schemas.',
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
        const config = await generateUIFromOpenAPI(spec, {
          baseUrl,
          previewBaseUrl,
          includeOperationSummaries,
          decisions,
        });
        return toToolResult(config, { fields, limit });
      } catch (err) {
        return toInstructiveError(
          'OPENAPI_GENERATION_FAILED',
          err instanceof Error ? err.message : 'Failed to generate UI config from OpenAPI spec.',
          'Run `agul_validate_spec` first to inspect malformed paths or references.',
          { spec: { openapi: '3.0.0', info: { title: 'App', version: '1.0.0' }, paths: {} } },
        );
      }
    },
  );
}
