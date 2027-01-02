import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vite-plus/test';
import { escapeHtml, renderView, renderViewDom } from './render.js';
import { generateUIFromOpenAPI } from '../generate-ui.js';
import { AGUL_PACKAGE_CATALOG } from '../principles.js';

const spec = {
  openapi: '3.0.0',
  info: { title: 'Orders <script>', version: '2.1.0' },
  servers: [{ url: 'https://api.example.test' }],
  paths: {
    '/orders': {
      get: {
        operationId: 'listOrders',
        tags: ['orders'],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { schema: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, amount: { type: 'number' } } } } } },
          },
        },
      },
    },
  },
};

describe('renderView', () => {
  it('shows title, resources, fields and decisions from a real result', async () => {
    const html = renderView(await generateUIFromOpenAPI(spec));
    expect(html).toContain('v2.1.0');
    expect(html).toContain('https://api.example.test');
    expect(html).toContain('Resources');
    expect(html).toContain('amount');
    expect(html).toContain('listOrders');
    expect(html).toContain('AGULRenderer');
  });

  it('escapes text from the spec', async () => {
    const html = renderView(await generateUIFromOpenAPI(spec));
    expect(html).not.toContain('<script>');
    expect(html).toContain('Orders &lt;script&gt;');
  });

  it('handles a missing result', () => {
    expect(renderView(undefined)).toContain('No UI was generated');
    expect(escapeHtml(`"a"&'b'`)).toBe('&quot;a&quot;&amp;&#39;b&#39;');
  });

  it('uses zero innerHTML sinks in main.ts and keeps SSOT catalog summaries accurate', () => {
    const mainSrc = readFileSync(resolve(import.meta.dirname, 'main.ts'), 'utf8');
    expect(mainSrc).not.toMatch(/\.innerHTML\s*=/);
    expect(mainSrc).toContain("version: '0.2.0'");
    expect(typeof renderViewDom).toBe('function');

    const prod = AGUL_PACKAGE_CATALOG.find((p) => p.name === '@aikitstudio/agul-production');
    const canvas = AGUL_PACKAGE_CATALOG.find((p) => p.name === '@aikitstudio/agul-canvas');
    expect(prod?.summary).toContain('createTaskList');
    expect(prod?.summary).not.toMatch(/circuit breaker/i);
    expect(canvas?.summary).toContain('createBoard');
  });
});
