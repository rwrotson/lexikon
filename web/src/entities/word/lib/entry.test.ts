import { describe, expect, it } from 'vitest';

import { makeEntry } from '../testing';
import { formatFrequency, formatGrammar } from './entry';

const entry = makeEntry({ headword: 'Haus' });

describe('formatFrequency', () => {
  it('describes the band, falls back to Zipf, and is empty without data', () => {
    expect(formatFrequency(entry)).toBeNull();
    expect(
      formatFrequency({ ...entry, frequency: { source: 'w', band: 'very_common', zipf: 5.6 } }),
    ).toBe('frequency: very common');
    expect(
      formatFrequency({ ...entry, frequency: { source: 'w', band: 'odd_band', zipf: 1 } }),
    ).toBe('frequency: odd band');
    expect(formatFrequency({ ...entry, frequency: { source: 'w', band: null, zipf: 4.25 } })).toBe(
      'frequency: Zipf 4.3',
    );
    expect(
      formatFrequency({ ...entry, frequency: { source: 'w', band: null, zipf: null } }),
    ).toBeNull();
  });
});

describe('formatGrammar', () => {
  it('joins gender and forms, skipping blanks', () => {
    expect(formatGrammar(entry)).toBeNull();
    expect(formatGrammar({ ...entry, grammar: { gender: null, forms: [] } })).toBeNull();
    expect(
      formatGrammar({
        ...entry,
        grammar: { gender: 'neuter', forms: [{ form: 'das Haus', tags: [] }] },
      }),
    ).toBe('neuter · das Haus');
  });
});
