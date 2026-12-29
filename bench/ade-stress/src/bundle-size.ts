import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { round3 } from './stats.js';

export interface PackageBundleSize {
  packageName: string;
  entry: string;
  minBytes: number;
  gzipBytes: number;
  minKb: number;
  gzipKb: number;
}

const HOST_PROVIDED = ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client', 'antd', '@ant-design/icons'];

export async function measureBundleSizes(repoRoot: string): Promise<PackageBundleSize[]> {
  const targets: Array<{ packageName: string; entry: string; code: string; exists: boolean }> = [
    {
      packageName: '@aikitstudio/agul-chat',
      entry: '.',
      code: "export * from '@aikitstudio/agul-chat';",
      exists: existsSync(resolve(repoRoot, 'packages/chat/dist/index.js')),
    },
    {
      packageName: '@aikitstudio/agul-chat/react',
      entry: './react',
      code: "export * from '@aikitstudio/agul-chat/react';",
      exists: existsSync(resolve(repoRoot, 'packages/chat/dist/react.js')),
    },
    {
      packageName: '@aikitstudio/agul-react (ChatView, antd external)',
      entry: 'ChatView',
      code: "export { ChatView } from '@aikitstudio/agul-react';",
      exists: existsSync(resolve(repoRoot, 'packages/react/dist/index.js')),
    },
    {
      packageName: '@aikitstudio/agul-markdown',
      entry: '.',
      code: "export * from '@aikitstudio/agul-markdown';",
      exists: existsSync(resolve(repoRoot, 'packages/markdown/dist/index.js')),
    },
  ];

  const results: PackageBundleSize[] = [];
  for (const target of targets) {
    if (!target.exists) continue;
    const built = await build({
      stdin: { contents: target.code, resolveDir: repoRoot, loader: 'js' },
      bundle: true,
      minify: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      target: 'es2020',
      external: HOST_PROVIDED,
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'silent',
    });
    const bytes = built.outputFiles[0]!.contents;
    const gzip = gzipSync(bytes);
    results.push({
      packageName: target.packageName,
      entry: target.entry,
      minBytes: bytes.length,
      gzipBytes: gzip.length,
      minKb: round3(bytes.length / 1024),
      gzipKb: round3(gzip.length / 1024),
    });
  }
  return results;
}
