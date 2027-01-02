import { describe, it, expect } from 'vite-plus/test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildSync } from 'esbuild';

const pkgRoot = path.resolve(import.meta.dirname, '../..');
const srcDir = path.resolve(import.meta.dirname);

describe('@aikitstudio/agul-react/primitives zero-antd contract (Issue #164)', () => {
  it('never imports antd or @ant-design/icons in any primitives source file', () => {
    const files = readdirSync(srcDir).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('.test.'));
    expect(files.length).toBeGreaterThanOrEqual(5);

    for (const file of files) {
      const text = readFileSync(path.join(srcDir, file), 'utf8');
      expect(text, `${file} must not import antd`).not.toMatch(/from\s+['"]antd(?:\/|['"])/);
      expect(text, `${file} must not import @ant-design/icons`).not.toMatch(/from\s+['"]@ant-design\/icons/);
    }
  });

  it('bundles @aikitstudio/agul-react/primitives with zero antd modules and <= 4 KB gz', () => {
    const distEntry = path.join(pkgRoot, 'dist/primitives/index.js');
    // Build from dist when available (CI/post-build), or directly from src during watch/unit runs
    const entry = existsSync(distEntry) ? distEntry : path.join(srcDir, 'index.ts');

    const result = buildSync({
      stdin: {
        contents: `export * from ${JSON.stringify(entry)};`,
        resolveDir: pkgRoot,
        loader: 'ts',
      },
      bundle: true,
      minify: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      target: 'es2020',
      metafile: true,
      external: ['react', 'react-dom', 'react/jsx-runtime'],
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'silent',
    });

    const inputs = Object.keys(result.metafile.inputs);
    const forbidden = inputs.filter((p) => p.includes('/antd/') || p.includes('@ant-design/'));
    expect(forbidden).toEqual([]);

    const out = result.outputFiles[0]!.contents;
    const gzKb = gzipSync(out).byteLength / 1024;
    expect(gzKb).toBeLessThanOrEqual(4.0);
  });
});
