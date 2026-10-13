/** Names from the template that a new project replaces; the author's names stay, they are this project's too. */
export const TEMPLATE_NAMES = [
  'React App',
  'react-app',
  'react-template',
  'fastapi-template',
] as const;

/** Files that define the check itself or keep the template's history. */
export const IGNORED_FILES: readonly string[] = [
  'CHANGELOG.md',
  'scripts/template-names.ts',
  'scripts/template-names.test.ts',
];

/** A template name found in a file. */
export interface TemplateNameMatch {
  readonly path: string;
  readonly line: number;
  readonly name: string;
}

/** Lists every occurrence of a template name, by file and 1-based line. */
export function findTemplateNames(
  files: Iterable<{ readonly path: string; readonly content: string }>,
): TemplateNameMatch[] {
  const matches: TemplateNameMatch[] = [];
  for (const { path, content } of files) {
    content.split('\n').forEach((text, index) => {
      for (const name of TEMPLATE_NAMES) {
        if (text.includes(name)) {
          matches.push({ path, line: index + 1, name });
        }
      }
    });
  }
  return matches;
}
