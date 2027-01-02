import { describe, it, expect, beforeAll, afterAll } from 'vite-plus/test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { AGUL_PRINCIPLES_HASH, AGUL_PRINCIPLES_VERSION, AGUL_SERVER_VERSION } from './principles.js';
import { createAGULMcpServer } from './server.js';

const ok = (schema: object) => ({ '200': { description: 'OK', content: { 'application/json': { schema } } } });
const Pet = { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } };
const spec = {
  openapi: '3.0.0',
  info: { title: 'Petstore', version: '1.0.0' },
  servers: [{ url: 'https://petstore.example.test/v2' }],
  paths: {
    '/pet': {
      get: { operationId: 'findPets', tags: ['pet'], responses: ok({ type: 'array', items: Pet }) },
      post: { operationId: 'addPet', tags: ['pet'], requestBody: { content: { 'application/json': { schema: Pet } } }, responses: ok(Pet) },
    },
  },
};

type ToolResult = { content: Array<{ type: string; text?: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };

describe('AGUL MCP server v2 over a real MCP client', () => {
  const client = new Client({ name: 'agul-test-client', version: '0.0.0' });

  beforeAll(async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createAGULMcpServer().connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
  });

  it('publishes server version 0.2.0 and SSOT principles in server instructions', () => {
    expect(client.getServerVersion()?.version).toBe(AGUL_SERVER_VERSION);
    const instructions = client.getInstructions() ?? '';
    expect(instructions).toContain(AGUL_PRINCIPLES_VERSION);
    expect(instructions).toContain(AGUL_PRINCIPLES_HASH.slice(0, 12));
  });

  it('lists all 6 default tools, 6 resources, and 3 workflow prompts', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'agul_get_started',
      'agul_list_packages',
      'agul_plan_info_card',
      'agul_validate_spec',
      'generate_ui_from_json_schema',
      'generate_ui_from_openapi',
    ]);

    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri).sort()).toEqual([
      'agul://benchmarks/30-axis',
      'agul://docs/quickstart',
      'agul://llms-full.txt',
      'agul://llms.txt',
      'agul://principles/core',
      'ui://agul/view.html',
    ]);

    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual([
      'audit-ui-a11y-sec',
      'benchmark-10m-stream',
      'generate-admin-from-openapi',
    ]);
  });

  it('keeps #8033 principles hash identical across instructions, agul_get_started, and agul://principles/core', async () => {
    const res = (await client.callTool({
      name: 'agul_get_started',
      arguments: { topic: 'principles' },
    })) as ToolResult;
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent?.principlesVersion).toBe(AGUL_PRINCIPLES_VERSION);
    expect(res.structuredContent?.principlesHash).toBe(AGUL_PRINCIPLES_HASH);

    const resource = await client.readResource({ uri: 'agul://principles/core' });
    const text = (resource.contents[0] as { text?: string })?.text ?? '';
    expect(text).toContain(AGUL_PRINCIPLES_HASH);
    expect(text).toContain('Root WHY First');

    const llms = await client.readResource({ uri: 'agul://llms.txt' });
    expect((llms.contents[0] as { text?: string })?.text ?? '').toContain('@aikitstudio/agul-desktop');

    const llmsFull = await client.readResource({ uri: 'agul://llms-full.txt' });
    expect((llmsFull.contents[0] as { text?: string })?.text ?? '').toContain('agul_plan_info_card');

    const bench = await client.readResource({ uri: 'agul://benchmarks/30-axis' });
    expect(() => JSON.parse((bench.contents[0] as { text?: string })?.text ?? '')).not.toThrow();

    const quickstart = await client.readResource({ uri: 'agul://docs/quickstart' });
    expect((quickstart.contents[0] as { text?: string })?.text ?? '').toContain('@aikitstudio/agul-react/primitives');
  });

  it('supports agul_list_packages with filter, fields, and limit projection', async () => {
    const res = (await client.callTool({
      name: 'agul_list_packages',
      arguments: { filter: 'zero-dep', fields: ['name', 'gzipKb'], limit: 3 },
    })) as ToolResult;
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent?.total).toBe(12);
    expect(res.structuredContent?.returned).toBe(3);
    const pkgs = res.structuredContent?.packages as Array<Record<string, unknown>>;
    expect(pkgs).toHaveLength(3);
    expect(Object.keys(pkgs[0]!).sort()).toEqual(['gzipKb', 'name']);
  });

  it('serves canonical SSOT metrics with zero stale split-brain numbers (P0-2)', async () => {
    const benchTool = (await client.callTool({
      name: 'agul_get_started',
      arguments: { topic: 'benchmarks' },
    })) as ToolResult;
    expect(benchTool.isError).toBeFalsy();
    const benchText = benchTool.content[0]?.text ?? '';
    expect(benchText).toContain('81.7');
    expect(benchText).toContain('76.91');
    expect(benchText).toContain('70.48');
    expect(benchText).toContain('30/30');
    expect(benchText).toContain('6641');
    expect(benchText).not.toContain('98.31');
    expect(benchText).not.toContain('6659');
    expect(benchText).not.toContain('3.08');

    const benchRes = await client.readResource({ uri: 'agul://benchmarks/30-axis' });
    const parsedBench = JSON.parse((benchRes.contents[0] as { text?: string })?.text ?? '{}') as Record<string, unknown>;
    expect(parsedBench.views).toBeDefined();
    expect(parsedBench.homeFieldBias).toBeDefined();
    expect(JSON.stringify(parsedBench)).toContain('81.7');

    const llms = await client.readResource({ uri: 'agul://llms.txt' });
    const llmsText = (llms.contents[0] as { text?: string })?.text ?? '';
    expect(llmsText).toContain('81.70');
    expect(llmsText).toContain('30/30 SHIPPED');
    expect(llmsText).toContain('6,641 B');

    const installTool = (await client.callTool({
      name: 'agul_get_started',
      arguments: { topic: 'install' },
    })) as ToolResult;
    expect(installTool.content[0]?.text ?? '').toContain('@aikitstudio/agul-mcp@0.2.0');
  });

  it('rejects agul_validate_spec inputs exceeding 4 MiB UTF-8 byte cap (P3)', async () => {
    // 1.1M 4-byte astral emoji (~2.2M UTF-16 code units < 4 MiB, but 4.4 MiB UTF-8 bytes > 4 MiB)
    const oversizedUtf8Spec = {
      openapi: '3.0.0',
      info: { title: 'Big', version: '1.0.0', description: '\u{1F680}'.repeat(1_100_000) },
      paths: {},
    };
    const errRes = (await client.callTool({
      name: 'agul_validate_spec',
      arguments: { spec: oversizedUtf8Spec },
    })) as ToolResult;
    expect(errRes.isError).toBe(true);
    const errPayload = JSON.parse(errRes.content[0]?.text ?? '{}') as Record<string, unknown>;
    expect(errPayload.errorCode).toBe('SPEC_TOO_LARGE');
    expect(String(errPayload.why)).toContain('4 MiB');
  });

  it('validates OpenAPI specs with agul_validate_spec and returns instructive errors on invalid specs', async () => {
    const okRes = (await client.callTool({
      name: 'agul_validate_spec',
      arguments: { spec, limit: 5 },
    })) as ToolResult;
    expect(okRes.isError).toBeFalsy();
    expect(okRes.structuredContent?.valid).toBe(true);
    expect(okRes.structuredContent?.operationCount).toBe(2);

    const errRes = (await client.callTool({
      name: 'agul_validate_spec',
      arguments: { spec: { notOpenApi: true } },
    })) as ToolResult;
    expect(errRes.isError).toBe(true);
    const errPayload = JSON.parse(errRes.content[0]?.text ?? '{}') as Record<string, unknown>;
    expect(errPayload.errorCode).toBe('INVALID_OPENAPI_SPEC');
    expect(typeof errPayload.why).toBe('string');
    expect(typeof errPayload.remediation).toBe('string');
    expect(errPayload.example).toBeDefined();
  });

  it('plans static InfoCards via readInfoCard and returns instructive error on empty input', async () => {
    const okRes = (await client.callTool({
      name: 'agul_plan_info_card',
      arguments: {
        input: {
          title: 'System Health',
          items: [
            { title: 'WASM Memory', body: '192 KiB cap' },
            { title: '' }, // dropped by readInfoCard
          ],
        },
      },
    })) as ToolResult;
    expect(okRes.isError).toBeFalsy();
    expect(okRes.structuredContent?.itemCount).toBe(1);
    const embed = okRes.structuredContent?.embed as Record<string, string> | undefined;
    expect(embed?.primitives).toContain('@aikitstudio/agul-react/primitives');

    const errRes = (await client.callTool({
      name: 'agul_plan_info_card',
      arguments: { input: { items: [] } },
    })) as ToolResult;
    expect(errRes.isError).toBe(true);
    expect(JSON.parse(errRes.content[0]?.text ?? '{}').errorCode).toBe('INVALID_INFO_CARD');
  });

  it('renders all 3 MCP workflow prompts', async () => {
    const p1 = await client.getPrompt({
      name: 'generate-admin-from-openapi',
      arguments: { baseUrl: 'https://api.test', preferZeroAntd: 'true' },
    });
    const m1 = p1.messages[0]?.content as { type: string; text?: string } | undefined;
    expect(m1?.type).toBe('text');
    expect(m1?.text).toContain('https://api.test');

    const p2 = await client.getPrompt({ name: 'audit-ui-a11y-sec', arguments: {} });
    const m2 = p2.messages[0]?.content as { text?: string } | undefined;
    expect(m2?.text).toContain('dangerouslySetInnerHTML');

    const p3 = await client.getPrompt({ name: 'benchmark-10m-stream', arguments: {} });
    const m3 = p3.messages[0]?.content as { text?: string } | undefined;
    expect(m3?.text).toContain('alien-pit');
  });

  it('returns structuredContent, supports fields/limit projection, and omits undefined fields for OpenAPI', async () => {
    const res = (await client.callTool({
      name: 'generate_ui_from_openapi',
      arguments: { spec, includeOperationSummaries: true },
    })) as ToolResult;

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toBeDefined();
    expect(res.structuredContent?.baseUrl).toBe('https://petstore.example.test/v2');
    expect(res.structuredContent?.decisionInput).toBeDefined();
    expect(JSON.parse(res.content[0]?.text ?? '')).toEqual(res.structuredContent);

    const minimal = (await client.callTool({ name: 'generate_ui_from_openapi', arguments: { spec } })) as ToolResult;
    expect(minimal.structuredContent).not.toHaveProperty('decisionInput');
    expect(minimal.structuredContent).not.toHaveProperty('previewUrl');

    const projected = (await client.callTool({
      name: 'generate_ui_from_openapi',
      arguments: { spec, fields: ['baseUrl', 'routeCount', 'routes'], limit: 1 },
    })) as ToolResult;
    expect(projected.isError).toBeFalsy();
    expect(Object.keys(projected.structuredContent ?? {}).sort()).toEqual(['baseUrl', 'routeCount', 'routes']);
    expect((projected.structuredContent?.routes as unknown[] | undefined)?.length).toBe(1);

    const bad = (await client.callTool({
      name: 'generate_ui_from_openapi',
      arguments: { spec: { invalid: 1 } },
    })) as ToolResult;
    expect(bad.isError).toBe(true);
    expect(JSON.parse(bad.content[0]?.text ?? '{}').errorCode).toBe('INVALID_OPENAPI_SPEC');
  });

  it('returns structuredContent for JSON Schema and instructive error on empty baseUrl', async () => {
    const res = (await client.callTool({
      name: 'generate_ui_from_json_schema',
      arguments: { schema: Pet, baseUrl: 'https://api.example.test', resourcePath: '/pets', title: 'Pets' },
    })) as ToolResult;

    expect(res.isError).toBeFalsy();
    expect((res.structuredContent?.routes as unknown[] | undefined)?.length).toBeGreaterThan(0);
    expect(JSON.parse(res.content[0]?.text ?? '')).toEqual(res.structuredContent);

    const bad = (await client.callTool({
      name: 'generate_ui_from_json_schema',
      arguments: { schema: Pet, baseUrl: '   ' },
    })) as ToolResult;
    expect(bad.isError).toBe(true);
    expect(JSON.parse(bad.content[0]?.text ?? '{}').errorCode).toBe('INVALID_BASE_URL');
  });
});
