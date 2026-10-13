import { describe, expect, it } from 'vitest';

import { blankToNull, wordFieldSchemas } from './schema';

describe('wordFieldSchemas', () => {
  it('accepts language codes the API accepts', () => {
    expect(wordFieldSchemas.language.safeParse('pt-BR').success).toBe(true);
    expect(wordFieldSchemas.language.safeParse('German').success).toBe(false);
  });

  it('accepts a blank or full source link', () => {
    expect(wordFieldSchemas.sourceUrl.safeParse('').success).toBe(true);
    expect(wordFieldSchemas.sourceUrl.safeParse('https://example.com/a').success).toBe(true);
    expect(wordFieldSchemas.sourceUrl.safeParse('example').success).toBe(false);
  });
});

describe('blankToNull', () => {
  it('trims values and turns blanks into null', () => {
    expect(blankToNull('  a ')).toBe('a');
    expect(blankToNull('   ')).toBeNull();
  });
});
