import { languageName } from './format';
import { LANGUAGE_PATTERN } from '../model/word';

// ISO 639-1 language codes.
const CODES = (
  'aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy ' +
  'da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht ' +
  'hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky ' +
  'la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny ' +
  'oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss ' +
  'st su sv sw ta te tg th ti tk tl tn to tr ts tt ty ug uk ur uz ve vi vo wa wo xh yi yo ' +
  'za zh zu'
).split(' ');

/** A language offered by the language field. */
export interface LanguageChoice {
  readonly code: string;
  readonly name: string;
}

const toChoice = (code: string): LanguageChoice => ({ code, name: languageName(code) });

// Browsers name only part of the standard; a bare code would tell the user nothing.
const ALL = CODES.map(toChoice)
  .filter(({ code, name }) => name !== code)
  .sort((a, b) => a.name.localeCompare(b.name, 'en'));

/** Every listed language: the `own` ones first in their order, then the rest by name. */
export function languageChoices(own: readonly string[]): readonly LanguageChoice[] {
  return [...own.map(toChoice), ...ALL.filter(({ code }) => !own.includes(code))];
}

function rank({ code, name }: LanguageChoice, query: string): number {
  const lower = name.toLowerCase();
  if (code.toLowerCase() === query) {
    return 0;
  }
  if (lower.startsWith(query)) {
    return 1;
  }
  if (code.toLowerCase().startsWith(query)) {
    return 2;
  }
  return lower.includes(query) ? 3 : 4;
}

/** Languages matching a name or code, best first; equal matches keep their order. */
export function searchLanguages(
  choices: readonly LanguageChoice[],
  text: string,
): readonly LanguageChoice[] {
  const query = text.trim().toLowerCase();
  if (query === '') {
    return choices;
  }
  return choices
    .map((choice) => ({ choice, score: rank(choice, query) }))
    .filter(({ score }) => score < 4)
    .sort((a, b) => a.score - b.score)
    .map(({ choice }) => choice);
}

/**
 * Code meant by typed text: a listed code or name, then the start of a name. Other text is
 * returned as typed, so any code such as `pt-BR` is accepted and validation reports the rest.
 */
export function resolveLanguage(choices: readonly LanguageChoice[], text: string): string {
  const typed = text.trim();
  const query = typed.toLowerCase();
  const exact =
    choices.find(({ code }) => code.toLowerCase() === query) ??
    choices.find(({ name }) => name.toLowerCase() === query);
  if (exact !== undefined) {
    return exact.code;
  }
  if (query.length < 2 || (LANGUAGE_PATTERN.test(typed) && typed.includes('-'))) {
    return typed;
  }
  return choices.find(({ name }) => name.toLowerCase().startsWith(query))?.code ?? typed;
}
