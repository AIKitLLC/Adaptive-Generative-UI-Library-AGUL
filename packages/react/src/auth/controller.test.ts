// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ParsedAPI } from '@aikitstudio/agul-core';
import { useAuthController, type AgulAuthOptions, type AgulAuthState } from './controller.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Host = { token?: string; hostManaged: boolean; onChange?: () => void };

const api = {
  title: 'Pet Store',
  baseUrl: 'http://localhost/api',
  endpoints: [
    {
      operationId: 'listPets',
      method: 'get',
      path: '/pets',
      security: [{ bearerAuth: [] }],
    },
  ],
  securitySchemes: {
    bearerAuth: { type: 'http', scheme: 'bearer' },
  },
} as unknown as ParsedAPI;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function unmountController() {
  if (root) {
    act(() => root?.unmount());
  }
  root = null;
  container?.remove();
  container = null;
}

afterEach(() => {
  unmountController();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

function renderController(
  options: AgulAuthOptions = {},
  host: Host = { hostManaged: false },
  currentApi: ParsedAPI | undefined = api,
) {
  const result: { current: AgulAuthState | undefined } = { current: undefined };

  function Harness() {
    result.current = useAuthController(currentApi, options, host);
    return null;
  }

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(React.createElement(Harness));
  });

  return result;
}

describe('useAuthController', () => {
  it('offers no schemes or sign-in UI when auth is host-managed', () => {
    const result = renderController({ storage: 'memory' }, { hostManaged: true, token: 'host-token' });

    expect(result.current?.hostManaged).toBe(true);
    expect(result.current?.schemes).toEqual({});
    expect(result.current?.required).toBe(false);
    expect(result.current?.signIn).toEqual({ open: false });

    act(() => {
      result.current?.openSignIn('manual');
    });

    expect(result.current?.schemes).toEqual({});
    expect(result.current?.signIn.open).toBe(true);
  });

  it('opens and closes manual sign-in', () => {
    const result = renderController({ storage: 'memory' });

    expect(result.current?.signIn).toEqual({ open: false });

    act(() => {
      result.current?.openSignIn('manual');
    });
    expect(result.current?.signIn).toEqual({ open: true, reason: 'manual' });

    act(() => {
      result.current?.closeSignIn();
    });
    expect(result.current?.signIn).toEqual({ open: false });
  });

  it('stores a credential and updates user and grants without persisting in memory mode', async () => {
    const onChange = vi.fn();
    const result = renderController({ storage: 'memory' }, { hostManaged: false, onChange });

    act(() => {
      result.current?.setCredential('bearerAuth', {
        kind: 'token',
        accessToken: 'fake-access-token',
        scope: 'pets:read pets:write',
      });
    });

    expect(result.current?.credentials.bearerAuth).toMatchObject({
      kind: 'token',
      accessToken: 'fake-access-token',
      scope: 'pets:read pets:write',
    });
    expect(result.current?.user?.name).toBe('Signed in');
    expect(result.current?.grants?.scopes?.has('pets:read')).toBe(true);
    expect(result.current?.grants?.scopes?.has('pets:write')).toBe(true);
    expect(result.current?.grants?.schemes?.has('bearerAuth')).toBe(true);
    expect(result.current?.signIn).toEqual({ open: false });
    expect(onChange).toHaveBeenCalledTimes(1);

    const signed = await result.current?.sign('http://localhost/api/pets');
    expect(signed?.headers.Authorization).toBe('Bearer fake-access-token');

    // Memory storage is not persisted to browser storage.
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
  });

  it('clears credentials on signOut and reload without writing to sessionStorage or localStorage', async () => {
    const onChange = vi.fn();
    const first = renderController({ storage: 'memory' }, { hostManaged: false, onChange });

    act(() => {
      first.current?.setCredential('bearerAuth', {
        kind: 'token',
        accessToken: 'fake-memory-token',
      });
    });
    expect(first.current?.credentials.bearerAuth).toBeDefined();
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);

    // Sign out (reset) clears in-memory state and never writes to browser storage.
    act(() => {
      first.current?.signOut();
    });
    expect(first.current?.credentials).toEqual({});
    expect(first.current?.user).toBeUndefined();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);

    const afterSignOut = await first.current?.sign('http://localhost/api/pets');
    expect(afterSignOut?.headers).toEqual({});

    // Re-store in memory, then simulate a page reload (unmount + fresh controller mount).
    act(() => {
      first.current?.setCredential('bearerAuth', {
        kind: 'token',
        accessToken: 'fake-memory-token-before-reload',
      });
    });
    unmountController();

    const reloaded = renderController({ storage: 'memory' });
    expect(reloaded.current?.credentials).toEqual({});
    expect(reloaded.current?.user).toBeUndefined();
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
  });

  it('marks 401 as expired when credentials exist and required when none do', async () => {
    const noCreds = renderController({ storage: 'memory' });

    let recovered = false;
    await act(async () => {
      recovered = (await noCreds.current?.onUnauthorized('http://localhost/api/pets')) ?? false;
    });

    expect(recovered).toBe(false);
    expect(noCreds.current?.signIn).toEqual({ open: true, reason: 'required' });

    unmountController();

    const withCreds = renderController({ storage: 'memory' });
    act(() => {
      withCreds.current?.setCredential('bearerAuth', { kind: 'token', accessToken: 'fake-old-token' });
    });

    let recoveredWithCreds = true;
    await act(async () => {
      recoveredWithCreds = (await withCreds.current?.onUnauthorized('http://localhost/api/pets')) ?? true;
    });

    expect(recoveredWithCreds).toBe(false);
    expect(withCreds.current?.signIn).toEqual({ open: true, reason: 'expired' });
  });
});
