// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vite-plus/test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ParsedAPI } from '@aikitstudio/agul-core';
import { AgulSessionStore } from './session.js';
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

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  root = null;
  container?.remove();
  container = null;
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

  it('stores a credential and updates user and grants', () => {
    const result = renderController({ storage: 'memory' });

    act(() => {
      result.current?.setCredential('bearerAuth', {
        kind: 'token',
        accessToken: 'access-token',
        scope: 'pets:read pets:write',
      });
    });

    expect(result.current?.credentials.bearerAuth).toMatchObject({
      kind: 'token',
      accessToken: 'access-token',
      scope: 'pets:read pets:write',
    });
    expect(result.current?.user?.name).toBe('Signed in');
    expect(result.current?.grants?.scopes.has('pets:read')).toBe(true);
    expect(result.current?.grants?.scopes.has('pets:write')).toBe(true);
    expect(result.current?.grants?.schemes.has('bearerAuth')).toBe(true);
    expect(result.current?.signIn).toEqual({ open: false });

    // Memory storage is not persisted to sessionStorage.
    const store = new AgulSessionStore('agul:auth:test-memory-check', 'memory');
    expect(store.get()).toEqual({});
  });

  it('marks 401 as expired when credentials exist and required when none do', async () => {
    const noCreds = renderController({ storage: 'memory' });

    let recovered = false;
    await act(async () => {
      recovered = (await noCreds.current?.onUnauthorized('http://localhost/api/pets')) ?? false;
    });

    expect(recovered).toBe(false);
    expect(noCreds.current?.signIn).toEqual({ open: true, reason: 'required' });

    // Separate render with existing credentials.
    if (root) {
      act(() => root?.unmount());
      root = null;
      container?.remove();
      container = null;
    }

    const withCreds = renderController({ storage: 'memory' });
    act(() => {
      withCreds.current?.setCredential('bearerAuth', { kind: 'token', accessToken: 'old-token' });
    });

    let recoveredWithCreds = true;
    await act(async () => {
      recoveredWithCreds = (await withCreds.current?.onUnauthorized('http://localhost/api/pets')) ?? true;
    });

    expect(recoveredWithCreds).toBe(false);
    expect(withCreds.current?.signIn).toEqual({ open: true, reason: 'expired' });
  });
});
