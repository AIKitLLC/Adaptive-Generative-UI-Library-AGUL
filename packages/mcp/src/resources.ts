/**
 * Read-only MCP Resources exposing AGUL's SSOT principles, LLM docs, benchmarks, and quickstart.
 *
 * Reads bundled canonical SSOT files from `dist/ssot/` first so published npm installs
 * (`npx -y @aikitstudio/agul-mcp@0.2.0`) serve exact disk truth with zero split-brain drift.
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  AGUL_PACKAGE_CATALOG,
  AGUL_PRINCIPLES_HASH,
  AGUL_PRINCIPLES_VERSION,
  AGUL_SERVER_VERSION,
  AGUL_VERIFIED_METRICS,
  renderPrinciplesMarkdown,
} from './principles.js';

const here = dirname(fileURLToPath(import.meta.url));
// Works from both src/ (tests/dev) and dist/ (built/published package)
const repoRoot = resolve(here, '../../..');

async function readSsotFile(bundledFile: string, repoRelPath: string, fallback: string): Promise<string> {
  const candidates = [
    resolve(here, 'ssot', bundledFile),
    resolve(here, '../dist/ssot', bundledFile),
    resolve(repoRoot, repoRelPath),
  ];
  for (const candidate of candidates) {
    try {
      return await readFile(candidate, 'utf8');
    } catch {
      // Try next candidate
    }
  }
  return fallback;
}

const FALLBACK_LLMS_TXT = [
  '# AGUL — Adaptive Generative UI Library',
  '',
  'OpenAPI/Swagger to React admin UI, streaming AI chat, zero-import Alien SWAR WASM markdown engine (6,641 B raw / 2,952 B gz), and zero-antd primitives.',
  '',
  `## Publishable Packages (${AGUL_PACKAGE_CATALOG.length})`,
  ...AGUL_PACKAGE_CATALOG.map(
    (p) => `- ${p.name}@${p.version} (${p.externalRuntimeDeps} ext deps${p.gzipKb !== null ? `, ${p.gzipKb} KB gz` : ''}): ${p.summary}`,
  ),
].join('\n');

const FALLBACK_QUICKSTART_MD = [
  '# AGUL Quickstart',
  '',
  '## 1. Connect AGUL MCP (Any ADE)',
  '```json',
  `{ "mcpServers": { "agul": { "command": "npx", "args": ["-y", "@aikitstudio/agul-mcp@${AGUL_SERVER_VERSION}"] } } }`,
  '```',
  '',
  '## 2. Zero-Antd Tokenized Primitives (`0 B antd`: `16.86 KB gz` standalone `MarkdownContent`, `2.98 KB` `ComposerAttachments`, `2.53 KB` `SlashCommandMenu`, `26.04 KB gz` full `./primitives`)',
  '```tsx',
  "import { ChoiceCards, InfoCard, ScoreMeter, ProgressXp, MarkdownContent, ComposerAttachments, SlashCommandMenu } from '@aikitstudio/agul-react/primitives';",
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
      title: 'AGUL Core Principles (SSOT)',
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
          text: await readSsotFile('llms.txt', 'site/llms.txt', FALLBACK_LLMS_TXT),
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
          text: await readSsotFile(
            'llms-full.txt',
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
      title: 'AGUL 3-View Neutral Red-Team 30-Axis Benchmark (JSON)',
      description: 'Verified 11-library x 30-axis 3-view benchmark telemetry (Red-Team 81.70 A-, Neutral 76.91 B+, Buyer Stress 70.48 B, 30/30 strengths shipped).',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: await readSsotFile(
            'redteam-30axis.json',
            'bench/results/2027-01-02-1ac42bd-redteam-30axis.json',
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
