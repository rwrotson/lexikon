import fsd from '@feature-sliced/steiger-plugin';
import { defineConfig } from 'steiger';

export default defineConfig([
  ...fsd.configs.recommended,
  {
    // Generated code and test infrastructure are not part of the slice structure.
    ignores: ['**/generated/**', '**/*.test.{ts,tsx}', '**/*.d.css.ts'],
  },
  {
    // The example keeps one slice per layer to show the structure, so most slices have one consumer.
    // Re-enable once the application has real features.
    rules: { 'fsd/insignificant-slice': 'off' },
  },
]);
