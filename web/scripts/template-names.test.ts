import { describe, expect, it } from 'vitest';

import { findTemplateNames } from './template-names';

describe('findTemplateNames', () => {
  it('reports each template name with its file and line', () => {
    expect(
      findTemplateNames([
        {
          path: 'package.json',
          content: '{\n  "name": "react-app",\n  "repository": "fastapi-template"\n}',
        },
        { path: 'README.md', content: '# React App (react-app)' },
      ]),
    ).toEqual([
      { path: 'package.json', line: 2, name: 'react-app' },
      { path: 'package.json', line: 3, name: 'fastapi-template' },
      { path: 'README.md', line: 1, name: 'React App' },
      { path: 'README.md', line: 1, name: 'react-app' },
    ]);
  });

  it('reports nothing for renamed files', () => {
    expect(
      findTemplateNames([{ path: 'package.json', content: '{ "name": "billing-ui" }' }]),
    ).toEqual([]);
  });
});
