import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { renderConfigPage } from './config-page.ts';

const output = resolve(import.meta.dirname, '../docs/configuration.md');
writeFileSync(output, renderConfigPage());
console.log(`Wrote ${output}`);
