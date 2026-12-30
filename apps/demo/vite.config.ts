import { resolve } from 'node:path';
import { defineConfig, lazyPlugins } from 'vite-plus';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: lazyPlugins(() => [react()]),
  server: {
    port: 5173,
  },
  build: {
    rollupOptions: {
      // genui.html: generative UI demo (agent answers with a screen); chat.html: the same in a multi-thread chat;
      // integrations.html: every adapter drawing one agul_form call (the screenshot target for adapter PRs)
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        genui: resolve(import.meta.dirname, 'genui.html'),
        chat: resolve(import.meta.dirname, 'chat.html'),
        integrations: resolve(import.meta.dirname, 'integrations.html'),
        analytics: resolve(import.meta.dirname, 'analytics.html'),
        'stress-10m': resolve(import.meta.dirname, 'stress-10m.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/')) {
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/node_modules/react-router')) return 'vendor-router';
            if (id.includes('/node_modules/@ant-design/icons')) return 'vendor-icons';
            if (id.includes('/node_modules/axios/') || id.includes('/node_modules/swr/')) return 'vendor-http';
          }
          return undefined;
        },
      },
    },
  },
});
