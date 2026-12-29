import React from 'react';
import { useLocation, useNavigate, type NavigateOptions } from 'react-router-dom';
import { useSWRConfig } from 'swr';
import { buildApiUrl, type Resource } from '@aikitstudio/agul-core';
import { agulHttp } from './http/client.js';
import { AgulRuntimeProvider, RuntimeContext, type AgulRuntime } from './runtime-context.js';

export { AgulRuntimeProvider, type AgulRuntime };

const DEFAULT_RUNTIME: AgulRuntime = {
  baseUrl: '',
  schemas: {},
  http: agulHttp,
  routeBase: '',
  fetch: (url, init) => fetch(url, init),
};

export function useAgulRuntime(): AgulRuntime {
  return React.useContext(RuntimeContext) ?? DEFAULT_RUNTIME;
}

export function useAgulFetcher() {
  const { http } = useAgulRuntime();
  return React.useCallback((url: string) => http.get(url).then((res) => res.data), [http]);
}

/**
 * `navigate()` for generated paths, prefixed with the mount point when AGUL is nested in a host router.
 * The current query string is kept: AGUL doesn't use it, the host page may (e.g. `?spec=`, `?tenant=`).
 */
export function useAgulNavigate() {
  const navigate = useNavigate();
  const { search } = useLocation();
  const { routeBase } = useAgulRuntime();
  return React.useCallback(
    (to: string | number, options?: NavigateOptions) => {
      if (typeof to === 'number') navigate(to);
      else navigate({ pathname: `${routeBase}${to}`, search }, options);
    },
    [navigate, routeBase, search],
  );
}

/** Revalidates every cached page/filter variant of a resource's list (scoped to the given path params). */
export function useRevalidateList(resource: Resource) {
  const { mutate } = useSWRConfig();
  const { baseUrl } = useAgulRuntime();
  return React.useCallback(
    async (pathParams: Record<string, string | undefined> = {}) => {
      if (!resource.list) return;
      const url = buildApiUrl(baseUrl, resource.list.apiEndpoint, pathParams);
      const prefix = url.includes('{') ? url.slice(0, url.indexOf('{')) : url;
      await mutate((key) => typeof key === 'string' && key.startsWith(prefix));
    },
    [mutate, baseUrl, resource.list],
  );
}
