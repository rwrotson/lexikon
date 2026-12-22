import { splitContext, type Word } from '@/entities/word';

import { foldDiacritics, normalizeAnswer } from './answer';

/** Part of a text that must not give the word away: `gap` is the word, `hidden` a form of it. */
export interface RedactedPart {
  readonly kind: 'text' | 'gap' | 'hidden';
  readonly text: string;
  readonly start: number;
}

const LETTER = /[\p{L}\p{M}\p{N}]/u;
const TOKEN = /([\p{L}\p{M}\p{N}]+)/u;
/** Scripts written without spaces, where a word cannot be told from its neighbours. */
const UNSPACED =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;

const tokens = (text: string): string[] =>
  foldDiacritics(text)
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((token) => token !== '');

function sharedPrefix(a: string, b: string): number {
  let length = 0;
  while (length < a.length && a[length] === b[length]) {
    length += 1;
  }
  return length;
}

/** Whether a token looks like an inflected form or a compound of `stem`. */
const isRelated = (token: string, stem: string): boolean =>
  token === stem ||
  (stem.length >= 3 && token.includes(stem)) ||
  (stem.length >= 4 && sharedPrefix(token, stem) >= Math.max(3, Math.ceil(stem.length * 0.6)));

/** Tokens of the inflected forms, without articles and auxiliaries. */
function inflectedTokens(word: Word, stems: readonly string[]): string[] {
  const { entry } = word;
  if (entry === null) {
    return [];
  }
  const forms = [entry.headword, entry.lemma, ...(entry.grammar?.forms ?? []).map((f) => f.form)];
  return forms.flatMap((form) => {
    const parts = tokens(form ?? '');
    return parts.length === 1
      ? parts
      : parts.filter(
          (part) => part.length >= 4 || stems.some((stem) => sharedPrefix(part, stem) >= 2),
        );
  });
}

/** Builds a test for tokens that give the word away: its forms, compounds, and close relatives. */
export function createRevealTest(word: Word): (token: string) => boolean {
  const stems = tokens(word.text);
  // Short parts of a phrase, such as the "up" of "look up", are too common to hide.
  const significant = stems.length === 1 ? stems : stems.filter((stem) => stem.length >= 4);
  const forms = new Set(inflectedTokens(word, stems));
  return (token) => {
    const key = foldDiacritics(token);
    return forms.has(key) || significant.some((stem) => isRelated(key, stem));
  };
}

const standsAlone = (context: string, start: number, length: number): boolean =>
  UNSPACED.test(context.slice(start, start + length)) ||
  (!LETTER.test(context[start - 1] ?? '') && !LETTER.test(context[start + length] ?? ''));

/** Splits the saved context into plain text, gaps for the word, and hidden forms of it. */
export function clozeParts(word: Word): RedactedPart[] {
  if (word.context === null) {
    return [];
  }
  const context = word.context.normalize('NFC');
  const reveals = UNSPACED.test(word.text) ? () => false : createRevealTest(word);
  const parts: RedactedPart[] = [];
  let plain = { text: '', start: 0 };
  const flush = (): void => {
    let { start } = plain;
    for (const text of plain.text.split(TOKEN)) {
      if (text !== '') {
        parts.push({ kind: LETTER.test(text) && reveals(text) ? 'hidden' : 'text', text, start });
      }
      start += text.length;
    }
  };
  for (const { part, match, start } of splitContext(context, word.text.normalize('NFC'))) {
    if (match && standsAlone(context, start, part.length)) {
      flush();
      parts.push({ kind: 'gap', text: part, start });
      plain = { text: '', start: start + part.length };
    } else {
      plain.text += part;
    }
  }
  flush();
  return parts;
}

/** Why the word cannot be asked as a gap in its context, or `null` when it can. */
export function clozeObstacle(word: Word): string | null {
  if (word.context === null) {
    return 'No saved sentence';
  }
  const parts = clozeParts(word);
  if (!parts.some(({ kind }) => kind === 'gap')) {
    return 'The saved sentence does not contain the word';
  }
  return parts.some(({ kind, text }) => kind === 'text' && LETTER.test(text))
    ? null
    : 'The saved sentence has no other words';
}

/** Translation without the word itself, unless nothing else would remain. */
export function translationHint(word: Word): string {
  const answer = normalizeAnswer(word.text);
  const pieces = word.translation.split(TOKEN);
  const hidden = pieces.map((piece) => (normalizeAnswer(piece) === answer ? '…' : piece));
  return hidden.some((piece) => LETTER.test(piece)) ? hidden.join('') : word.translation;
}
