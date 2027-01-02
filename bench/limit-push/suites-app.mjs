import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

import { Window } from 'happy-dom';
import React from 'react';
import { renderToString } from 'react-dom/server';

import { benchAsync, benchSync, measureEsbuildBundle } from './stats.mjs';

function makeSyntheticOpenAPI(numEndpoints) {
  const paths = {};
  const schemas = {
    PageEnvelope: {
      type: 'object',
      properties: {
        data: { $ref: '#/components/schemas/Level2' },
        total: { type: 'integer' },
      },
    },
    Level2: {
      type: 'object',
      properties: {
        payload: { $ref: '#/components/schemas/Level3' },
      },
    },
    Level3: {
      type: 'object',
      properties: {
        items: { type: 'array', items: { $ref: '#/components/schemas/ItemRecord' } },
      },
    },
    ItemRecord: {
      type: 'object',
      required: ['id', 'name'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        status: { type: 'string', enum: ['active', 'paused', 'archived'] },
        createdAt: { type: 'string', format: 'date-time' },
      },
    },
  };
  for (let i = 0; i < numEndpoints; i += 1) {
    const res = `resource${Math.floor(i / 4)}`;
    const sub = i % 4;
    if (sub === 0) {
      paths[`/${res}`] = {
        get: {
          operationId: `list_${res}_${i}`,
          tags: [res],
          responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/PageEnvelope' } } } } },
        },
        post: {
          operationId: `create_${res}_${i}`,
          tags: [res],
          requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/ItemRecord' } } } },
          responses: { '201': { description: 'created' } },
        },
      };
    } else if (sub === 1) {
      paths[`/${res}/{id}`] = {
        get: {
          operationId: `get_${res}_${i}`,
          tags: [res],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/ItemRecord' } } } } },
        },
        delete: {
          operationId: `delete_${res}_${i}`,
          tags: [res],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '204': { description: 'deleted' } },
        },
      };
    } else {
      paths[`/${res}/action${i}`] = {
        post: {
          operationId: `act_${res}_${i}`,
          tags: [res],
          requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string' } } } } } },
          responses: { '200': { description: 'ok' } },
        },
      };
    }
  }
  return {
    openapi: '3.0.3',
    info: { title: `Synthetic ${numEndpoints}`, version: '1.0.0' },
    servers: [{ url: 'https://api.example.com' }],
    paths,
    components: { schemas },
  };
}

function rawHttpRequest({ port, path: reqPath, method = 'POST', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

export async function runAppSuites(repoRoot, cdpJsonPath) {
  const coreMod = await import(pathToFileURL(path.join(repoRoot, 'packages/core/dist/index.js')).href);
  const desktopMod = await import(pathToFileURL(path.join(repoRoot, 'packages/desktop/dist/index.js')).href);
  const canvasMod = await import(pathToFileURL(path.join(repoRoot, 'packages/canvas/dist/index.js')).href);
  const prodMod = await import(pathToFileURL(path.join(repoRoot, 'packages/production/dist/index.js')).href);
  const mcpMod = await import(pathToFileURL(path.join(repoRoot, 'packages/mcp/dist/index.js')).href);
  const primMod = await import(pathToFileURL(path.join(repoRoot, 'packages/react/dist/primitives/index.js')).href);

  // =========================================================================
  // 7. @aikitstudio/agul-core
  // =========================================================================
  const spec1k = makeSyntheticOpenAPI(1000);
  const spec5k = makeSyntheticOpenAPI(5000);
  const specEnvelope500 = makeSyntheticOpenAPI(2000); // 500 list endpoints w/ 4-hop $ref envelope

  const core1k = benchSync(() => {
    const parsed = coreMod.parseOpenAPISync(spec1k);
    const ui = coreMod.planUi(parsed);
    const res = coreMod.buildResources(parsed);
    return ui.pages.length + res.length;
  }, { warmup: 1, iterations: 5, opsPerIter: 1000 });

  const core5k = benchSync(() => {
    const parsed = coreMod.parseOpenAPISync(spec5k);
    const ui = coreMod.planUi(parsed);
    const res = coreMod.buildResources(parsed);
    return ui.pages.length + res.length;
  }, { warmup: 1, iterations: 3, opsPerIter: 5000 });

  const parsedEnv = coreMod.parseOpenAPISync(specEnvelope500);
  const envListEps = parsedEnv.endpoints.filter((e) => String(e.method).toLowerCase() === 'get' && !e.path.includes('{'));
  const core4HopEnvelope = benchSync(() => {
    let found = 0;
    for (const ep of envListEps) {
      const schema = coreMod.getResponseSchema(ep);
      if (schema && coreMod.resolveListRowSchema(schema, parsedEnv.schemas)) found += 1;
    }
    return found;
  }, { warmup: 1, iterations: 5, opsPerIter: envListEps.length });

  const cyclicSpec = {
    openapi: '3.0.3',
    info: { title: 'Cyclic', version: '1.0.0' },
    paths: {
      '/loop': {
        get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/A' } } } } } },
      },
    },
    components: {
      schemas: {
        A: { type: 'object', properties: { b: { $ref: '#/components/schemas/B' } } },
        B: { type: 'object', properties: { a: { $ref: '#/components/schemas/A' } } },
      },
    },
  };
  const coreCyclicRef = benchSync(() => {
    const p = coreMod.parseOpenAPISync(cyclicSpec);
    return coreMod.dereferenceSchema({ $ref: '#/components/schemas/A' }, p.schemas);
  }, { warmup: 1, iterations: 15 });

  let protoRefNull = true;
  const coreProtoRefReject = benchSync(() => {
    for (let i = 0; i < 100_000; i += 1) {
      const r = coreMod.resolveRef('#/components/schemas/__proto__', cyclicSpec.components.schemas);
      if (r !== undefined) protoRefNull = false;
    }
  }, { warmup: 1, iterations: 7, opsPerIter: 100_000 });

  const infoCardInput = {
    title: 'Deploy Summary',
    items: [
      { title: 'Status', body: 'Healthy' },
      { title: 'Latency', body: '4.2 ms' },
    ],
  };
  const choicesInput = {
    question: 'Select runtime',
    choices: [
      { id: 'wasm', label: 'Alien WASM' },
      { id: 'js', label: 'Hermes JS' },
    ],
  };
  const scoreInput = { score: 94, max: 100, label: 'Quality' };

  const readInfoCard1M = benchSync(() => {
    let ok = 0;
    for (let i = 0; i < 1_000_000; i += 1) if (coreMod.readInfoCard(infoCardInput)) ok += 1;
    return ok;
  }, { warmup: 1, iterations: 3, opsPerIter: 1_000_000 });

  const readChoices1M = benchSync(() => {
    let ok = 0;
    for (let i = 0; i < 1_000_000; i += 1) if (coreMod.readChoices(choicesInput)) ok += 1;
    return ok;
  }, { warmup: 1, iterations: 3, opsPerIter: 1_000_000 });

  const readScore1M = benchSync(() => {
    let ok = 0;
    for (let i = 0; i < 1_000_000; i += 1) if (coreMod.readScore(scoreInput)) ok += 1;
    return ok;
  }, { warmup: 1, iterations: 3, opsPerIter: 1_000_000 });

  const core = {
    openApi1000EpPlanAndBuild: core1k,
    openApi5000EpPlanAndBuild: core5k,
    envelope4Hop500Lists: core4HopEnvelope,
    cyclicRefDosSurvival: coreCyclicRef,
    protoRefReject100k: { ...coreProtoRefReject, safelyIgnored: protoRefNull },
    readInfoCard1M,
    readChoices1M,
    readScore1M,
  };

  // =========================================================================
  // 8. @aikitstudio/agul-desktop
  // =========================================================================
  const desktopSpec = desktopMod.planDesktopApp({
    appId: 'agul-ide',
    title: 'AGUL Desktop Bench',
    target: 'macos-touch-kit',
    panes: [
      { id: 'files', kind: 'tree', title: 'Files' },
      { id: 'chat', kind: 'chat', title: 'Chat' },
      { id: 'term', kind: 'terminal', title: 'Terminal' },
    ],
  });

  const desktopPlanValidate10k = benchSync(() => {
    let errs = 0;
    for (let i = 0; i < 10_000; i += 1) errs += desktopMod.validateDesktopSpec(desktopSpec).length;
    return errs;
  }, { warmup: 1, iterations: 7, opsPerIter: 10_000 });

  const desktopChord100k = benchSync(() => {
    let n = 0;
    for (let i = 0; i < 100_000; i += 1) if (desktopMod.normalizeChord('Cmd+Shift+K')) n += 1;
    return n;
  }, { warmup: 1, iterations: 7, opsPerIter: 100_000 });

  const desktopLayout100k = benchSync(() => {
    let r = 0;
    for (let i = 0; i < 100_000; i += 1) r += desktopMod.solveSplitLayout(desktopSpec.layout, 1440, 900, desktopSpec.panes).length;
    return r;
  }, { warmup: 1, iterations: 7, opsPerIter: 100_000 });

  const rpcLines = [
    '{"type":"agent_start"}',
    '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"hello"}}',
    '{"type":"tool_execution_start","toolName":"read_file","toolCallId":"c1"}',
    '{"type":"tool_execution_end","toolCallId":"c1"}',
    '{"type":"turn_end"}',
  ];
  const desktopRpc100k = benchSync(() => {
    let ok = 0;
    for (let i = 0; i < 100_000; i += 1) {
      if (desktopMod.mapHarnessRpcEvent(rpcLines[i % rpcLines.length]).kind !== 'invalid') ok += 1;
    }
    return ok;
  }, { warmup: 1, iterations: 5, opsPerIter: 100_000 });

  const desktop = {
    validateSpec10k: desktopPlanValidate10k,
    normalizeChord100k: desktopChord100k,
    solveSplitLayout100k: desktopLayout100k,
    rpcJsonlRouter100k: desktopRpc100k,
  };

  // =========================================================================
  // 9. @aikitstudio/agul-canvas (happy-dom)
  // =========================================================================
  const domWin = new Window({ url: 'http://localhost/' });
  globalThis.window = domWin;
  globalThis.document = domWin.document;
  globalThis.HTMLElement = domWin.HTMLElement;
  globalThis.Node = domWin.Node;
  globalThis.Element = domWin.Element;
  globalThis.SVGElement = domWin.SVGElement;
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

  function makeBoardData(n) {
    const cards = Array.from({ length: n }, (_, i) => ({
      id: `c${i}`,
      label: `Node ${i}`,
      x: (i % 50) * 220,
      y: Math.floor(i / 50) * 140,
      w: 180,
      h: 96,
    }));
    const edges = Array.from({ length: n - 1 }, (_, i) => ({
      id: `e${i}`,
      from: `c${i}`,
      to: `c${i + 1}`,
    }));
    return { cards, edges, groups: [{ id: 'g1', title: 'Core', cardIds: ['c0', 'c1', 'c2'] }] };
  }

  function benchCanvasScale(n) {
    const data = makeBoardData(n);
    const sel500 = Array.from({ length: Math.min(500, n) }, (_, i) => `c${i}`);
    return benchSync(() => {
      const host = domWin.document.createElement('div');
      domWin.document.body.appendChild(host);
      const board = canvasMod.createBoard(host, {
        label: 'Bench Board',
        mode: 'board',
        renderCard: (c, el) => { el.textContent = c.label; },
      });
      board.setData(data);
      for (let i = 0; i < 20; i += 1) {
        board.setView({ x: i * 15, y: i * 10, zoom: 1 + (i % 5) * 0.1 });
      }
      board.select(sel500);
      board.startConnect('c0');
      board.fit();
      const selLen = board.getSelection().length;
      board.destroy();
      host.remove();
      return selLen;
    }, { warmup: 1, iterations: n >= 5000 ? 3 : 5, opsPerIter: n });
  }

  const canvas = {
    board1kCardsEdges20ViewsSelectFit: benchCanvasScale(1000),
    board5kCardsEdges20ViewsSelectFit: benchCanvasScale(5000),
  };

  // =========================================================================
  // 10. @aikitstudio/agul-production (happy-dom)
  // =========================================================================
  const tasks1k = Array.from({ length: 1000 }, (_, i) => ({
    taskId: `job-${i}`,
    kind: i % 2 === 0 ? 'build' : 'deploy',
    title: `Job #${i}`,
    status: i % 4 === 0 ? 'running' : i % 4 === 1 ? 'completed' : i % 4 === 2 ? 'queued' : 'failed',
    doneSteps: i % 5,
    totalSteps: 5,
    updatedAt: '2027-01-02T03:00:00Z',
  }));

  const prodTaskList1k = benchSync(() => {
    const host = domWin.document.createElement('div');
    domWin.document.body.appendChild(host);
    const tl = prodMod.createTaskList(host, {
      lang: 'en',
      onCancel: () => {},
      onRetry: () => {},
      onOpen: () => {},
      onReview: () => {},
    });
    tl.setTasks(tasks1k);
    // Second setTasks with identical items tests O(1) zero-JSON signature diffing!
    tl.setTasks(tasks1k);
    tl.destroy();
    host.remove();
  }, { warmup: 1, iterations: 5, opsPerIter: 2000 });

  const prodReview10k = benchSync(() => {
    const host = domWin.document.createElement('div');
    domWin.document.body.appendChild(host);
    const rev = prodMod.createReview(host, {
      lang: 'en',
      title: 'Production Pre-Flight',
      fields: [
        { key: 'replicas', label: 'Replicas', type: 'number', value: 2 },
        { key: 'region', label: 'Region', type: 'text', value: 'us-east' },
      ],
      onConfirm: () => {},
      onClose: () => {},
    });
    for (let i = 0; i < 10_000; i += 1) {
      rev.setField('replicas', (i % 16) + 1);
    }
    rev.setQuote({
      engineLabel: 'GPU-Cluster',
      calls: 100,
      paid: true,
      seconds: 12,
      measuredRuns: 5,
      pricePerCall: 0.01,
      currency: 'USD',
      cap: 10,
      issues: [],
      fingerprint: 'fp-1',
    });
    rev.destroy();
    host.remove();
  }, { warmup: 1, iterations: 3, opsPerIter: 10_000 });

  const prodForm1k = benchSync(() => {
    const host = domWin.document.createElement('div');
    domWin.document.body.appendChild(host);
    for (let i = 0; i < 200; i += 1) {
      const f = prodMod.createForm(host, {
        lang: i % 2 === 0 ? 'en' : 'vi',
        title: 'Config',
        fields: [
          { key: 'k', label: 'Key', type: 'secret', value: 'abc', required: true },
          { key: 'n', label: 'Count', type: 'number', value: i },
        ],
        onSubmit: () => {},
      });
      f.destroy();
    }
    host.remove();
  }, { warmup: 1, iterations: 5, opsPerIter: 200 });

  const castVoices = [
    { id: 'v1', name: 'Nova', language: 'en' },
    { id: 'v2', name: 'Linh', language: 'vi' },
  ];
  const castRows200 = Array.from({ length: 200 }, (_, i) => ({
    speaker: `Speaker ${i}`,
    voiceId: i % 2 === 0 ? 'v1' : 'v2',
    rate: 1.0,
    language: i % 2 === 0 ? 'en' : 'vi',
  }));
  const prodCast200 = benchSync(() => {
    const host = domWin.document.createElement('div');
    domWin.document.body.appendChild(host);
    const c = prodMod.createCast(host, { lang: 'vi', voices: castVoices, onChange: () => {} });
    c.setRows(castRows200);
    c.destroy();
    host.remove();
  }, { warmup: 1, iterations: 5, opsPerIter: 200 });

  const production = {
    taskList1kDoubleDiff: prodTaskList1k,
    review10kFieldUpdates: prodReview10k,
    form200MountDestroy: prodForm1k,
    cast200RowsVi: prodCast200,
  };

  // =========================================================================
  // 11. @aikitstudio/agul-mcp (Generators + Live Loopback HTTP Security & Tools)
  // =========================================================================
  const smallOpenApi = makeSyntheticOpenAPI(12);
  const simpleJsonSchema = {
    type: 'object',
    required: ['id', 'email'],
    properties: {
      id: { type: 'string' },
      email: { type: 'string', format: 'email' },
      role: { type: 'string', enum: ['admin', 'user'] },
    },
  };

  const mcpGenOpenApi500 = await benchAsync(async () => {
    for (let i = 0; i < 100; i += 1) {
      await mcpMod.generateUIFromOpenAPI(smallOpenApi, { baseUrl: 'https://api.example.com' });
    }
  }, { warmup: 1, iterations: 5, opsPerIter: 100 });

  const mcpGenJsonSchema500 = await benchAsync(async () => {
    for (let i = 0; i < 100; i += 1) {
      await mcpMod.generateUIFromJsonSchema(simpleJsonSchema, { baseUrl: 'https://api.example.com', submitPath: '/users' });
    }
  }, { warmup: 1, iterations: 5, opsPerIter: 100 });

  // Live loopback HTTP server security rejections (403 bad Host, 403 bad Origin, 413 oversized body) & JSON-RPC tool throughput
  const httpSrv = await mcpMod.startAGULHttpServer({ port: 0, host: '127.0.0.1', maxBodyBytes: 4096 });
  const addr = httpSrv.address();
  const mcpPort = typeof addr === 'object' && addr ? addr.port : 3333;
  let host403Status = 0;
  let origin403Status = 0;
  let body413Status = 0;
  let toolCall200Status = 0;

  const mcpBadHostReject = await benchAsync(async () => {
    for (let i = 0; i < 20; i += 1) {
      const r = await rawHttpRequest({
        port: mcpPort,
        path: '/mcp',
        headers: { host: 'evil.example:3333', 'content-type': 'application/json' },
        body: '{}',
      });
      host403Status = r.status;
    }
  }, { warmup: 1, iterations: 5, opsPerIter: 20 });

  const mcpBadOriginReject = await benchAsync(async () => {
    for (let i = 0; i < 20; i += 1) {
      const r = await rawHttpRequest({
        port: mcpPort,
        path: '/mcp',
        headers: { host: `127.0.0.1:${mcpPort}`, origin: 'https://attacker.example', 'content-type': 'application/json' },
        body: '{}',
      });
      origin403Status = r.status;
    }
  }, { warmup: 1, iterations: 5, opsPerIter: 20 });

  const bigBody = JSON.stringify({ data: 'x'.repeat(8192) });
  const mcp413Reject = await benchAsync(async () => {
    for (let i = 0; i < 20; i += 1) {
      const r = await rawHttpRequest({
        port: mcpPort,
        path: '/mcp',
        headers: {
          host: `127.0.0.1:${mcpPort}`,
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(bigBody)),
        },
        body: bigBody,
      });
      body413Status = r.status;
    }
  }, { warmup: 1, iterations: 5, opsPerIter: 20 });

  const toolCalls = [
    { name: 'agul_get_started', arguments: { topic: 'overview' } },
    { name: 'agul_list_packages', arguments: {} },
    { name: 'agul_validate_spec', arguments: { spec: smallOpenApi } },
    { name: 'agul_plan_info_card', arguments: { input: { title: 'Health', items: [{ title: 'OK', body: '100%' }] } } },
  ].map((params, idx) => JSON.stringify({ jsonrpc: '2.0', id: idx + 1, method: 'tools/call', params }));

  const mcpToolsHttp = await benchAsync(async () => {
    for (let i = 0; i < 20; i += 1) {
      const payload = toolCalls[i % toolCalls.length];
      const r = await rawHttpRequest({
        port: mcpPort,
        path: '/mcp',
        headers: {
          host: `127.0.0.1:${mcpPort}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'content-length': String(Buffer.byteLength(payload)),
        },
        body: payload,
      });
      toolCall200Status = r.status;
    }
  }, { warmup: 1, iterations: 5, opsPerIter: 20 });

  await new Promise((resolve) => httpSrv.close(() => resolve()));

  const mcp = {
    generateUIFromOpenAPI100x5: mcpGenOpenApi500,
    generateUIFromJsonSchema100x5: mcpGenJsonSchema500,
    httpBadHostReject20x5: { ...mcpBadHostReject, httpStatus: host403Status },
    httpBadOriginReject20x5: { ...mcpBadOriginReject, httpStatus: origin403Status },
    httpPayload413Reject20x5: { ...mcp413Reject, httpStatus: body413Status },
    httpToolsCall4Tools20x5: { ...mcpToolsHttp, httpStatus: toolCall200Status },
  };

  // =========================================================================
  // 12. @aikitstudio/agul-react (SSR renderToString 1k each + Fresh Chrome CDP)
  // =========================================================================
  const mdRichText = [
    '# Heading',
    '',
    '- [x] Task done',
    '- [ ] Task next',
    '',
    'Paragraph with **bold**, `code`, [link](https://example.com), and \\(E=mc^2\\).',
    '',
    '```ts',
    'export const ok = true;',
    '```',
  ].join('\n');

  const ssrCases = {
    InfoCard: () => React.createElement(primMod.InfoCard, {
      card: { title: 'System Status', items: [{ title: 'WASM', body: '6,641 B' }, { title: 'Deps', body: '0' }] },
    }),
    ChoiceCards: () => React.createElement(primMod.ChoiceCards, {
      choices: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }],
      value: 'a',
      onChange: () => {},
    }),
    ScoreMeter: () => React.createElement(primMod.ScoreMeter, {
      schema: { type: 'number', title: 'Health', maximum: 100, 'x-agul-score': { max: 100 } },
      value: 92,
    }),
    ProgressXp: () => React.createElement(primMod.ProgressXp, {
      schema: { type: 'number', title: 'XP', maximum: 500, 'x-agul-xp': { max: 500 } },
      value: 420,
    }),
    PromptChips: () => React.createElement(primMod.PromptChips, {
      suggestions: [{ id: '1', label: 'Explain WASM', prompt: 'Explain WASM' }, { id: '2', label: 'Audit', prompt: 'Audit' }],
      onSelect: () => {},
    }),
    ThoughtChain: () => React.createElement(primMod.ThoughtChain, {
      steps: [{ id: 's1', title: 'Parse', status: 'done' }, { id: 's2', title: 'Verify', status: 'running' }],
      defaultOpen: true,
    }),
    MessageActions: () => React.createElement(primMod.MessageActions, {
      copyText: 'Hello world',
      onRegenerate: () => {},
      onFeedback: () => {},
      branchIndex: 0,
      branchCount: 2,
    }),
    Callout: () => React.createElement(primMod.Callout, {
      tone: 'info',
      title: 'Zero Deps',
      children: 'No Ant Design imported.',
    }),
    MarkdownContentStandalone: () => React.createElement(primMod.MarkdownContent, {
      text: mdRichText,
      done: true,
    }),
  };

  const ssrResults = {};
  for (const [name, factory] of Object.entries(ssrCases)) {
    let htmlBytes = 0;
    const res = benchSync(() => {
      for (let i = 0; i < 1000; i += 1) {
        htmlBytes = renderToString(factory()).length;
      }
      return htmlBytes;
    }, { warmup: 1, iterations: 5, opsPerIter: 1000 });
    ssrResults[name] = { ...res, htmlBytes };
  }

  let chromeCdp = null;
  if (cdpJsonPath && existsSync(cdpJsonPath)) {
    const rawCdp = JSON.parse(readFileSync(cdpJsonPath, 'utf8'));
    if (rawCdp.results?.react?.chromeCdp?.scenarios?.length) {
      chromeCdp = rawCdp.results.react.chromeCdp;
    } else {
      const rows = rawCdp.browserResults ?? rawCdp.browser ?? [];
      chromeCdp = {
        browserVersion: rawCdp.metadata?.browserVersion ?? rows[0]?.browserVersion ?? 'unknown',
        commitSha: rawCdp.metadata?.commitSha ?? 'unknown',
        scenarios: rows.map((b) => ({
          scenario: b.scenario,
          protocol: b.protocol,
          status: b.timedOut ? 'TIMEOUT' : 'PASS',
          ttfrMs: b.timeToFirstRenderMs,
          finalRenderMs: b.timeToFinalRenderMs,
          wallMs: b.wallMs,
          frameP50Ms: b.frameTimeMs?.p50,
          frameP95Ms: b.frameTimeMs?.p95,
          frameP99Ms: b.frameTimeMs?.p99,
          frameMaxMs: b.frameTimeMs?.max,
          dropped60Hz: b.droppedFrames60Hz,
          dropped120Hz: b.droppedFrames120Hz,
          longTasksGt50: b.longTasksOver50ms,
          longTasksGt100: b.longTasksOver100ms,
          inputLatencyP99Ms: b.inputLatencyMs?.p99,
          peakHeapMB: b.heapPeakMb,
          retainedDeltaMB: b.heapRetainedDeltaMb,
          xssClean: b.xssTriggered === false,
        })),
      };
    }
  }

  const react = { ssr1kRenders: ssrResults, chromeCdp };

  // =========================================================================
  // 13. Complete Bundle Matrix (esbuild min + gzip-9) — All 12 packages + subpaths + WITH antd
  // =========================================================================
  const reactPeers = ['react', 'react-dom', 'react/jsx-runtime'];
  const antdPeers = [...reactPeers, 'antd', '@ant-design/icons', '@ant-design/cssinjs'];

  const bundles = {
    '@aikitstudio/agul-frame-loop': measureEsbuildBundle(repoRoot, 'export * from "./packages/frame-loop/dist/index.js";'),
    '@aikitstudio/agul-highlight': measureEsbuildBundle(repoRoot, 'export * from "./packages/highlight/dist/index.js";'),
    '@aikitstudio/agul-patch': measureEsbuildBundle(repoRoot, 'export * from "./packages/patch/dist/index.js";'),
    '@aikitstudio/agul-desktop': measureEsbuildBundle(repoRoot, 'export * from "./packages/desktop/dist/index.js";'),
    '@aikitstudio/agul-desktop/dynamic-renderer': measureEsbuildBundle(repoRoot, 'export * from "./packages/desktop/dist/dynamic-renderer.js";'),
    '@aikitstudio/agul-canvas': measureEsbuildBundle(repoRoot, 'export * from "./packages/canvas/dist/index.js";'),
    '@aikitstudio/agul-production': measureEsbuildBundle(repoRoot, 'export * from "./packages/production/dist/index.js";'),
    '@aikitstudio/agul-codec': measureEsbuildBundle(repoRoot, 'export * from "./packages/codec/dist/index.js";'),
    '@aikitstudio/agul-codec/crc32c': measureEsbuildBundle(repoRoot, 'export * from "./packages/codec/dist/crc32c.js";'),
    '@aikitstudio/agul-codec/lz4': measureEsbuildBundle(repoRoot, 'export * from "./packages/codec/dist/lz4.js";'),
    '@aikitstudio/agul-codec/rulz': measureEsbuildBundle(repoRoot, 'export * from "./packages/codec/dist/rulz.js";'),
    '@aikitstudio/agul-codec/envelope': measureEsbuildBundle(repoRoot, 'export * from "./packages/codec/dist/envelope.js";'),
    '@aikitstudio/agul-codec/tiles': measureEsbuildBundle(repoRoot, 'export * from "./packages/codec/dist/tiles.js";'),
    '@aikitstudio/agul-markdown': measureEsbuildBundle(repoRoot, 'export * from "./packages/markdown/dist/index.js";'),
    '@aikitstudio/agul-chat': measureEsbuildBundle(repoRoot, 'export * from "./packages/chat/dist/index.js";'),
    '@aikitstudio/agul-chat/tree': measureEsbuildBundle(repoRoot, 'export * from "./packages/chat/dist/tree.js";'),
    '@aikitstudio/agul-chat/compress': measureEsbuildBundle(repoRoot, 'export * from "./packages/chat/dist/compress.js";'),
    '@aikitstudio/agul-core': measureEsbuildBundle(repoRoot, 'export * from "./packages/core/dist/index.js";'),
    '@aikitstudio/agul-react/primitives/MarkdownContent': measureEsbuildBundle(repoRoot, 'export { MarkdownContent } from "./packages/react/dist/primitives/index.js";', reactPeers),
    '@aikitstudio/agul-react/primitives': measureEsbuildBundle(repoRoot, 'export * from "./packages/react/dist/primitives/index.js";', reactPeers),
    '@aikitstudio/agul-react/headless': measureEsbuildBundle(repoRoot, 'export * from "./packages/react/dist/headless/index.js";', reactPeers),
    '@aikitstudio/agul-react/analytics': measureEsbuildBundle(repoRoot, 'export * from "./packages/react/dist/analytics/index.js";', reactPeers),
    '@aikitstudio/agul-react (ChatView, antd external)': measureEsbuildBundle(repoRoot, 'export { ChatView } from "./packages/react/dist/index.js";', antdPeers),
    '@aikitstudio/agul-react (ChatView + antd bundled)': measureEsbuildBundle(repoRoot, 'export { ChatView } from "./packages/react/dist/index.js";', reactPeers),
    '@aikitstudio/agul-react (AGULRenderer + antd bundled)': measureEsbuildBundle(repoRoot, 'export { AGULRenderer } from "./packages/react/dist/index.js";', reactPeers),
    '@aikitstudio/agul-mcp (server bundle, node externals)': measureEsbuildBundle(
      repoRoot,
      'export * from "./packages/mcp/dist/index.js";',
      ['node:*', '@modelcontextprotocol/sdk', '@modelcontextprotocol/node', 'zod'],
    ),
  };

  domWin.close();

  return { core, desktop, canvas, production, mcp, react, bundles };
}
