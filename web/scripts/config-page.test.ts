import { describe, expect, it } from 'vitest';

import { renderConfigPage } from './config-page';
import { appConfigSchema } from '../src/shared/config/schema';

describe('renderConfigPage', () => {
  it('documents every setting with its values and default', () => {
    const page = renderConfigPage();

    for (const key of Object.keys(appConfigSchema.shape)) {
      expect(page).toContain(`| \`APP_${key}\` |`);
    }
    expect(page).toContain('| `APP_ENABLE_MOCKS` | `true`, `false` | `false` |');
    expect(page).toContain('| `APP_API_BASE_URL` | string | _empty_ |');
  });
});
