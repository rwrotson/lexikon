import { describe, expect, it } from 'vitest';

import { languageChoices, resolveLanguage, searchLanguages } from './languages';

const choices = languageChoices(['fr', 'pt-BR']);
const codes = (query: string) => searchLanguages(choices, query).map(({ code }) => code);

describe('languageChoices', () => {
  it('puts own languages first without repeating them', () => {
    expect(choices.slice(0, 2).map(({ code }) => code)).toEqual(['fr', 'pt-BR']);
    expect(choices.filter(({ code }) => code === 'fr')).toHaveLength(1);
    expect(choices.length).toBeGreaterThan(150);
  });
});

describe('searchLanguages', () => {
  it('matches codes and names, the exact code first', () => {
    expect(codes('de')[0]).toBe('de');
    expect(codes('Germ')).toEqual(['de']);
    expect(codes('portug')).toEqual(['pt', 'pt-BR']);
    expect(codes('  ')).toHaveLength(choices.length);
    expect(codes('zzzz')).toEqual([]);
  });
});

describe('resolveLanguage', () => {
  it.each([
    ['DE', 'de'],
    ['german', 'de'],
    ['Germ', 'de'],
    ['pt-BR', 'pt-BR'],
    ['de-CH', 'de-CH'],
    ['gsw', 'gsw'],
    ['Klingonish', 'Klingonish'],
    ['q', 'q'],
    [' ', ''],
  ])('reads %j as %j', (text, code) => {
    expect(resolveLanguage(choices, text)).toBe(code);
  });
});
