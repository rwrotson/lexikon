import { defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config.ts';

export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    test: {
      environment: 'happy-dom',
      include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
      setupFiles: ['./src/shared/testing/setup.ts'],
      sequence: { shuffle: true },
      restoreMocks: true,
      unstubEnvs: true,
      unstubGlobals: true,
      testTimeout: 10_000,
      css: { modules: { classNameStrategy: 'non-scoped' } },
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}', 'scripts/**/*.ts'],
        exclude: [
          'src/**/*.test.{ts,tsx}',
          'src/**/*.d.css.ts',
          'src/app/main.tsx',
          'src/shared/api/generated/**',
          // Browser-only; exercised by the E2E suite.
          'src/shared/mock-worker/**',
          'src/shared/testing/**',
          // CLI entry points; their logic lives in tested modules.
          'scripts/gen-*.ts',
          'scripts/check-*.ts',
        ],
        thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
      },
    },
  }),
);
