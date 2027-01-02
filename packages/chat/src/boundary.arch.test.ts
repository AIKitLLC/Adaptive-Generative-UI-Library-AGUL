import { describe, it, expect } from 'vite-plus/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// agul-chat is a leaf: any product can embed it without OpenAPI, React or a UI kit. These checks keep it that way.
const srcDir = join(import.meta.dirname);
const pkg = JSON.parse(readFileSync(join(srcDir, '..', 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('agul-chat boundary', () => {
  it('has no runtime dependencies; React is an optional peer for the /react subpath only', () => {
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
    expect(Object.keys(pkg.peerDependencies ?? {})).toEqual(['react']);
    expect(pkg.peerDependenciesMeta).toEqual({ react: { optional: true } });
  });

  it('imports only its own files, zero-dep internal leaves in scoped modules, and React only under src/react', () => {
    const outside = sourceFiles(srcDir).flatMap((file) => {
      const name = file.slice(srcDir.length + 1);
      const reactAllowed = name.startsWith('react/') || name === 'react.ts';
      const codecAllowed = name.startsWith('compress/') || name === 'compress.ts';
      const frameLoopAllowed = name === 'client/frame-scheduler.ts';
      const patchAllowed = name === 'reducer.ts' || name === 'actions.ts' || name === 'protocols/ag-ui.ts';
      return [...readFileSync(file, 'utf8').matchAll(/(?:import|export)[^'"]*from\s+['"]([^'"]+)['"]/g)]
        .map((match) => match[1]!)
        .filter((specifier) => !specifier.startsWith('./') && !specifier.startsWith('../'))
        .filter((specifier) => !(reactAllowed && specifier === 'react'))
        .filter((specifier) => !(codecAllowed && specifier === '@aikitstudio/agul-codec'))
        .filter((specifier) => !(frameLoopAllowed && specifier === '@aikitstudio/agul-frame-loop'))
        .filter((specifier) => !(patchAllowed && specifier === '@aikitstudio/agul-patch'))
        .map((specifier) => `${name} -> ${specifier}`);
    });
    expect(outside).toEqual([]);
  });

  it('keeps the root and /text entries free of React and codec code', () => {
    const root = ['index.ts', 'text.ts'].map((entry) => readFileSync(join(srcDir, entry), 'utf8')).join('\n');
    expect(root).not.toMatch(/['"]\.\/react/);
    expect(root).not.toMatch(/['"]\.\/compress|@aikitstudio\/agul-codec/);
  });
});
