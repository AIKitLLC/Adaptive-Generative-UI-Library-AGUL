import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    environment: 'node',
  },
  pack: {
    entry: { index: 'src/index.ts', 'headless/index': 'src/headless/index.ts', 'ai-sdk/index': 'src/ai-sdk/index.ts', 'a2ui/index': 'src/a2ui/index.ts', 'copilotkit/index': 'src/copilotkit/index.ts', 'assistant-ui/index': 'src/assistant-ui/index.ts', 'analytics/index': 'src/analytics/index.ts' },
    format: ['esm'],
    unbundle: true,
    fixedExtension: false,
    dts: false,
    sourcemap: true,
    clean: true,
    target: false,
    deps: {
      neverBundle: [
        'react',
        'react-dom',
        'react-router-dom',
        'antd',
        '@ant-design/icons',
        'axios',
        'swr',
        'dayjs',
        'js-yaml',
        '@aikitstudio/agul-core',
        '@aikitstudio/agul-chat',
        '@aikitstudio/agul-chat/text',
        '@aikitstudio/agul-chat/react',
        '@a2ui/react',
        '@a2ui/web_core',
        '@a2ui/web_core/v1_0',
        'zod',
        'zod/v3',
      ],
    },
  },
});
