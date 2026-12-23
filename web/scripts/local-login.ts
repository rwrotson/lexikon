import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { fileURLToPath } from 'node:url';

import { loadEnv, type Plugin } from 'vite';

import { ENV_PREFIX } from './runtime-config.ts';

const PAGE = fileURLToPath(new URL('../dev/token-login.html', import.meta.url));

/** The bearer header for the API token that the local log-in page keeps in a cookie. */
export function localAuthorization(request: IncomingMessage): string | undefined {
  const token = /(?:^|; )lexikon_local_token=([^;]+)/.exec(request.headers.cookie ?? '')?.[1];
  return token === undefined ? undefined : `Bearer ${token}`;
}

/**
 * Stands in for the log-in gateway on the dev server when it uses a real backend: `/auth/login`
 * takes an API token, `/auth/logout` forgets it. With mocks the app answers `/auth/login` itself.
 */
export function localLoginPlugin(): Plugin {
  return {
    name: 'app-local-login',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.envDir || process.cwd(), ENV_PREFIX);
      if (env['APP_ENABLE_MOCKS'] !== 'false') {
        return;
      }
      server.middlewares.use('/auth/login', (_req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(readFileSync(PAGE));
      });
      server.middlewares.use('/auth/logout', (_req, res) => {
        res.statusCode = 204;
        res.setHeader('Set-Cookie', 'lexikon_local_token=; Path=/api; Max-Age=0');
        res.end();
      });
    },
  };
}
