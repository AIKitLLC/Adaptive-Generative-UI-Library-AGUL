import { describe, it, expect, beforeEach, vi } from 'vite-plus/test';
import type { AxiosInstance } from 'axios';
import type { MenuItem, Resource } from '@aikitstudio/agul-core';
import {
  clearPreloadRegistry,
  preloadChildResources,
  preloadNextLevelResources,
  selectNextLevelResources,
} from './preload.js';
import { toListPage } from './list-page.js';

function makeResource(key: string, apiEndpoint: string, path: string): Resource {
  return {
    key,
    label: key,
    tag: 'default',
    paths: { list: path },
    list: {
      operationId: `list_${key}`,
      method: 'GET',
      apiEndpoint,
      parameters: [],
    },
  } as unknown as Resource;
}

describe('list-page & 1-hop next-level resource preloader', () => {
  beforeEach(() => {
    clearPreloadRegistry();
  });

  it('parses standard pagination envelopes and X-Total-Count header', () => {
    expect(toListPage({ data: [{ id: 1 }], pagination: { total: 42 } }, undefined)).toEqual({
      rows: [{ id: 1 }],
      total: 42,
    });
    expect(toListPage({ items: [{ id: 2 }], meta: { totalCount: 99 } }, undefined)).toEqual({
      rows: [{ id: 2 }],
      total: 99,
    });
    expect(toListPage([{ id: 3 }], '15')).toEqual({
      rows: [{ id: 3 }],
      total: 15,
    });
  });

  it('prioritizes 1-hop siblings in the active menu group and skips parameterized or active routes', () => {
    const resources = [
      makeResource('pets', '/pets', '/pets'),
      makeResource('orders', '/orders', '/orders'),
      makeResource('users', '/users', '/users'),
      makeResource('tenantItems', '/tenants/{tenantId}/items', '/tenants/:tenantId/items'),
      makeResource('invoices', '/invoices', '/invoices'),
    ];
    const menu: MenuItem[] = [
      { key: 'g-store', label: 'Store', children: [{ key: '/pets', label: 'Pets' }, { key: '/orders', label: 'Orders' }] },
      { key: 'g-admin', label: 'Admin', children: [{ key: '/users', label: 'Users' }, { key: '/invoices', label: 'Invoices' }] },
    ];

    const selected = selectNextLevelResources(resources, menu, '/pets', 3);
    expect(selected.map((r) => r.key)).toEqual(['orders', 'users', 'invoices']);
  });

  it('preloads 1-hop resources in parallel with bounded concurrency and deduplicates within TTL', async () => {
    const resources = [
      makeResource('a', '/a', '/a'),
      makeResource('b', '/b', '/b'),
      makeResource('c', '/c', '/c'),
      makeResource('d', '/d', '/d'),
    ];
    const menu: MenuItem[] = [
      { key: 'g1', label: 'Main', children: resources.map((r) => ({ key: r.paths.list!, label: r.label })) },
    ];

    let inFlight = 0;
    let peakInFlight = 0;
    const getMock = vi.fn(async (url: string) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight -= 1;
      return { data: { items: [{ id: url }], total: 1 }, headers: {} };
    });
    const http = { get: getMock } as unknown as AxiosInstance;
    const mutated: string[] = [];
    const mutate = vi.fn((key: string) => {
      mutated.push(key);
    });

    const first = await preloadNextLevelResources({
      baseUrl: 'https://api.example.test',
      http,
      resources,
      menu,
      activePathname: '/a',
      mutate,
      concurrency: 2,
      ttlMs: 60_000,
    });

    expect(first).toHaveLength(3);
    expect(peakInFlight).toBeLessThanOrEqual(2);
    expect(mutated).toHaveLength(3);

    // Second call within TTL skips all already-warm URLs
    const second = await preloadNextLevelResources({
      baseUrl: 'https://api.example.test',
      http,
      resources,
      menu,
      activePathname: '/a',
      mutate,
      concurrency: 2,
      ttlMs: 60_000,
    });
    expect(second).toHaveLength(0);
    expect(getMock).toHaveBeenCalledTimes(3);
  });

  it('preloads 1-hop child resources of an opened parent record (org -> projects -> work-items)', async () => {
    const orgs = {
      ...makeResource('/orgs', '/orgs', '/orgs'),
      idParam: 'orgId',
      childKeys: ['/orgs/{orgId}/projects'],
      childLinks: [
        { parentKey: '/orgs', childKey: '/orgs/{orgId}/projects', label: 'Projects', paramMap: { orgId: 'id' } },
      ],
    } as Resource;
    const projects = makeResource('/orgs/{orgId}/projects', '/orgs/{orgId}/projects', '/orgs/:orgId/projects');
    const getMock = vi.fn(async (url: string) => ({ data: { items: [{ url }], total: 1 }, headers: {} }));
    const http = { get: getMock } as unknown as AxiosInstance;
    const mutated: string[] = [];

    const loaded = await preloadChildResources({
      parentResource: orgs,
      parentRecord: { id: 'org-42', name: 'AI Kit' },
      routeParams: { orgId: 'org-42' },
      resources: [orgs, projects],
      baseUrl: 'https://api.example.test',
      http,
      mutate: (k) => { mutated.push(k); },
    });

    expect(loaded).toEqual(['https://api.example.test/orgs/org-42/projects?_page=1&_limit=10']);
    expect(mutated).toEqual(['https://api.example.test/orgs/org-42/projects?_page=1&_limit=10']);
  });
});
