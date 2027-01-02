/** Hostnames a local server answers to by default. Blocks DNS rebinding from web pages. */
export const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

const FORBIDDEN_HOST_RE = /[\s@/\\?#]/;
const PORT_RE = /^\d{1,5}$/;

/**
 * Strictly parses the hostname from an HTTP `Host` header without its port; IPv6 keeps its brackets.
 * Rejects userinfo (`localhost:3333@evil.com`), malformed ports (`localhost:bad:port`), paths, and whitespace.
 */
export function hostnameOf(hostHeader: string | undefined): string | undefined {
  if (!hostHeader) return undefined;
  const value = hostHeader.trim();
  if (!value || FORBIDDEN_HOST_RE.test(value)) return undefined;

  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end === -1) return undefined;
    const rest = value.slice(end + 1);
    if (rest) {
      if (!rest.startsWith(':')) return undefined;
      const portStr = rest.slice(1);
      if (!PORT_RE.test(portStr) || Number(portStr) > 65535) return undefined;
    }
  } else {
    const firstColon = value.indexOf(':');
    if (firstColon !== -1) {
      if (value.indexOf(':', firstColon + 1) !== -1) return undefined;
      const portStr = value.slice(firstColon + 1);
      if (!PORT_RE.test(portStr) || Number(portStr) > 65535) return undefined;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(`http://${value}`);
  } catch {
    return undefined;
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
    return undefined;
  }
  return parsed.hostname.toLowerCase() || undefined;
}

export function isAllowedHost(hostHeader: string | undefined, allowedHostnames: readonly string[]): boolean {
  const hostname = hostnameOf(hostHeader);
  return !!hostname && allowedHostnames.some((allowed) => allowed.toLowerCase() === hostname);
}

/**
 * Validates the HTTP `Origin` header to block browser CSRF / DNS-rebinding attacks against local MCP HTTP servers.
 * - Missing `Origin` (`undefined`) is permitted for non-browser CLI/MCP clients.
 * - Any present `Origin` (including `'null'` or `''`) must be an `http:` or `https:` URL whose hostname is allowed.
 */
export function isAllowedOrigin(originHeader: string | undefined, allowedHostnames: readonly string[]): boolean {
  if (originHeader === undefined) return true;
  const trimmed = originHeader.trim();
  if (!trimmed || trimmed === 'null') return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username !== '' || parsed.password !== '' || parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
    return false;
  }
  const hostname = parsed.hostname.toLowerCase();
  return !!hostname && allowedHostnames.some((allowed) => allowed.toLowerCase() === hostname);
}
