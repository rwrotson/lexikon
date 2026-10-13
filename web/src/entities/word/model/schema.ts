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

/** Converts an optional form field to the API value: `null` when blank. */
export const blankToNull = (value: string): string | null =>
  value.trim() === '' ? null : value.trim();
