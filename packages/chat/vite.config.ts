import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
  },
  pack: {
    entry: ['src/index.ts', 'src/text.ts', 'src/react.ts', 'src/compress.ts', 'src/tree.ts', 'src/object.ts'],
    format: ['esm'],
    fixedExtension: false,
    dts: {
      resolve: ['@aikitstudio/agul-codec', '@aikitstudio/agul-frame-loop', '@aikitstudio/agul-patch'],
    },
    sourcemap: true,
    clean: true,
    target: false,
  },
});
