import { McpServer } from '@modelcontextprotocol/server';
import { registerAggregateTool } from './tools/aggregate.js';
import { registerGenerateFromJsonSchema } from './tools/generate-from-json-schema.js';
import { registerGenerateFromOpenApi } from './tools/generate-from-openapi.js';
import { registerAgulView } from './view/resource.js';

export interface CreateAGULMcpServerOptions {
  /** Register the opt-in `agul_aggregate` columnar frame tool (uses `rul-sqlite-wasm` when configured). */
  enableAnalytics?: boolean;
  /** Optional explicit path to `rul-sqlite-wasm/pkg-node/rul_sqlite_wasm.js`. */
  wasmNodePath?: string;
}

export function createAGULMcpServer(options: CreateAGULMcpServerOptions = {}): McpServer {
  const server = new McpServer({
    name: 'agul',
    version: '0.1.0',
  });

  registerGenerateFromOpenApi(server);
  registerGenerateFromJsonSchema(server);
  if (options.enableAnalytics || process.env.AGUL_ENABLE_ANALYTICS === '1') {
    registerAggregateTool(server, { wasmNodePath: options.wasmNodePath });
  }
  registerAgulView(server);

  return server;
}

/** Stdio server, kept for existing imports. Same as `startAGULStdioServer`. */
export async function startAGULMcpServer(): Promise<void> {
  const { startAGULStdioServer } = await import('./transport/stdio.js');
  await startAGULStdioServer();
}
