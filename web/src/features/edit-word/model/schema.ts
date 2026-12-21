import * as z from 'zod';

import { wordFieldSchemas } from '@/entities/word';

/** Validation of the edit-word form. */
export const editWordSchema = z.object({
  text: wordFieldSchemas.text,
  translation: wordFieldSchemas.translation,
  context: wordFieldSchemas.context,
  sourceUrl: wordFieldSchemas.sourceUrl,
  notes: z.string().max(2000, 'Keep it under 2000 characters'),
  tags: z.string().max(500, 'Keep it under 500 characters'),
  ownExamples: z.string().max(4000, 'Keep it under 4000 characters'),
});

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
