import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { format, resolveConfig } from 'prettier';

const backendDir = resolve(import.meta.dirname, '../../backend');
const target = resolve(import.meta.dirname, '../openapi/openapi.json');

// The schema does not depend on settings or storage, so no server or database is needed.
const schema = execFileSync(
  'uv',
  [
    'run',
    '--quiet',
    'python',
    '-c',
    'import json; from app.main import create_app; print(json.dumps(create_app().openapi()))',
  ],
  { cwd: backendDir, encoding: 'utf8' },
);
const options = await resolveConfig(target);
writeFileSync(target, await format(schema, { ...options, filepath: target }));
console.log(`Wrote ${target} from ${backendDir}`);
