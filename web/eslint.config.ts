import js from '@eslint/js';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import vitest from '@vitest/eslint-plugin';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import boundaries from 'eslint-plugin-boundaries';
import importX from 'eslint-plugin-import-x';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactDom from 'eslint-plugin-react-dom';
import reactHooks from 'eslint-plugin-react-hooks';
import reactX from 'eslint-plugin-react-x';
import testingLibrary from 'eslint-plugin-testing-library';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Feature-Sliced Design layers, from top to bottom. A layer may import only the layers below it.
const LAYERS = ['app', 'pages', 'widgets', 'features', 'entities', 'shared'] as const;
const below = (layer: (typeof LAYERS)[number]) => LAYERS.slice(LAYERS.indexOf(layer) + 1);
// Micromatch pattern matching any of `names`; braces need at least two alternatives.
const anyOf = (names: readonly string[]) =>
  names.length === 1 ? names[0] : `{${names.join(',')}}`;

const TEST_FILES = ['**/*.test.{ts,tsx}', 'src/shared/testing/**', 'src/entities/*/testing.ts'];

/** Disallows `source` outside the listed element types (test files are exempt). */
const onlyIn = (source: string, types: readonly string[], message: string) => [
  {
    from: { element: { type: `!${anyOf(types)}` } },
    disallow: { to: { module: { source } } },
    message,
  },
];

export default defineConfig(
  globalIgnores([
    'dist/',
    'coverage/',
    'playwright-report/',
    'test-results/',
    'docs/.vitepress/cache/',
    'docs/.vitepress/dist/',
    'docs/reference/',
    'src/shared/api/generated/',
    '**/*.d.css.ts',
  ]),

  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  eslintComments.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      // Every suppression must explain itself: `// eslint-disable-next-line rule -- reason`.
      '@eslint-community/eslint-comments/require-description': 'error',
      '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: false }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      complexity: ['error', 8],
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^\\.\\./\\.\\./',
              message: 'Import from another slice through its public API: `@/<layer>/<slice>`.',
            },
            {
              regex: '^@/(?!shared/lib/)[^/]+/[^/]+/(?!testing$).+|^@/shared/lib/[^/]+/.+',
              message:
                'Import a slice or shared segment through its public API (`@/<layer>/<slice>`, `@/shared/lib/<name>`), not its internals.',
            },
          ],
        },
      ],
    },
  },

  // Imports: order, cycles, and undeclared packages.
  {
    plugins: { 'import-x': importX },
    settings: {
      'import-x/resolver-next': [createTypeScriptImportResolver({ alwaysTryTypes: true })],
    },
    rules: {
      'import-x/no-cycle': 'error',
      'import-x/no-duplicates': 'error',
      'import-x/no-self-import': 'error',
      'import-x/no-useless-path-segments': 'error',
      // Only declared dependencies may be imported; transitive packages are not part of the API.
      'import-x/no-extraneous-dependencies': [
        'error',
        {
          devDependencies: [
            ...TEST_FILES,
            'src/shared/mocks/**',
            'src/shared/mock-worker/**',
            // Loaded only in development builds.
            'src/app/layouts/devtools.tsx',
            '*.config.{ts,mjs}',
            'plopfile.ts',
            'scripts/**',
            'e2e/**',
            'docs/**',
            'docs/.vitepress/**',
          ],
        },
      ],
      'import-x/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', ['parent', 'sibling', 'index']],
          pathGroups: [{ pattern: '@/**', group: 'internal' }],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],
    },
  },

  // React: hooks and React Compiler rules, DOM pitfalls, accessibility.
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [
      reactX.configs['recommended-type-checked'],
      reactDom.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
      jsxA11y.flatConfigs.strict,
    ],
    languageOptions: { globals: globals.browser },
  },

  // Architecture: Feature-Sliced Design layers, public APIs, and package placement.
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { boundaries },
    settings: {
      'import/resolver': { typescript: { alwaysTryTypes: true } },
      'boundaries/include': ['src/**/*'],
      'boundaries/elements': [
        { type: 'app', pattern: 'src/app', partialMatch: false },
        { type: 'shared-testing', pattern: 'src/shared/testing', partialMatch: false },
        // Each `shared/lib/<name>` is a separate segment with its own public API.
        { type: 'shared', pattern: 'src/shared/lib/*', capture: ['slice'], partialMatch: false },
        ...LAYERS.filter((layer) => layer !== 'app').map((layer) => ({
          type: layer,
          pattern: `src/${layer}/*`,
          capture: ['slice'],
          partialMatch: false,
        })),
      ],
      'boundaries/files': [{ category: 'test', pattern: TEST_FILES }],
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          // Check package imports too; imports within one slice are never checked.
          checkAllOrigins: true,
          message:
            '{{from.element.type}} must not import {{to.element.type}}{{to.module.source}} here; see docs/architecture.md',
          policies: [
            // Lower layers, only through their public API.
            ...LAYERS.map((layer) => ({
              from: { element: { type: layer } },
              allow: {
                to: {
                  element: {
                    type: anyOf(below(layer)),
                    fileInternalPath: 'index.{ts,tsx}',
                  },
                },
              },
            })),
            // Shared segments may use each other.
            {
              from: { element: { type: 'shared' } },
              allow: { to: { element: { type: 'shared', fileInternalPath: 'index.{ts,tsx}' } } },
            },
            {
              from: { element: { type: 'shared-testing' } },
              allow: { to: { element: { type: 'shared', fileInternalPath: 'index.{ts,tsx}' } } },
            },
            // Tests may also use test helpers and the `testing` entry point of entities.
            {
              from: { file: { categories: 'test' } },
              allow: [
                { to: { element: { type: 'shared-testing' } } },
                { to: { element: { type: 'entities', fileInternalPath: 'testing.ts' } } },
              ],
            },
            // Packages: any, except those limited to specific places below.
            { allow: { to: { module: { origin: '{external,core}' } } } },
            ...onlyIn(
              '@tanstack/react-router',
              ['app', 'pages'],
              'Routing belongs to app and pages; pass data and callbacks down as props.',
            ),
            ...onlyIn(
              '@tanstack/react-router-devtools',
              ['app'],
              'Devtools are mounted in app only.',
            ),
            ...onlyIn(
              '@tanstack/react-query-devtools',
              ['app'],
              'Devtools are mounted in app only.',
            ),
            {
              from: { element: { type: '!shared', captured: { slice: '!{mocks,mock-worker}' } } },
              disallow: { to: { module: { source: 'msw' } } },
              message: 'MSW handlers live in shared/mocks.',
            },
            {
              from: { element: { type: 'shared', captured: { slice: '!{mocks,mock-worker}' } } },
              disallow: { to: { module: { source: 'msw' } } },
              message: 'MSW handlers live in shared/mocks.',
            },
            {
              from: { element: { fileInternalPath: '!model/**' } },
              disallow: { to: { module: { source: 'zustand' } } },
              message: 'Zustand stores belong in a `model` segment.',
            },
            {
              from: { element: { type: '!shared', captured: { slice: '!{api}' } } },
              disallow: { to: { module: { source: '@hey-api/*' } } },
              message: 'Use the generated SDK through @/shared/api.',
            },
            // Tests may use MSW and anything else for setup.
            {
              from: { file: { categories: 'test' } },
              allow: { to: { module: { origin: '{external,core}' } } },
            },
          ],
        },
      ],
    },
  },

  // Tests.
  {
    files: TEST_FILES,
    extends: [vitest.configs.recommended],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      'vitest/consistent-test-it': ['error', { fn: 'it' }],
      'vitest/no-focused-tests': 'error',
      'vitest/no-disabled-tests': 'error',
      'vitest/require-top-level-describe': 'off',
      // Tests stub the console and pass methods to `expect()`; asymmetric matchers are typed `any`.
      'no-console': 'off',
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
    },
  },

  { files: ['src/**/*.test.{ts,tsx}'], extends: [testingLibrary.configs['flat/react']] },

  // Vitest runs without globals, so Testing Library cannot register its automatic cleanup.
  { files: ['src/shared/testing/setup.ts'], rules: { 'testing-library/no-manual-cleanup': 'off' } },
  // `logger.debug()` is the code under test, not a Testing Library debug call.
  {
    files: ['src/shared/lib/logger/*.test.ts'],
    rules: { 'testing-library/no-debugging-utils': 'off' },
  },

  // The logger is the only place that writes to the console.
  { files: ['src/shared/lib/logger/logger.ts'], rules: { 'no-console': 'off' } },

  // Node scripts and configuration.
  {
    files: [
      '*.config.ts',
      'plopfile.ts',
      'scripts/**/*.ts',
      'e2e/**/*.ts',
      'docs/.vitepress/**/*.ts',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['scripts/**/*.ts'],
    rules: { 'no-console': 'off' },
  },

  // Plain JavaScript configs are outside the TypeScript projects.
  { files: ['**/*.mjs'], extends: [tseslint.configs.disableTypeChecked] },

  prettier,
);
