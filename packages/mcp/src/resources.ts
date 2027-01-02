/**
 * Read-only MCP Resources exposing AGUL's SSOT principles, LLM docs, benchmarks, and quickstart.
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  AGUL_PACKAGE_CATALOG,
  AGUL_PRINCIPLES_HASH,
  AGUL_PRINCIPLES_VERSION,
  AGUL_VERIFIED_METRICS,
  renderPrinciplesMarkdown,
} from './principles.js';

const here = dirname(fileURLToPath(import.meta.url));
// Works from both src/ (tests/dev) and dist/ (built package inside monorepo)
const repoRoot = resolve(here, '../../..');

async function readRepoFileOrFallback(relPath: string, fallback: string): Promise<string> {
  try {
    return await readFile(resolve(repoRoot, relPath), 'utf8');
  } catch {
    return fallback;
  }
}

const FALLBACK_LLMS_TXT = [
  '# AGUL — Adaptive Generative UI Library',
  '',
  'OpenAPI/Swagger to React admin UI, streaming AI chat, zero-import Alien SWAR WASM markdown engine, and zero-antd primitives.',
  '',
  '## Publishable Packages',
  ...AGUL_PACKAGE_CATALOG.map(
    (p) => `- ${p.name}@${p.version} (${p.externalRuntimeDeps} ext deps${p.gzipKb !== null ? `, ${p.gzipKb} KB gz` : ''}): ${p.summary}`,
  ),
].join('\n');

const FALLBACK_QUICKSTART_MD = [
  '# AGUL Quickstart',
  '',
  '## 1. Connect AGUL MCP (Any ADE)',
  '```json',
  '{ "mcpServers": { "agul": { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp"] } } }',
  '```',
  '',
  '## 2. Zero-Antd Tokenized Primitives (`3.08 KB gz`, `0 B antd`)',
  '```tsx',
  "import { ChoiceCards, InfoCard, ScoreMeter, ProgressXp } from '@aikitstudio/agul-react/primitives';",
  '```',
  '',
  '## 3. Full OpenAPI Admin UI',
  '```tsx',
  "import { AGULRenderer } from '@aikitstudio/agul-react';",
  '<AGULRenderer spec={openApiSpec} baseUrl="https://api.example.com" />',
  '```',
  '',
  '## 4. Headless Streaming Chat + Alien SWAR WASM Markdown (`0` runtime deps)',
  '```ts',
  "import { createChatClient } from '@aikitstudio/agul-chat';",
  "import { IncrementalMarkdownParser } from '@aikitstudio/agul-markdown';",
  '```',
].join('\n');

export function registerAgulResources(server: McpServer): void {
  server.registerResource(
    'agul-core-principles',
    'agul://principles/core',
    {
      title: 'AGUL Core Principles (#8033 SSOT)',
      description: `Canonical AGUL engineering and Agentic DX principles (v${AGUL_PRINCIPLES_VERSION}, sha256:${AGUL_PRINCIPLES_HASH.slice(0, 12)}).`,
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: renderPrinciplesMarkdown() }],
    }),
  );

  server.registerResource(
    'agul-llms-txt',
    'agul://llms.txt',
    {
      title: 'AGUL llms.txt',
      description: 'Concise machine-readable AGUL overview, package list, and verified metrics.',
      mimeType: 'text/plain',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/plain',
          text: await readRepoFileOrFallback('site/llms.txt', FALLBACK_LLMS_TXT),
        },
      ],
    }),
  );

  server.registerResource(
    'agul-llms-full-txt',
    'agul://llms-full.txt',
    {
      title: 'AGUL llms-full.txt',
      description: 'Complete machine-readable AGUL reference: packages, subpaths, MCP tools/resources/prompts, security invariants, and benchmarks.',
      mimeType: 'text/plain',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/plain',
          text: await readRepoFileOrFallback(
            'site/llms-full.txt',
            `${FALLBACK_LLMS_TXT}\n\n${renderPrinciplesMarkdown()}\n\n${FALLBACK_QUICKSTART_MD}`,
          ),
        },
      ],
    }),
  );

  server.registerResource(
    'agul-benchmarks-30-axis',
    'agul://benchmarks/30-axis',
    {
      title: 'AGUL 30-Axis Competitor Benchmark (JSON)',
      description: 'Verified 11-library × 30-axis multi-level weighted benchmark telemetry.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: await readRepoFileOrFallback(
            'bench/results/2026-12-30-65d979f-competitor-30axis.json',
            JSON.stringify(AGUL_VERIFIED_METRICS, null, 2),
          ),
        },
      ],
    }),
  );

  server.registerResource(
    'agul-docs-quickstart',
    'agul://docs/quickstart',
    {
      title: 'AGUL Quickstart Guide',
      description: 'Fast integration snippets for MCP, zero-antd primitives, OpenAPI admin UI, and headless streaming chat.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: FALLBACK_QUICKSTART_MD }],
    }),
  );
}
