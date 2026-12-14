import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueJsx from '@vitejs/plugin-vue-jsx';
import tailwindcss from '@tailwindcss/vite';
import UnoCSS from 'unocss/vite';
import { fileURLToPath, URL } from 'node:url';
import { createDevProxy } from './config/dev-proxy.ts';
import { businessBaseURL } from './src/shared/api-url.ts';

export default defineConfig(({ command, mode }) => {
  const { VITE_API_PREFIX, VITE_UPLOAD_URL } = loadEnv(mode, process.cwd());
  const upload = VITE_UPLOAD_URL || '/files/upload';
  return {
    server: {
      proxy:
        command === 'serve'
          ? createDevProxy(mode, [businessBaseURL('', VITE_API_PREFIX), upload])
          : undefined,
    },
    plugins: [vue(), vueJsx(), tailwindcss(), UnoCSS()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
      conditions: ['source', 'development', 'module', 'browser'],
    },
  };
});
