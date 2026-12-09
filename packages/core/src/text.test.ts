import { describe, it, expect } from 'vite-plus/test';
import { PATH_PARAM, trimTrailingSlashes } from './text.js';
import { parseOpenAPISync } from './parser.js';
import { planUi } from './decisions.js';
import { fillPathParams, generateRoutes, joinUrl } from './generator.js';
import { toRouterPath } from './resources.js';
import { resolveDisplay } from './display.js';

// each case took seconds with the old regexes; these bounds leave a wide margin
const fast = (run: () => unknown) => {
  const started = performance.now();
  run();
  expect(performance.now() - started).toBeLessThan(1000);
};
const pick = (chars: string, length: number) =>
  Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');

describe('trimTrailingSlashes', () => {
  it('matches the old regex', () => {
    for (let index = 0; index < 5000; index += 1) {
      const text = pick('/a\n', Math.floor(Math.random() * 8));
      expect(trimTrailingSlashes(text)).toBe(text.replace(/\/+$/, ''));
    }
  });

  it('is linear on a long run of slashes', () => {
    fast(() => expect(trimTrailingSlashes(`a${'/'.repeat(200_000)}b`)).toHaveLength(200_002));
  });
});

describe('PATH_PARAM', () => {
  it('matches what the old pattern matched for well-formed paths', () => {
    expect('/pet/{petId}/toys/{toyId}'.replace(PATH_PARAM, ':$1')).toBe('/pet/:petId/toys/:toyId');
    expect(toRouterPath('/a/{b}')).toBe('/a/:b');
  });

  it('is linear on open braces', () => {
    fast(() => toRouterPath(`${'/{'.repeat(100_000)}x`));
    fast(() => fillPathParams(`${'{'.repeat(100_000)}x`, {}));
  });
});

describe('untrusted specs stay fast', () => {
  const spec = (paths: Record<string, unknown>, url = 'https://api.example.com') => ({
    openapi: '3.0.3',
    info: { title: 'Slow', version: '1' },
    servers: [{ url }],
    paths,
  });
  const get = { get: { responses: { '200': { description: 'ok' } } } };

  it('parses a server URL full of slashes or braces', () => {
    fast(() => expect(parseOpenAPISync(spec({}, `https://a${'/'.repeat(100_000)}x`)).baseUrl).toHaveLength(100_010));
    fast(() => parseOpenAPISync(spec({}, `https://a/${'{'.repeat(100_000)}x`)));
  });

  it('plans and routes path keys full of slashes, braces or /:', () => {
    const api = parseOpenAPISync(
      spec({ [`/a${'/'.repeat(60_000)}x`]: get, [`${'/{'.repeat(30_000)}x`]: get, [`/b${'/:'.repeat(50_000)}`]: get }),
    );
    fast(() => generateRoutes(api, planUi(api)));
  });

  it('joins a base URL that ends in many slashes', () => {
    expect(joinUrl('https://h/v2//', '/pet')).toBe('https://h/v2/pet');
    fast(() => joinUrl(`https://h${'/'.repeat(100_000)}x`, 'pet'));
  });
});

describe('huge API values', () => {
  it('guesses image and email only for sensible lengths', () => {
    expect(resolveDisplay('link', undefined, 'https://x.io/a.png?s=1').kind).toBe('image');
    expect(resolveDisplay('contact', undefined, 'ann@example.com').kind).toBe('email');
    fast(() => expect(resolveDisplay('link', undefined, `https://x.io/${'.png?'.repeat(50_000)}\n`).kind).toBe('url'));
    fast(() => expect(resolveDisplay('contact', undefined, `a@${'a.'.repeat(50_000)}\n`).kind).toBe('text'));
  });
});
