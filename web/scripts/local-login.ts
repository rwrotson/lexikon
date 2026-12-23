import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { loadEnv, type Plugin } from 'vite';

import { ENV_PREFIX } from './runtime-config.ts';

const PAGE = fileURLToPath(new URL('../dev/password-login.html', import.meta.url));

/**
 * Stands in for the log-in gateway on the dev server when it uses a real backend: `/auth/login`
 * takes a password, `/auth/logout` succeeds. With mocks the app answers `/auth/login` itself.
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
        res.end();
      });
    },
  };
}
