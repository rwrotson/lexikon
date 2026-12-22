/** How a typed answer compares with the word. */
export type AnswerResult = 'correct' | 'diacritics' | 'wrong';

/** Part of an answer; `changed` marks letters that differ. */
export interface AnswerPart {
  readonly text: string;
  readonly changed: boolean;
}

// Combining marks that decorate a letter: Latin, Greek and Cyrillic accents, Hebrew points and
// Arabic vowel signs. Marks such as Devanagari vowels spell the word and are kept.
const DIACRITICS = /[\u0300-\u036f\u0591-\u05c7\u064b-\u0652]/gu;

/** Letters without a decomposition that count as variants of plain ones. */
const LETTER_VARIANTS: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ı: 'i',
};

/** Text without differences of case, spacing, typographic punctuation, and Unicode form. */
export const normalizeAnswer = (text: string): string =>
  text
    .normalize('NFC')
    .toLowerCase()
    .normalize('NFC')
    .replaceAll('ς', 'σ')
    .replace(/[’‘ʼ]/gu, "'")
    .replace(/[‐‑]/gu, '-')
    .trim()
    .replace(/\s+/gu, ' ');

/** Normalized text that also ignores diacritics. */
export const foldDiacritics = (text: string): string =>
  normalizeAnswer(text)
    .replace(/[ßæœøłđı]/gu, (letter) => LETTER_VARIANTS[letter] ?? letter)
    .normalize('NFD')
    .replace(DIACRITICS, '')
    .normalize('NFC');

/** Compares a typed answer with the word. */
export function compareAnswer(expected: string, typed: string): AnswerResult {
  if (normalizeAnswer(typed) === normalizeAnswer(expected)) {
    return 'correct';
  }
  return foldDiacritics(typed) === foldDiacritics(expected) ? 'diacritics' : 'wrong';
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const splitGraphemes = (text: string): string[] =>
  [...graphemes.segment(text)].map(({ segment }) => segment);

/** Returns the length of the longest common subsequence from a pair of positions to the ends. */
function commonLengths(a: readonly string[], b: readonly string[]) {
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  const at = (row: number, column: number): number => table[row]?.[column] ?? 0;
  for (let row = a.length - 1; row >= 0; row -= 1) {
    for (let column = b.length - 1; column >= 0; column -= 1) {
      const length =
        a[row] === b[column]
          ? at(row + 1, column + 1) + 1
          : Math.max(at(row + 1, column), at(row, column + 1));
      table[row]?.fill(length, column, column + 1);
    }
  }
  return at;
}

/** Marks the letters of `expected` that `typed` does not have in the same order. */
export function diffAnswer(expected: string, typed: string): AnswerPart[] {
  const letters = splitGraphemes(expected.normalize('NFC'));
  const wanted = letters.map(normalizeAnswer);
  const given = splitGraphemes(normalizeAnswer(typed)).map(normalizeAnswer);
  const common = commonLengths(wanted, given);
  const parts: { text: string; changed: boolean }[] = [];
  let column = 0;
  for (const [row, text] of letters.entries()) {
    // Skips typed letters that match nothing in the rest of the word.
    while (column < given.length && common(row, column + 1) === common(row, column)) {
      column += 1;
    }
    const changed = column >= given.length || wanted[row] !== given[column];
    column += changed ? 0 : 1;
    const last = parts.at(-1);
    if (last?.changed === changed) {
      last.text += text;
    } else {
      parts.push({ text, changed });
    }
  }
  return parts;
}
