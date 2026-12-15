import type { AxiosInstance } from 'axios';
import {
  buildListApiUrl,
  getDefaultListQueryState,
  parseListQueryBindings,
  withFallbackPagination,
  type ListQueryState,
  type MenuItem,
  type Resource,
} from '@aikitstudio/agul-core';
import { fetchListPage, type ListPage } from './list-page.js';

export interface PreloadResourcesOptions {
  baseUrl: string;
  http: AxiosInstance;
  resources: readonly Resource[];
  menu: readonly MenuItem[];
  activePathname: string;
  mutate: (key: string, data: ListPage, opts?: { revalidate?: boolean }) => Promise<unknown> | unknown;
  /** Minimum ms before re-preloading the same URL. Default: 30_000 ms. */
  ttlMs?: number;
  /** Max concurrent preload requests. Default: 3. */
  concurrency?: number;
  /** Max 1-hop sibling/available resources to preload per navigation. Default: 6. */
  maxResources?: number;
  /** Optional default page size matching `ListView`. */
  defaultPageSize?: number;
  signal?: AbortSignal;
}

const preloadedAt = new Map<string, number>();

export function clearPreloadRegistry(): void {
  preloadedAt.clear();
}

function normalizePath(path: string): string {
  return path.replace(/\/+$/, '') || '/';
}

/**
 * Selects 1-hop neighboring available resources:
 * 1) Siblings in the same menu group as `activePathname` (closest level-1 neighbors),
 * 2) Remaining top-level available resources up to `maxResources`.
 * Always skips the active resource, resources without a `list` endpoint, and endpoints
 * requiring unresolved `{pathParams}`.
 */
export function selectNextLevelResources(
  resources: readonly Resource[],
  menu: readonly MenuItem[],
  activePathname: string,
  maxResources = 6,
): Resource[] {
  const activeNorm = normalizePath(activePathname);
  const byPath = new Map<string, Resource>();
  for (const res of resources) {
    if (!res.list || !res.paths.list) continue;
    if (res.list.apiEndpoint.includes('{') || res.paths.list.includes(':')) continue;
    byPath.set(normalizePath(res.paths.list), res);
  }

  const ordered: Resource[] = [];
  const seen = new Set<string>();
  const pushIfEligible = (res: Resource | undefined) => {
    if (!res || !res.paths.list) return;
    const norm = normalizePath(res.paths.list);
    if (norm === activeNorm || seen.has(res.key)) return;
    seen.add(res.key);
    ordered.push(res);
  };

  // Pass 1: siblings in the active menu group (1-hop neighbors)
  const activeGroup = menu.find((group) =>
    (group.children ?? []).some((item) => normalizePath(item.key) === activeNorm),
  );
  if (activeGroup?.children) {
    for (const item of activeGroup.children) {
      pushIfEligible(byPath.get(normalizePath(item.key)));
      if (ordered.length >= maxResources) return ordered;
    }
  }

  // Pass 2: other available top-level resources in menu order, then resource order
  for (const group of menu) {
    for (const item of group.children ?? []) {
      pushIfEligible(byPath.get(normalizePath(item.key)));
      if (ordered.length >= maxResources) return ordered;
    }
  }
  for (const res of byPath.values()) {
    pushIfEligible(res);
    if (ordered.length >= maxResources) return ordered;
  }

  return ordered;
}

/**
 * Preloads page-1 list responses for 1-hop available resources in parallel with bounded concurrency,
 * populating SWR's cache so clicking neighboring resources renders immediately at 0 ms.
 */
export async function preloadNextLevelResources(options: PreloadResourcesOptions): Promise<string[]> {
  const {
    baseUrl,
    http,
    resources,
    menu,
    activePathname,
    mutate,
    ttlMs = 30_000,
    concurrency = 3,
    maxResources = 6,
    defaultPageSize,
    signal,
  } = options;

  if (!baseUrl || signal?.aborted) return [];
  const targets = selectNextLevelResources(resources, menu, activePathname, maxResources);
  if (targets.length === 0) return [];

  const now = Date.now();
  const queue: Array<{ url: string; rowsPath?: string[] }> = [];
  for (const res of targets) {
    const list = res.list!;
    const bindings = withFallbackPagination(parseListQueryBindings(list.parameters));
    const defaults = getDefaultListQueryState(bindings);
    const state: ListQueryState = defaultPageSize ? { ...defaults, pageSize: defaultPageSize } : defaults;
    const url = buildListApiUrl(baseUrl, list.apiEndpoint, bindings, state, {});
    const last = preloadedAt.get(url);
    if (last !== undefined && now - last < ttlMs) continue;
    preloadedAt.set(url, now);
    queue.push({ url, rowsPath: list.rowsPath });
  }
  if (queue.length === 0) return [];

  const loaded: string[] = [];
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, queue.length));

  const runWorker = async () => {
    while (cursor < queue.length && !signal?.aborted) {
      const item = queue[cursor++];
      try {
        const page = await fetchListPage(http, item.url, item.rowsPath);
        if (signal?.aborted) return;
        await mutate(item.url, page, { revalidate: false });
        loaded.push(item.url);
      } catch {
        // Best-effort preload: clear timestamp so a future navigation can retry
        preloadedAt.delete(item.url);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return loaded;
}

/**
 * Prefetches the next page (`page + 1`) of a server-paginated list into SWR cache.
 */
export async function prefetchListPage(options: {
  url: string;
  http: AxiosInstance;
  rowsPath?: string[];
  mutate: (key: string, data: ListPage, opts?: { revalidate?: boolean }) => Promise<unknown> | unknown;
  ttlMs?: number;
  signal?: AbortSignal;
}): Promise<boolean> {
  const { url, http, rowsPath, mutate, ttlMs = 30_000, signal } = options;
  if (signal?.aborted) return false;
  const now = Date.now();
  const last = preloadedAt.get(url);
  if (last !== undefined && now - last < ttlMs) return false;
  preloadedAt.set(url, now);
  try {
    const page = await fetchListPage(http, url, rowsPath);
    if (signal?.aborted) return false;
    await mutate(url, page, { revalidate: false });
    return true;
  } catch {
    preloadedAt.delete(url);
    return false;
  }
}

/**
 * Resolves a child resource's route path params and query filters from a parent record + current route params.
 */
export function resolveChildParams(
  parentRecord: Record<string, unknown>,
  routeParams: Record<string, string | undefined>,
  paramMap: Record<string, string>,
  fallbackIdParam?: string,
): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const [k, v] of Object.entries(routeParams)) {
    if (v !== undefined && v !== '') resolved[k] = v;
  }
  if (fallbackIdParam && parentRecord.id !== undefined && parentRecord.id !== null) {
    resolved[fallbackIdParam] = String(parentRecord.id);
  }
  for (const [childParam, parentField] of Object.entries(paramMap)) {
    const val = parentRecord[parentField] ?? routeParams[parentField];
    if (val !== undefined && val !== null && String(val) !== '') {
      resolved[childParam] = String(val);
    }
  }
  return resolved;
}

/**
 * Preloads 1-hop child resources of an opened parent record (e.g. Org -> Projects, Project -> Work Items/Agents)
 * in parallel with bounded concurrency into SWR cache.
 */
export async function preloadChildResources(options: {
  parentResource: Resource;
  parentRecord: Record<string, unknown>;
  routeParams: Record<string, string | undefined>;
  resources: readonly Resource[];
  baseUrl: string;
  http: AxiosInstance;
  mutate: (key: string, data: ListPage, opts?: { revalidate?: boolean }) => Promise<unknown> | unknown;
  ttlMs?: number;
  concurrency?: number;
  defaultPageSize?: number;
  signal?: AbortSignal;
}): Promise<string[]> {
  const {
    parentResource,
    parentRecord,
    routeParams,
    resources,
    baseUrl,
    http,
    mutate,
    ttlMs = 30_000,
    concurrency = 3,
    defaultPageSize,
    signal,
  } = options;
  const links = parentResource.childLinks;
  if (!baseUrl || !links?.length || signal?.aborted) return [];

  const byKey = new Map(resources.map((r) => [r.key, r]));
  const now = Date.now();
  const queue: Array<{ url: string; rowsPath?: string[] }> = [];

  for (const link of links) {
    const child = byKey.get(link.childKey);
    if (!child?.list) continue;
    const childParams = resolveChildParams(parentRecord, routeParams, link.paramMap, parentResource.idParam);
    const bindings = withFallbackPagination(parseListQueryBindings(child.list.parameters));
    const defaults = getDefaultListQueryState(bindings);
    const filters = { ...defaults.filters };
    for (const [k, v] of Object.entries(childParams)) {
      if (bindings.some((b) => b.role === 'filter' && b.name === k)) {
        filters[k] = v;
      }
    }
    const state: ListQueryState = {
      ...defaults,
      ...(defaultPageSize ? { pageSize: defaultPageSize } : {}),
      filters,
    };
    const url = buildListApiUrl(baseUrl, child.list.apiEndpoint, bindings, state, childParams);
    if (url.includes('{')) continue;
    const last = preloadedAt.get(url);
    if (last !== undefined && now - last < ttlMs) continue;
    preloadedAt.set(url, now);
    queue.push({ url, rowsPath: child.list.rowsPath });
  }
  if (queue.length === 0) return [];

  const loaded: string[] = [];
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, queue.length));
  const runWorker = async () => {
    while (cursor < queue.length && !signal?.aborted) {
      const item = queue[cursor++];
      try {
        const page = await fetchListPage(http, item.url, item.rowsPath);
        if (signal?.aborted) return;
        await mutate(item.url, page, { revalidate: false });
        loaded.push(item.url);
      } catch {
        preloadedAt.delete(item.url);
      }
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return loaded;
}
