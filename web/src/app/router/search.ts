import * as z from 'zod';

import { LANGUAGE_PATTERN, WORD_LIMITS, WORD_STATUSES } from '@/entities/word';

const language = z.string().regex(LANGUAGE_PATTERN).optional().catch(undefined);

/** Search params of `/login`: a same-site path to return to; anything else is dropped. */
export const loginSearchSchema = z.object({
  redirect: z
    .string()
    .refine((path) => path.startsWith('/') && !path.startsWith('//'))
    .optional()
    .catch(undefined),
});

/** Search params of `/words`: the list filters; invalid values are dropped. */
export const wordsSearchSchema = z.object({
  q: z.string().trim().min(1).max(WORD_LIMITS.query).optional().catch(undefined),
  language,
  status: z.enum(WORD_STATUSES).optional().catch(undefined),
});

/** Search params of `/review`: an optional language. */
export const reviewSearchSchema = z.object({ language });
