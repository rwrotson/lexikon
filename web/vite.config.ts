import { fileURLToPath } from 'node:url';

import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { msw } from 'msw/vite';
import { defineConfig, loadEnv } from 'vite';

import { escapeHtml } from './scripts/html.ts';
import { localAuthorization, localLoginPlugin } from './scripts/local-login.ts';
import { runtimeConfigPlugin } from './scripts/runtime-config.ts';
import { readSecurityHeaders } from './scripts/security-headers.ts';
import { APP_NAME } from './src/shared/config/app-name.ts';

export default defineConfig(({ mode }) => {
  // Backend used by the dev server when mocks are disabled (`APP_ENABLE_MOCKS=false`).
  const apiProxyTarget =
    loadEnv(mode, process.cwd(), 'DEV_')['DEV_API_PROXY_TARGET'] ?? 'http://localhost:8000';

  return {
    plugins: [
      react(),
      // React Compiler memoization adds branches that distort test coverage; tests run uncompiled.
      mode === 'test' ? null : babel({ presets: [reactCompilerPreset()] }),
      runtimeConfigPlugin(),
      localLoginPlugin(),
      {
        name: 'app-name',
        transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', escapeHtml(APP_NAME)),
      },
      // Serves and emits the MSW worker script; mocks start only when `APP_ENABLE_MOCKS` is true.
      msw({ mode: 'worker-only' }),
    ],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    // `APP_*` values are read at runtime from `/config.js`, never baked into the bundle.
    envPrefix: 'VITE_',
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          // Keep the page's Host, as the edge does.
          changeOrigin: false,
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyRequest, request) => {
              const authorization = localAuthorization(request);
              if (authorization !== undefined) {
                proxyRequest.setHeader('Authorization', authorization);
              }
            });
          },
        },
      },
    },
    // The production CSP and headers from the nginx snippet, so E2E sees CSP violations.
    preview: { port: 4173, strictPort: true, headers: readSecurityHeaders() },
    build: {
      target: 'es2024',
      // Set to 'hidden' when an error tracker uploads source maps; the image build deletes them.
      sourcemap: false,
      rolldownOptions: {
        output: {
          // Long-lived vendor chunks keep their hash across application releases.
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
              { name: 'tanstack', test: /node_modules[\\/]@tanstack[\\/]/ },
            ],
          },
        },
      },
    },
  };
});
