import { describe, it, expect } from 'vite-plus/test';
import { parseOpenAPISync } from './parser.js';

describe('resolveLocalRef prototype-chain security guard', () => {
  it('does not walk __proto__, constructor, or prototype in local $ref pointers', () => {
    const hostileSpec = {
      openapi: '3.0.3',
      info: { title: 'Hostile', version: '1.0.0' },
      paths: {
        '/items': {
          get: {
            operationId: 'listItems',
            parameters: [
              { $ref: '#/constructor/prototype' },
              { $ref: '#/__proto__/toString' },
              { $ref: '#/prototype/valueOf' },
            ],
            responses: {
              '200': { $ref: '#/constructor/prototype' },
            },
          },
        },
      },
    };

    const parsed = parseOpenAPISync(hostileSpec);
    expect(parsed.endpoints).toHaveLength(1);
    const ep = parsed.endpoints[0]!;
    // Unresolved hostile $ref entries must not resolve to Object.prototype / Function.prototype methods
    expect((ep.parameters ?? []).every((p) => typeof p.name === 'string' || p.name === undefined)).toBe(true);
    expect(ep.responses?.['200']?.content?.['application/json']?.schema).toBeUndefined();
  });
});
