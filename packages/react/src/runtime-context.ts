import React from 'react';
import type { AxiosInstance } from 'axios';
import type { Resource, SchemaObject } from '@aikitstudio/agul-core';

export interface AgulRuntime {
  baseUrl: string;
  schemas: Record<string, SchemaObject>;
  http: AxiosInstance;
  /** Pathname under which the generated routes are mounted ('' at the router root). */
  routeBase: string;
  /** `fetch` with AGUL's auth headers and proxy applied — for streaming responses axios can't read incrementally. */
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Optional default page size for generated `ListView` tables. */
  defaultPageSize?: number;
  /** Optional SWR dedupe / freshness TTL in ms for list data & next-page prefetch. Default: 30_000. */
  dataCacheTtlMs?: number;
  /** All planned resources in the active app (used for multi-level breadcrumbs and child drill-down). */
  resources?: readonly Resource[];
  /** Whether 1-hop child/adjacent preloading is enabled (default true). */
  preloadNextLevel?: boolean;
  /** Max concurrent preload requests (default 3). */
  preloadConcurrency?: number;
}

export type AgulChatRuntime = Pick<AgulRuntime, 'baseUrl' | 'schemas' | 'routeBase' | 'fetch'>;

const DEFAULT_CHAT_RUNTIME: AgulChatRuntime = {
  baseUrl: '',
  schemas: {},
  routeBase: '',
  fetch: (url, init) => fetch(url, init),
};

export const RuntimeContext = React.createContext<AgulRuntime | null>(null);

export const AgulRuntimeProvider = RuntimeContext.Provider as React.Provider<AgulRuntime>;

/**
 * Lightweight runtime reader for `ChatView` that shares `RuntimeContext` without pulling
 * `axios`, `swr`, or `react-router-dom` into standalone chat bundles.
 */
export function useAgulChatRuntime(): AgulChatRuntime {
  return React.useContext(RuntimeContext) ?? DEFAULT_CHAT_RUNTIME;
}
