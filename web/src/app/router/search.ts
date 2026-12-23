import * as z from 'zod';

import {
  EXERCISE_CHOICES,
  LANGUAGE_PATTERN,
  WORD_LIMITS,
  WORD_SORTS,
  WORD_STATUSES,
} from '@/entities/word';
import { LOGIN_ERRORS } from '@/pages/login';

const language = z.string().regex(LANGUAGE_PATTERN).optional().catch(undefined);

/** Why the gateway could not log the user in; it returns to `/?login_error=<reason>`. */
export const loginErrorSearchSchema = z.object({
  login_error: z.enum(LOGIN_ERRORS).optional().catch(undefined),
});

/**
 * Search params of `/login`: a same-site path to return to, and why the last log-in failed.
 * Anything else is dropped.
 */
export const loginSearchSchema = loginErrorSearchSchema.extend({
  redirect: z
    .string()
    .refine((path) => /^\/(?!\/|auth\/)/.test(path))
    .optional()
    .catch(undefined),
});

/** Search params of `/words` and its word pages: the list filters; invalid values are dropped. */
export const wordsSearchSchema = z.object({
  q: z.string().trim().min(1).max(WORD_LIMITS.query).optional().catch(undefined),
  language,
  status: z.enum(WORD_STATUSES).optional().catch(undefined),
  tag: z.string().trim().min(1).max(50).optional().catch(undefined),
  difficult: z.literal(true).optional().catch(undefined),
  sort: z.enum(WORD_SORTS).optional().catch(undefined),
});

/**
 * Search params of `/review`. `ids` (up to `WORD_LIMITS.filterIds`) or `difficult` train those words
 * instead of the queue.
 */
export const reviewSearchSchema = z.object({
  language,
  exercise: z.enum(EXERCISE_CHOICES).optional().catch(undefined),
  ids: z
    .array(z.string().min(1))
    .min(1)
    .transform((ids) => [...new Set(ids)].slice(0, WORD_LIMITS.filterIds))
    .optional()
    .catch(undefined),
  difficult: z.literal(true).optional().catch(undefined),
});
