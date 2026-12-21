import * as z from 'zod';

import { LANGUAGE_PATTERN, WORD_LIMITS } from './word';

const optionalText = (max: number, message: string) => z.string().trim().max(max, message);

/** Zod schemas for word fields as typed into forms; empty optional fields mean "none". */
export const wordFieldSchemas = {
  text: z
    .string()
    .trim()
    .min(1, 'Enter the word')
    .max(WORD_LIMITS.text, `Keep it under ${String(WORD_LIMITS.text)} characters`),
  language: z
    .string()
    .trim()
    .regex(LANGUAGE_PATTERN, 'Use a language code such as de, fr, or pt-BR'),
  translation: z
    .string()
    .trim()
    .min(1, 'Enter a translation')
    .max(WORD_LIMITS.translation, `Keep it under ${String(WORD_LIMITS.translation)} characters`),
  context: optionalText(
    WORD_LIMITS.context,
    `Keep it under ${String(WORD_LIMITS.context)} characters`,
  ),
  sourceUrl: optionalText(WORD_LIMITS.sourceUrl, 'This link is too long').refine(
    (value) => value === '' || URL.canParse(value),
    'Enter a full link such as https://example.com',
  ),
};

/** Validation of the notes, tags, and own examples fields shared by the add and edit forms. */
export const wordNoteFieldSchemas = {
  notes: z.string().max(2000, 'Keep it under 2000 characters'),
  tags: z.string().max(500, 'Keep it under 500 characters'),
  ownExamples: z.string().max(4000, 'Keep it under 4000 characters'),
};

/** Splits comma-separated tags, dropping blanks and repeats. */
export const splitTags = (value: string): string[] => [
  ...new Set(
    value
      .split(',')
      .map((tag) => tag.trim().replace(/^#/, ''))
      .filter((tag) => tag !== ''),
  ),
];

/** Splits text into trimmed non-empty lines. */
export const splitLines = (value: string): string[] =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

/** Converts an optional form field to the API value: `null` when blank. */
export const blankToNull = (value: string): string | null =>
  value.trim() === '' ? null : value.trim();
