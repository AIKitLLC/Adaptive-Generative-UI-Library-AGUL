import { McpServer } from '@modelcontextprotocol/server';
import { AGUL_MCP_INSTRUCTIONS, AGUL_SERVER_VERSION } from './principles.js';
import { registerAgulPrompts } from './prompts.js';
import { registerAgulResources } from './resources.js';
import {
  registerAgulGetStarted,
  registerAgulListPackages,
  registerAgulPlanInfoCard,
  registerAgulValidateSpec,
} from './tools/agentic-dx.js';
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
  const server = new McpServer(
    {
      name: 'agul',
      version: AGUL_SERVER_VERSION,
    },
    {
      instructions: AGUL_MCP_INSTRUCTIONS,
    },
  );

  // Core OpenAPI & JSON Schema UI generators
  registerGenerateFromOpenApi(server);
  registerGenerateFromJsonSchema(server);

  // Agentic DX v2 tools (principles, package catalog, spec dry-run, InfoCard planner)
  registerAgulGetStarted(server);
  registerAgulListPackages(server);
  registerAgulValidateSpec(server);
  registerAgulPlanInfoCard(server);

  if (options.enableAnalytics || process.env.AGUL_ENABLE_ANALYTICS === '1') {
    registerAggregateTool(server, { wasmNodePath: options.wasmNodePath });
  }

  // Resources (MCP Apps UI view + SSOT principles, llms.txt, llms-full.txt, benchmarks, quickstart)
  registerAgulView(server);
  registerAgulResources(server);

  // Workflow Prompts
  registerAgulPrompts(server);

  return server;
}

/** Stdio server, kept for existing imports. Same as `startAGULStdioServer`. */
export async function startAGULMcpServer(): Promise<void> {
  const { startAGULStdioServer } = await import('./transport/stdio.js');
  await startAGULStdioServer();
}
