import { describe, it, expect, vi } from 'vite-plus/test';
import { discoverOidc, pkceChallenge } from './oauth.js';

describe('OAuth helpers', () => {
  it('creates the RFC 7636 PKCE challenge for the standard test vector', async () => {
    const challenge = await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');

    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(challenge).not.toMatch(/[+/=]/);
  });

  it('shares an in-flight discovery request for the same URL', async () => {
    const url = 'https://id.test/oauth-discovery-cache';
    const configuration = { authorization_endpoint: `${url}/authorize`, token_endpoint: `${url}/token` };
    const doFetch = vi.fn(async () => Response.json(configuration));

    const first = discoverOidc(url, doFetch as never);
    const second = discoverOidc(url, doFetch as never);

    expect(second).toBe(first);
    expect(await first).toEqual(configuration);
    expect(await second).toEqual(configuration);
    expect(doFetch).toHaveBeenCalledTimes(1);
  });

  it('evicts failed discovery responses so a later call retries', async () => {
    const url = 'https://id.test/oauth-discovery-failure';
    const doFetch = vi.fn(async () => new Response(null, { status: 404 }));

    await expect(discoverOidc(url, doFetch as never)).rejects.toThrow('OpenID discovery failed: 404');

    await discoverOidc(url, doFetch as never).catch(() => undefined);
    expect(doFetch).toHaveBeenCalledTimes(2);
  });
});
