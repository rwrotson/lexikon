import type { WordStatus } from '../model/word';

const DAY_MS = 86_400_000;
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const dateTime = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

/** Describes when a word is due, such as "due now" or "due in 3 days". */
export function formatDue(dueAt: string, now: number = Date.now()): string {
  const days = Math.ceil((Date.parse(dueAt) - now) / DAY_MS);
  return days <= 0 ? 'due now' : `due ${relative.format(days, 'day')}`;
}

/** Formats an API timestamp for display. */
export function formatDateTime(value: string): string {
  return dateTime.format(new Date(value));
}

/** Human-readable name of a learning stage. */
export const STATUS_LABELS: Record<WordStatus, string> = {
  new: 'New',
  learning: 'Learning',
  mature: 'Mature',
};

/** Splits `context` around case-insensitive occurrences of `text`, with each part's offset. */
export function splitContext(
  context: string,
  text: string,
): { readonly part: string; readonly match: boolean; readonly start: number }[] {
  const word = text.trim();
  if (word === '') {
    return [{ part: context, match: false, start: 0 }];
  }
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let start = 0;
  return context
    .split(new RegExp(`(${escaped})`, 'iu'))
    .filter((part) => part !== '')
    .map((part) => {
      const piece = { part, match: part.toLowerCase() === word.toLowerCase(), start };
      start += part.length;
      return piece;
    });
}

const TONE_COUNT = 4;
const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' });

/** Card tone from 1 to 4, the same for every word of a language. */
export function languageTone(language: string): 1 | 2 | 3 | 4 {
  let hash = 0;
  for (const char of language.toLowerCase().split('-')[0] ?? '') {
    hash = (hash * 31 + char.charCodeAt(0)) % 997;
  }
  return ((hash % TONE_COUNT) + 1) as 1 | 2 | 3 | 4;
}

/** English name of a language tag, such as "German" for `de`; the tag itself when unknown. */
export function languageName(language: string): string {
  try {
    return languageNames.of(language) ?? language;
  } catch {
    return language;
  }
}
