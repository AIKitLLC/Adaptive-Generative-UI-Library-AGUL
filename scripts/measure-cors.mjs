#!/usr/bin/env node
// Measures CORS preflight behavior for the real-world specs listed in scripts/real-world-specs.txt.
// Usage: node scripts/measure-cors.mjs <dir-with-json-or-yaml-specs> [--json]
import { readdirSync, readFileSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { load as loadYaml } from 'js-yaml';

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: node scripts/measure-cors.mjs <spec-dir> [--json]');
  process.exit(1);
}

function load(file) {
  const text = readFileSync(file, 'utf8');
  return ['.yaml', '.yml'].includes(extname(file)) ? loadYaml(text) : JSON.parse(text);
}

function isPlaceholderHost(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'your-domain.atlassian.net' || host.includes('your-domain') || host === 'example.com' || host.endsWith('.example.com') || host === 'localhost';
  } catch {
    return false;
  }
}
function firstAbsoluteHttpsServer(spec) {
  // OpenAPI 3: servers[].url
  if (Array.isArray(spec?.servers)) {
    for (const server of spec.servers) {
      const url = typeof server?.url === 'string' ? server.url.trim() : '';
      if (url.includes('{')) continue; // template URL, not directly callable
      if (isPlaceholderHost(url)) continue; // placeholder host, not directly callable
      if (url.startsWith('https://')) return url;
      if (/^https?:\/\//i.test(url)) continue; // non-https absolute, skip per issue
    }
    // If servers exist but none absolute https, report relative/template/placeholder if present
    const first = spec.servers[0]?.url;
    if (typeof first === 'string' && first.trim()) {
      const value = first.trim();
      if (value.includes('{') || isPlaceholderHost(value)) return { template: value };
      if (!/^https?:\/\//i.test(value)) return { relative: value };
    }
  }

  // Swagger 2: host + basePath + schemes
  if (typeof spec?.host === 'string' && spec.host.trim()) {
    const schemes = Array.isArray(spec.schemes) ? spec.schemes : ['https'];
    const scheme = schemes.includes('https') ? 'https' : schemes[0];
    const basePath = typeof spec.basePath === 'string' ? spec.basePath : '';
    const url = `${scheme}://${spec.host.trim()}${basePath}`;
    if (url.includes('{')) return { relative: url };
    if (url.startsWith('https://')) return url;
    return { nonHttps: url };
  }

  // Swagger 2 without host but with basePath (self-hosted)
  if (typeof spec?.basePath === 'string' && spec.basePath.trim()) {
    return { relative: spec.basePath.trim() };
  }

  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function measureCors(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'OPTIONS',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'Origin': 'https://example.test',
        'Access-Control-Request-Method': 'GET',
      },
    });
    const allowOrigin = res.headers.get('access-control-allow-origin') ?? '';
    const allowMethods = res.headers.get('access-control-allow-methods') ?? '';
    const allowHeaders = res.headers.get('access-control-allow-headers') ?? '';
    return {
      status: res.status,
      allowOrigin: allowOrigin || '(none)',
      allowMethods: allowMethods || '(none)',
      allowHeaders: allowHeaders || '(none)',
    };
  } catch (err) {
    return {
      status: 'error',
      allowOrigin: '(none)',
      allowMethods: '(none)',
      allowHeaders: '(none)',
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timeout);
  }
}

const rows = [];
const files = readdirSync(dir).filter((name) => /\.(json|ya?ml)$/.test(name)).sort();

for (const name of files) {
  const file = join(dir, name);
  let spec;
  try {
    spec = load(file);
  } catch (err) {
    rows.push({ spec: name, server: '(parse error)', status: 'error', allowOrigin: '(none)', allowMethods: '(none)', allowHeaders: '(none)' });
    continue;
  }

  const server = firstAbsoluteHttpsServer(spec);
  if (!server) {
    rows.push({ spec: name, server: '(none)', status: 'n/a', allowOrigin: 'self-hosted, n/a', allowMethods: '', allowHeaders: '' });
    continue;
  }
  if (typeof server === 'object' && server.template) {
    rows.push({ spec: name, server: server.template, status: 'n/a', allowOrigin: 'templated URL, n/a', allowMethods: '', allowHeaders: '' });
    continue;
  }
  if (typeof server === 'object' && server.relative) {
    rows.push({ spec: name, server: server.relative, status: 'n/a', allowOrigin: 'self-hosted, n/a', allowMethods: '', allowHeaders: '' });
    continue;
  }
  if (typeof server === 'object' && server.nonHttps) {
    rows.push({ spec: name, server: server.nonHttps, status: 'n/a', allowOrigin: 'non-https, n/a', allowMethods: '', allowHeaders: '' });
    continue;
  }

  // Rate limit: 1 request per second, no credentials.
  await sleep(1000);
  const result = await measureCors(server);
  rows.push({ spec: name, server, ...result });
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  console.table(rows.map(({ error, ...row }) => row));
  const errors = rows.filter((r) => r.error);
  if (errors.length) {
    console.log('\nErrors:');
    for (const row of errors) console.log(`- ${row.spec}: ${row.error}`);
  }
}
