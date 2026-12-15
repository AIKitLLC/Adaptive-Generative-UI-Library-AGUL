import { describe, it, expect, beforeAll, afterAll } from 'vite-plus/test';
import { existsSync } from 'node:fs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAGULMcpServer } from '../server.js';
import { executeAggregateFrame } from './aggregate.js';

type ToolResult = { content: Array<{ type: string; text?: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };

describe('agul_aggregate MCP tool', () => {
  const client = new Client({ name: 'agul-agg-test', version: '0.0.0' });

  beforeAll(async () => {
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await createAGULMcpServer({ enableAnalytics: true }).connect(st);
    await client.connect(ct);
  });

  afterAll(async () => {
    await client.close();
  });

  it('registers agul_aggregate when enableAnalytics is true and executes frames over MCP', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain('agul_aggregate');

    const columns = { id: [1, 2, 3, 4, 5], cat: [0, 1, 0, 1, 2], amount: [10, 20, 30, 40, 50] };
    const res = (await client.callTool({
      name: 'agul_aggregate',
      arguments: { op: 'group_by', columns, valueColumn: 'amount', groupColumn: 'cat' },
    })) as ToolResult;

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent?.rowCount).toBe(5);
    expect(res.structuredContent?.groups).toEqual([
      { key: 0, count: 2, sum: 40 },
      { key: 1, count: 2, sum: 60 },
      { key: 2, count: 1, sum: 50 },
    ]);
  });

  it('matches rul-sqlite-wasm pkg-node exactly when available locally', () => {
    const wasmPath = process.env.RUL_SQLITE_WASM_NODE ?? '/tmp/rul-sqlite-f8/wasm/pkg-node/rul_sqlite_wasm.js';
    if (!existsSync(wasmPath)) return;

    const columns = {
      id: Array.from({ length: 1000 }, (_, i) => i),
      cat: Array.from({ length: 1000 }, (_, i) => i % 8),
      amount: Array.from({ length: 1000 }, (_, i) => ((i * 31) % 500) + 1),
    };
    const jsOut = executeAggregateFrame({ op: 'filter_count_sum', columns, valueColumn: 'amount', filterColumn: 'amount', pred: 'gt', threshold: 400 });
    const wasmOut = executeAggregateFrame({ op: 'filter_count_sum', columns, valueColumn: 'amount', filterColumn: 'amount', pred: 'gt', threshold: 400, wasmNodePath: wasmPath });

    expect(jsOut.backend).toBe('js');
    expect(wasmOut.backend).toBe('rul-sqlite-wasm');
    expect(wasmOut.count).toBe(jsOut.count);
    expect(wasmOut.sum).toBe(jsOut.sum);
  });
});
