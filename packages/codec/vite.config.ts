import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
  },
  pack: {
    entry: [
      'src/index.ts',
      'src/crc32c.ts',
      'src/lz4.ts',
      'src/rulz.ts',
      'src/envelope.ts',
      'src/tiles.ts',
    ],
    format: ['esm'],
    fixedExtension: false,
    dts: false,
    sourcemap: true,
    clean: true,
    target: false,
  },
});
