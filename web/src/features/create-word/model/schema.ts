import * as z from 'zod';

import { wordFieldSchemas, wordNoteFieldSchemas } from '@/entities/word';

/** Validation of the add-word form. */
export const createWordSchema = z.object({
  text: wordFieldSchemas.text,
  language: wordFieldSchemas.language,
  translation: wordFieldSchemas.translation,
  context: wordFieldSchemas.context,
  sourceUrl: wordFieldSchemas.sourceUrl,
  ...wordNoteFieldSchemas,
});
