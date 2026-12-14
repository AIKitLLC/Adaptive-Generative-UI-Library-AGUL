import { describe, it, expect, beforeEach, vi } from 'vite-plus/test';
import { fetchSpecWithCache, clearSpecCache } from './spec-cache.js';

describe('fetchSpecWithCache', () => {
  beforeEach(async () => {
    await clearSpecCache();
    vi.restoreAllMocks();
  });

  it('serves fresh hits from Tier-1 in-memory LRU cache without re-fetching', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ openapi: '3.0.3', info: { title: 'Pets', version: '1.0' }, paths: {} }), {
        status: 200,
        headers: { etag: '"v1"' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const parse = async (t: string) => JSON.parse(t) as Record<string, unknown>;

    const first = await fetchSpecWithCache('https://api.example.test/pets.json', parse, { ttlMs: 60_000 });
    const second = await fetchSpecWithCache('https://api.example.test/pets.json', parse, { ttlMs: 60_000 });

    expect(first).toBe(second);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('revalidates stale entries with If-None-Match and handles 304 Not Modified', async () => {
    let call = 0;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      call += 1;
      if (call === 1) {
        return new Response(JSON.stringify({ openapi: '3.0.3', info: { title: 'Pets', version: '1' }, paths: {} }), {
          status: 200,
          headers: { etag: '"etag-1"' },
        });
      }
      expect((init?.headers as Record<string, string>)?.['If-None-Match']).toBe('"etag-1"');
      return new Response(null, { status: 304 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const parse = async (t: string) => JSON.parse(t) as Record<string, unknown>;

    const first = await fetchSpecWithCache('https://api.example.test/etag.json', parse, { ttlMs: 0 });
    const warmHits: Record<string, unknown>[] = [];
    const second = await fetchSpecWithCache('https://api.example.test/etag.json', parse, {
      ttlMs: 0,
      onWarmHit: (s) => warmHits.push(s),
    });

    expect(warmHits).toHaveLength(1);
    expect(second).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('respects Cache-Control: no-store and skips caching', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ openapi: '3.0.3', info: { title: 'Secret', version: '1' }, paths: {} }), {
        status: 200,
        headers: { 'cache-control': 'private, no-store' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const parse = async (t: string) => JSON.parse(t) as Record<string, unknown>;

    await fetchSpecWithCache('https://api.example.test/nostore.json', parse, { ttlMs: 60_000 });
    await fetchSpecWithCache('https://api.example.test/nostore.json', parse, { ttlMs: 60_000 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('clears cached specs via clearSpecCache()', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ openapi: '3.0.3', info: { title: 'Clear', version: '1' }, paths: {} }), {
        status: 200,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const parse = async (t: string) => JSON.parse(t) as Record<string, unknown>;

    await fetchSpecWithCache('https://api.example.test/clear.json', parse, { ttlMs: 60_000 });
    await clearSpecCache();
    await fetchSpecWithCache('https://api.example.test/clear.json', parse, { ttlMs: 60_000 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
