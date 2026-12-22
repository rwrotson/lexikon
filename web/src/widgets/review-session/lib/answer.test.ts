import { describe, expect, it } from 'vitest';

import { compareAnswer, diffAnswer } from './answer';

describe('compareAnswer', () => {
  it.each([
    ['Haus', '  hAUS '],
    ['Haus geben', 'haus\u00a0  geben'],
    ['flâner', 'fla\u0302ner'],
    ['l’homme', "l'homme"],
    ['ΟΔΟΣ', 'οδος'],
    ['Straße', 'STRAẞE'],
    ['İstanbul', 'i\u0307stanbul'],
    ['が', 'か\u3099'],
  ])('accepts %s typed as %s', (expected, typed) => {
    expect(compareAnswer(expected, typed)).toBe('correct');
  });

  it.each([
    ['flâner', 'flaner'],
    ['Straße', 'strasse'],
    ['STRASSE', 'Straße'],
    ['cœur', 'coeur'],
    ['ısı', 'isi'],
    ['ёлка', 'елка'],
    ['Übung', 'ubung'],
    ['cafe', 'café'],
  ])('finds only a diacritics error in %s typed as %s', (expected, typed) => {
    expect(compareAnswer(expected, typed)).toBe('diacritics');
  });

  it.each([
    ['Haus', 'Maus'],
    ['Haus', ''],
    ['ice cream', 'icecream'],
    // The marks spell other syllables here.
    ['か', 'が'],
    ['कि', 'की'],
  ])('rejects %s typed as "%s"', (expected, typed) => {
    expect(compareAnswer(expected, typed)).toBe('wrong');
  });
});

describe('diffAnswer', () => {
  const marked = (expected: string, typed: string): string =>
    diffAnswer(expected, typed)
      .map(({ text, changed }) => (changed ? `[${text}]` : text))
      .join('');

  it('marks the letters that differ', () => {
    expect(marked('crème brûlée', 'creme brulee')).toBe('cr[è]me br[û]l[é]e');
    expect(marked('Straße', 'strasse')).toBe('Stra[ß]e');
    expect(marked('Haus', 'haus')).toBe('Haus');
    expect(marked('Haus', 'xx')).toBe('[Haus]');
    expect(marked('abc', 'ac')).toBe('a[b]c');
  });
});
