import { describe, expect, it } from 'vitest';

import { makeEntry, makeWord } from '@/entities/word/testing';

import { clozeObstacle, clozeParts, createRevealTest, translationHint } from './cloze';

const redact = (...args: Parameters<typeof makeWord>): string =>
  clozeParts(makeWord(...args))
    .map(({ kind, text }) => (kind === 'text' ? text : kind === 'gap' ? '___' : '…'))
    .join('');

const haus = makeEntry({
  headword: 'Haus',
  grammar: {
    gender: 'neuter',
    forms: [
      { form: 'das Haus', tags: [] },
      { form: 'die Häuser', tags: [] },
    ],
  },
});

describe('clozeParts', () => {
  it('makes a gap of the word and hides its forms and compounds', () => {
    expect(
      redact({
        id: '1',
        text: 'Haus',
        entry: haus,
        context: 'Das Haus und die Häuser, des Hauses Haustür: HAUS!',
      }),
    ).toBe('Das ___ und die …, des … …: ___!');
  });

  it('hides irregular forms from the entry and close relatives of the word', () => {
    const entry = makeEntry({
      headword: 'gehen',
      grammar: { gender: null, forms: [{ form: 'ging', tags: [] }] },
    });

    expect(redact({ id: '1', text: 'gehen', entry, context: 'Er geht, er ging, wir gehen.' })).toBe(
      'Er …, er …, wir ___.',
    );
  });

  it('does not take part of another word for a short word', () => {
    expect(redact({ id: '1', text: 'in', context: 'Ich bin in Berlin.' })).toBe(
      'Ich bin ___ Berlin.',
    );
  });

  it('works with decomposed text and scripts without spaces', () => {
    expect(
      redact({ id: '1', text: 'fl\u00e2ner', context: 'Il aime fla\u0302ner, je fla\u0302ne.' }),
    ).toBe('Il aime ___, je ….');
    expect(redact({ id: '1', text: '家', language: 'ja', context: '私は家に帰る。' })).toBe(
      '私は___に帰る。',
    );
  });

  it('hides the long parts of a phrase used apart', () => {
    expect(redact({ id: '1', text: 'look up', context: 'To look up, looking it up.' })).toBe(
      'To ___, … it up.',
    );
  });
});

describe('clozeObstacle', () => {
  it.each([
    [null, 'No saved sentence'],
    ['Die Hauser.', 'The saved sentence does not contain the word'],
    ['Haus!', 'The saved sentence has no other words'],
    ['Das Haus.', null],
  ])('explains why %s cannot be used', (context, reason) => {
    expect(clozeObstacle(makeWord({ id: '1', text: 'Haus', context }))).toBe(reason);
  });
});

describe('hints', () => {
  it('leaves the word out of its translation when something remains', () => {
    const word = makeWord({ id: '1', text: 'Museum', translation: 'музей (Museum)' });

    expect(translationHint(word)).toBe('музей (…)');
    expect(translationHint({ ...word, translation: 'museum' })).toBe('museum');
  });

  it('recognizes words that give the answer away', () => {
    const reveals = createRevealTest(makeWord({ id: '1', text: 'Haus' }));

    expect(['HAUS', 'hausen', 'neuter', 'noun'].map(reveals)).toEqual([true, true, false, false]);
  });
});
