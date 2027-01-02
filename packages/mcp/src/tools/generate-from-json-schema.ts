import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { generateUIFromJsonSchema } from '../generate-ui.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { generatedUIOutputShape } from '../output-schema.js';
import { AGUL_VIEW_URI } from '../view/resource.js';
import { toInstructiveError } from './errors.js';
import { toToolResult } from './to-tool-result.js';

export function registerGenerateFromJsonSchema(server: McpServer): void {
  registerAppTool(
    server,
    'generate_ui_from_json_schema',
    {
      title: 'Generate UI from JSON Schema',
      description:
        'Generate AGUL React admin UI configuration from a plain JSON Schema (no OpenAPI wrapper). Supports optional `fields` and `limit` projection.',
      inputSchema: z.object({
        schema: z.record(z.string(), z.unknown()).describe('JSON Schema object describing a resource'),
        baseUrl: z.string().describe('API base URL for generated REST endpoints'),
        resourcePath: z.string().optional().describe('REST resource path (e.g. /pets)'),
        title: z.string().optional().describe('Resource title override'),
        idParam: z.string().optional().describe('Path id parameter name (default: id)'),
        previewBaseUrl: z.string().optional().describe('Demo app URL for preview (e.g. http://localhost:5173)'),
        fields: z.array(z.string()).optional().describe('Optional subset of top-level response fields to return'),
        limit: z.number().int().min(0).max(500).optional().describe('Optional cap on list items returned'),
      }),
      outputSchema: z.object(generatedUIOutputShape).partial(),
      _meta: { ui: { resourceUri: AGUL_VIEW_URI } },
    },
    async ({ schema, baseUrl, resourcePath, title, idParam, previewBaseUrl, fields, limit }) => {
      if (!baseUrl.trim()) {
        return toInstructiveError(
          'INVALID_BASE_URL',
          '`baseUrl` must be a non-empty API base URL.',
          'Pass an HTTPS/HTTP origin such as "https://api.example.com".',
          {
            schema: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } },
            baseUrl: 'https://api.example.com',
            resourcePath: '/pets',
          },
        );
      }
      try {
        const config = await generateUIFromJsonSchema(schema, {
          baseUrl,
          resourcePath,
          title,
          idParam,
          previewBaseUrl,
        });
        return toToolResult(config, { fields, limit });
      } catch (err) {
        return toInstructiveError(
          'JSON_SCHEMA_GENERATION_FAILED',
          err instanceof Error ? err.message : 'Failed to generate UI config from JSON Schema.',
          'Provide a valid JSON Schema object with `type: "object"` and `properties`.',
          {
            schema: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } },
            baseUrl: 'https://api.example.com',
          },
        );
      }
    },
  );
}
