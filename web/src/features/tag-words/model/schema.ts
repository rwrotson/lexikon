import * as z from 'zod';

import { splitTags, wordNoteFieldSchemas } from '@/entities/word';

const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 50;

/** Comma-separated tags to add to words. */
export const tagWordsSchema = z.object({
  tags: wordNoteFieldSchemas.tags
    .refine((value) => splitTags(value).length > 0, 'Enter a tag')
    .refine(
      (value) => splitTags(value).length <= MAX_TAGS,
      `Add up to ${String(MAX_TAGS)} tags at a time`,
    )
    .refine(
      (value) => splitTags(value).every((tag) => tag.length <= MAX_TAG_LENGTH),
      `Keep each tag under ${String(MAX_TAG_LENGTH)} characters`,
    ),
});
