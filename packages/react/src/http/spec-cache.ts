/**
 * Two-tier OpenAPI spec cache for browser sessions:
 * - Tier 1: In-memory LRU Map (sub-millisecond switches between specs in the same session).
 * - Tier 2: Browser IndexedDB (`agul-spec-cache-v1`) with TTL + ETag revalidation across reloads.
 *
 * Strictly zero external dependencies (~1 KB gzipped) and degrades gracefully to plain `fetch`
 * whenever IndexedDB is unavailable (SSR, private browsing, or restricted sandboxes).
 */

export interface CachedSpecEntry {
  url: string;
  spec: Record<string, unknown>;
  etag?: string;
  storedAt: number;
}

const DB_NAME = 'agul-spec-cache-v1';
const STORE_NAME = 'specs';
const MAX_MEM_ENTRIES = 16;
const DEFAULT_TTL_MS = 5 * 60 * 1000;

const memCache = new Map<string, CachedSpecEntry>();

function memGet(url: string): CachedSpecEntry | undefined {
  const hit = memCache.get(url);
  if (!hit) return undefined;
  // Touch LRU order
  memCache.delete(url);
  memCache.set(url, hit);
  return hit;
}

function memSet(entry: CachedSpecEntry): void {
  if (memCache.has(entry.url)) memCache.delete(entry.url);
  memCache.set(entry.url, entry);
  while (memCache.size > MAX_MEM_ENTRIES) {
    const oldest = memCache.keys().next().value;
    if (oldest !== undefined) memCache.delete(oldest);
  }
}

function canUseIdb(): boolean {
  return typeof indexedDB !== 'undefined' && typeof window !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'url' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    } catch (err) {
      reject(err);
    }
  });
}

async function idbGet(url: string): Promise<CachedSpecEntry | undefined> {
  if (!canUseIdb()) return undefined;
  let db: IDBDatabase | undefined;
  try {
    db = await openDb();
    return await new Promise((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(url);
      req.onsuccess = () => resolve(req.result as CachedSpecEntry | undefined);
      req.onerror = () => resolve(undefined);
    });
  } catch {
    return undefined;
  } finally {
    db?.close();
  }
}

async function idbPut(entry: CachedSpecEntry): Promise<void> {
  if (!canUseIdb()) return;
  let db: IDBDatabase | undefined;
  try {
    db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
      const countReq = store.count();
      countReq.onsuccess = () => {
        if (countReq.result > MAX_MEM_ENTRIES) {
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const items = (allReq.result as CachedSpecEntry[]).sort((a, b) => a.storedAt - b.storedAt);
            const drop = items.slice(0, items.length - MAX_MEM_ENTRIES);
            for (const item of drop) store.delete(item.url);
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore quota / private-mode IndexedDB errors
  } finally {
    db?.close();
  }
}

/** Clears both in-memory and IndexedDB cached OpenAPI specs. */
export async function clearSpecCache(): Promise<void> {
  memCache.clear();
  if (!canUseIdb()) return;
  let db: IDBDatabase | undefined;
  try {
    db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  } finally {
    db?.close();
  }
}

export async function fetchSpecWithCache(
  fetchUrl: string,
  parseText: (text: string) => Promise<Record<string, unknown>>,
  options: { ttlMs?: number; onWarmHit?: (spec: Record<string, unknown>) => void } = {},
): Promise<Record<string, unknown>> {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = Date.now();

  const warm = memGet(fetchUrl) ?? (await idbGet(fetchUrl));
  if (warm) {
    memSet(warm);
    if (now - warm.storedAt < ttlMs) {
      return warm.spec;
    }
    // Stale-while-revalidate: surface cached spec immediately, refresh in background below.
    options.onWarmHit?.(warm.spec);
  }

  const headers: Record<string, string> = {};
  if (warm?.etag) headers['If-None-Match'] = warm.etag;

  const response = await fetch(fetchUrl, Object.keys(headers).length ? { headers } : undefined);
  if (response.status === 304 && warm) {
    const refreshed: CachedSpecEntry = { ...warm, storedAt: Date.now() };
    memSet(refreshed);
    void idbPut(refreshed);
    return refreshed.spec;
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch spec: ${response.status}`);
  }

  const text = await response.text();
  const spec = await parseText(text);
  const cc = response.headers.get('cache-control') ?? '';
  if (!/no-store/i.test(cc)) {
    const entry: CachedSpecEntry = {
      url: fetchUrl,
      spec,
      etag: response.headers.get('etag') ?? undefined,
      storedAt: Date.now(),
    };
    memSet(entry);
    void idbPut(entry);
  }
  return spec;
}
