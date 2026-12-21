import * as z from 'zod';

import { wordFieldSchemas, wordNoteFieldSchemas } from '@/entities/word';

/** Validation of the edit-word form. */
export const editWordSchema = z.object({
  text: wordFieldSchemas.text,
  translation: wordFieldSchemas.translation,
  context: wordFieldSchemas.context,
  sourceUrl: wordFieldSchemas.sourceUrl,
  ...wordNoteFieldSchemas,
});
