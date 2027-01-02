import { describe, it, expect } from 'vite-plus/test';
import { hostnameOf, isAllowedHost, isAllowedOrigin, LOOPBACK_HOSTNAMES } from './host-check.js';

describe('host check', () => {
  it('reads the hostname without the port', () => {
    expect(hostnameOf('localhost:3333')).toBe('localhost');
    expect(hostnameOf('[::1]:3333')).toBe('[::1]');
    expect(hostnameOf('Example.TEST')).toBe('example.test');
    expect(hostnameOf(undefined)).toBeUndefined();
  });

  it('rejects userinfo, malformed ports, and path injection in Host headers', () => {
    expect(hostnameOf('localhost:3333@evil.com')).toBeUndefined();
    expect(hostnameOf('localhost@evil.com')).toBeUndefined();
    expect(hostnameOf('localhost:bad:port')).toBeUndefined();
    expect(hostnameOf('localhost:99999')).toBeUndefined();
    expect(hostnameOf('localhost/evil')).toBeUndefined();
    expect(hostnameOf('[::1]:bad')).toBeUndefined();
    expect(isAllowedHost('localhost:3333@evil.com', LOOPBACK_HOSTNAMES)).toBe(false);
    expect(isAllowedHost('localhost:bad:port', LOOPBACK_HOSTNAMES)).toBe(false);
  });

  it('allows loopback names and blocks others', () => {
    expect(isAllowedHost('127.0.0.1:3333', LOOPBACK_HOSTNAMES)).toBe(true);
    expect(isAllowedHost('[::1]:80', LOOPBACK_HOSTNAMES)).toBe(true);
    expect(isAllowedHost('evil.example:3333', LOOPBACK_HOSTNAMES)).toBe(false);
    expect(isAllowedHost(undefined, LOOPBACK_HOSTNAMES)).toBe(false);
  });

  it('allows an extra hostname when listed', () => {
    expect(isAllowedHost('agul.tunnel.test', [...LOOPBACK_HOSTNAMES, 'agul.tunnel.test'])).toBe(true);
  });

  it('enforces Origin header allowlist against CSRF / DNS rebinding', () => {
    expect(isAllowedOrigin(undefined, LOOPBACK_HOSTNAMES)).toBe(true);
    expect(isAllowedOrigin('http://localhost:3333', LOOPBACK_HOSTNAMES)).toBe(true);
    expect(isAllowedOrigin('https://127.0.0.1:8443', LOOPBACK_HOSTNAMES)).toBe(true);
    expect(isAllowedOrigin('http://[::1]:3333', LOOPBACK_HOSTNAMES)).toBe(true);
    expect(isAllowedOrigin('null', LOOPBACK_HOSTNAMES)).toBe(false);
    expect(isAllowedOrigin('', LOOPBACK_HOSTNAMES)).toBe(false);
    expect(isAllowedOrigin('https://evil.example', LOOPBACK_HOSTNAMES)).toBe(false);
    expect(isAllowedOrigin('http://localhost:3333@evil.example', LOOPBACK_HOSTNAMES)).toBe(false);
    expect(isAllowedOrigin('javascript:alert(1)', LOOPBACK_HOSTNAMES)).toBe(false);
    expect(isAllowedOrigin('http://localhost:3333/path', LOOPBACK_HOSTNAMES)).toBe(false);
  });
});
