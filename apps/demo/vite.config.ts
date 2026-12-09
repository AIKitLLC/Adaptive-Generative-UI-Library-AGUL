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
      },
    },
  },
});
