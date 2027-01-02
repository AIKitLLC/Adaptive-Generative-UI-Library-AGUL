import { describe, it, expect, beforeAll, afterAll } from 'vite-plus/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startAGULHttpServer } from './http.js';

/** node:http, because fetch does not let a caller set the Host / Origin headers. */
function post(
  url: string,
  host: string,
  extraHeaders: Record<string, string> = {},
  body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers: {
          host,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...extraHeaders,
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

const Pet = { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } };

describe('AGUL over Streamable HTTP', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    server = await startAGULHttpServer({ port: 0 });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('binds to loopback by default', () => {
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
  });

  it('serves tools, structured results and the MCP Apps view to a real HTTP client', async () => {
    const client = new Client({ name: 'http-test', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'agul_get_started',
      'agul_list_packages',
      'agul_plan_info_card',
      'agul_validate_spec',
      'generate_ui_from_json_schema',
      'generate_ui_from_openapi',
    ]);

    const started = (await client.callTool({
      name: 'agul_get_started',
      arguments: { topic: 'principles' },
    })) as { structuredContent?: { principlesHash?: string } };
    expect(started.structuredContent?.principlesHash).toMatch(/^[0-9a-f]{64}$/);

    const res = (await client.callTool({
      name: 'generate_ui_from_json_schema',
      arguments: { schema: Pet, baseUrl: 'https://api.example.test', resourcePath: '/pets' },
    })) as { structuredContent?: { routeCount?: number } };
    expect(res.structuredContent?.routeCount).toBeGreaterThan(0);

    const view = await client.readResource({ uri: 'ui://agul/view.html' });
    expect(view.contents[0]?.mimeType).toBe('text/html;profile=mcp-app');

    const principlesRes = await client.readResource({ uri: 'agul://principles/core' });
    expect((principlesRes.contents[0] as { text?: string })?.text ?? '').toContain(
      started.structuredContent?.principlesHash ?? '',
    );

    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual([
      'audit-ui-a11y-sec',
      'benchmark-10m-stream',
      'generate-admin-from-openapi',
    ]);

    await client.close();
  });

  it('rejects foreign Host/Origin headers, userinfo bypass, oversized bodies, and unknown paths', async () => {
    expect(await post(`${base}/mcp`, 'evil.example')).toBe(403);
    expect(await post(`${base}/mcp`, 'localhost:3333@evil.example')).toBe(403);
    expect(await post(`${base}/mcp`, 'localhost:bad:port')).toBe(403);
    expect(await post(`${base}/mcp`, 'localhost', { origin: 'https://evil.example' })).toBe(403);
    expect(await post(`${base}/mcp`, 'localhost', { origin: 'null' })).toBe(403);
    expect(await post(`${base}/mcp`, 'localhost', { origin: 'http://localhost:5173' })).not.toBe(403);
    expect(await post(`${base}/other`, 'localhost')).toBe(404);
    expect(await post(`${base}/mcp`, 'localhost', {}, '{invalid-json')).toBe(400);
    expect(server.requestTimeout).toBeGreaterThan(0);
    expect(server.headersTimeout).toBeGreaterThan(0);
  });

  it('enforces maxBodyBytes with HTTP 413 and Connection: close', async () => {
    const capped = await startAGULHttpServer({ port: 0, maxBodyBytes: 64 });
    const url = `http://127.0.0.1:${(capped.address() as AddressInfo).port}/mcp`;
    const big = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(256) } });
    const res = await new Promise<{ status: number; connection: string | undefined }>((resolve, reject) => {
      const req = request(
        url,
        {
          method: 'POST',
          headers: { host: 'localhost', 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        },
        (r) => {
          r.resume();
          resolve({ status: r.statusCode ?? 0, connection: r.headers.connection });
        },
      );
      req.on('error', reject);
      req.end(big);
    });
    expect(res.status).toBe(413);
    expect(res.connection).toBe('close');
    await new Promise<void>((resolve) => capped.close(() => resolve()));
  });

  it('accepts an extra hostname given with allowedHosts', async () => {
    const tunnel = await startAGULHttpServer({ port: 0, allowedHosts: ['agul.tunnel.test'] });
    const url = `http://127.0.0.1:${(tunnel.address() as AddressInfo).port}/mcp`;
    expect(await post(url, 'agul.tunnel.test')).not.toBe(403);
    expect(await post(url, 'evil.example')).toBe(403);
    await new Promise<void>((resolve) => tunnel.close(() => resolve()));
  });
});
