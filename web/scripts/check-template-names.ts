import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { findTemplateNames, IGNORED_FILES, TEMPLATE_NAMES } from './template-names.ts';

const root = resolve(import.meta.dirname, '..');
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter((path) => path !== '' && !IGNORED_FILES.includes(path))
  .filter((path) => existsSync(resolve(root, path)))
  .map((path) => ({ path, content: readFileSync(resolve(root, path), 'utf8') }))
  // Skip binary files.
  .filter(({ content }) => !content.includes('\0'));

const matches = findTemplateNames(files);
if (matches.length > 0) {
  console.error(
    `Template names remain (${TEMPLATE_NAMES.join(', ')}). Replace them as described in docs/getting-started.md.\n${matches
      .map(({ path, line, name }) => `${path}:${String(line)}: ${name}`)
      .join('\n')}`,
  );
  process.exitCode = 1;
} else {
  console.log('No template names remain.');
}
