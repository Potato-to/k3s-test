import { loadEnv, type ProxyOptions } from 'vite';

// Only used by the development server. DEV_ variables are not exposed to browser code.
export function createDevProxy(mode: string, paths: string[]): Record<string, ProxyOptions> {
  const { DEV_API_UPSTREAM: target } = loadEnv(mode, process.cwd(), 'DEV_');
  const routes = [...new Set(paths.filter((route) => route.startsWith('/')))];
  if (!target || !routes.length) return {};

  const escaped = routes.map((route) => route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = `^(?:${escaped.join('|')})(?:/|\\?|$)`;
  return {
    [pattern]: {
      target,
      changeOrigin: true,
      // Let Vite handle direct navigation when a proxy path overlaps an application route.
      bypass: (req) => (req.headers['sec-fetch-mode'] === 'navigate' ? req.url : undefined),
    },
  };
}
