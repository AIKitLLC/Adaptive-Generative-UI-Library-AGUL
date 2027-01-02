import { describe, it, expect } from 'vite-plus/test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildSync } from 'esbuild';

const pkgRoot = path.resolve(import.meta.dirname, '../..');
const srcDir = path.resolve(import.meta.dirname);
const markdownSrc = path.resolve(srcDir, '../components/chat/MarkdownContent.tsx');

function bundleExport(contents: string) {
  const result = buildSync({
    stdin: {
      contents,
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
  const gzKb = gzipSync(result.outputFiles[0]!.contents).byteLength / 1024;
  return { forbidden, gzKb };
}

describe('@aikitstudio/agul-react/primitives zero-antd contract (Issues #164, #174)', () => {
  it('never imports antd or @ant-design/icons in any primitives source or standalone MarkdownContent', () => {
    const files = readdirSync(srcDir)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('.test.'))
      .map((f) => path.join(srcDir, f));
    files.push(markdownSrc);
    expect(files.length).toBeGreaterThanOrEqual(10);

    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, `${path.basename(file)} must not import antd`).not.toMatch(/from\s+['"]antd(?:\/|['"])/);
      expect(text, `${path.basename(file)} must not import @ant-design/icons`).not.toMatch(
        /from\s+['"]@ant-design\/icons/,
      );
    }
  });

  it('bundles full ./primitives barrel (incl. MarkdownContent) with 0 antd modules', () => {
    const distEntry = path.join(pkgRoot, 'dist/primitives/index.js');
    const entry = existsSync(distEntry) ? distEntry : path.join(srcDir, 'index.ts');

    const full = bundleExport(`export * from ${JSON.stringify(entry)};`);
    expect(full.forbidden).toEqual([]);

    // Tree-shaken 8 UI primitives + dark/HC theme helpers stay <= 6.5 KB gz with 0 antd
    const widgetsOnly = bundleExport(
      `export { AGUL_TOKEN_DEFAULTS, AGUL_DARK_TOKENS, AGUL_HIGH_CONTRAST_TOKENS, createAgulThemeVars, InfoCard, ChoiceCards, ScoreMeter, ProgressXp, PromptChips, ThoughtChain, MessageActions, Callout } from ${JSON.stringify(entry)};`,
    );
    expect(widgetsOnly.forbidden).toEqual([]);
    expect(widgetsOnly.gzKb).toBeLessThanOrEqual(6.5);

    // Standalone zero-antd MarkdownContent (with embedded Alien SWAR WASM) stays <= 25 KB gz
    const mdOnly = bundleExport(`export { MarkdownContent } from ${JSON.stringify(entry)};`);
    expect(mdOnly.forbidden).toEqual([]);
    expect(mdOnly.gzKb).toBeLessThanOrEqual(25.0);
  });
});
