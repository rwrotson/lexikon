import { describe, expect, it } from 'vitest';

import {
  exerciseName,
  formatDateTime,
  formatDue,
  formatInterval,
  languageName,
  languageTone,
  splitContext,
} from './format';

const NOW = Date.parse('2026-03-10T12:00:00Z');

describe('formatDue', () => {
  it.each([
    ['2026-03-09T12:00:00Z', 'due now'],
    ['2026-03-10T12:00:00Z', 'due now'],
    ['2026-03-11T11:00:00Z', 'due tomorrow'],
    ['2026-03-16T12:00:00Z', 'due in 6 days'],
  ])('describes %s as "%s"', (dueAt, expected) => {
    expect(formatDue(dueAt, NOW)).toBe(expected);
  });
});

describe('formatDateTime', () => {
  it('formats a timestamp with date and time', () => {
    expect(formatDateTime('2026-03-10T12:00:00Z')).toMatch(/Mar 10, 2026/);
  });
});

describe('splitContext', () => {
  it('marks every occurrence of the word, ignoring case', () => {
    expect(splitContext('Haus und Hausaufgaben: das haus.', 'Haus')).toEqual([
      { part: 'Haus', match: true, start: 0 },
      { part: ' und ', match: false, start: 4 },
      { part: 'Haus', match: true, start: 9 },
      { part: 'aufgaben: das ', match: false, start: 13 },
      { part: 'haus', match: true, start: 27 },
      { part: '.', match: false, start: 31 },
    ]);
  });

  it('escapes regular expression characters and handles a blank word', () => {
    expect(splitContext('a (b) c', '(b)')).toEqual([
      { part: 'a ', match: false, start: 0 },
      { part: '(b)', match: true, start: 2 },
      { part: ' c', match: false, start: 5 },
    ]);
    expect(splitContext('a b', ' ')).toEqual([{ part: 'a b', match: false, start: 0 }]);
  });
});

describe('names', () => {
  it('names exercises and keeps unknown ones', () => {
    expect(exerciseName('cloze')).toBe('Cloze');
    expect(exerciseName('matching')).toBe('matching');
  });

  it('shortens long intervals', () => {
    expect([1, 30, 31, 90, 365, 800].map(formatInterval)).toEqual([
      '1 day',
      '30 days',
      '1 month',
      '3 months',
      '1 year',
      '2.2 years',
    ]);
  });
});

describe('language helpers', () => {
  it('picks a stable tone from the language subtag', () => {
    expect(languageTone('de')).toBe(languageTone('DE'));
    expect(languageTone('pt-BR')).toBe(languageTone('pt'));
    expect([1, 2, 3, 4]).toContain(languageTone('fr'));
  });

  it('names languages and falls back to the tag', () => {
    expect(languageName('de')).toBe('German');
    expect(languageName('not a tag!')).toBe('not a tag!');
  });
});
