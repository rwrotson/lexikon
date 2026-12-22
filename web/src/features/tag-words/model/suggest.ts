import { splitTags } from '@/entities/word';

/** Completions of the last comma-separated tag, with the text as typed first. */
export function suggestTags(tags: readonly string[], query: string): readonly string[] {
  const cut = query.lastIndexOf(',');
  const done = splitTags(query.slice(0, cut + 1));
  const part = query
    .slice(cut + 1)
    .trim()
    .toLowerCase();
  const used = new Set(done.map((tag) => tag.toLowerCase()));
  const head = done.map((tag) => `${tag}, `).join('');
  const completions = tags
    .filter((tag) => !used.has(tag.toLowerCase()) && tag.toLowerCase().includes(part))
    .map((tag) => head + tag);
  // Enter takes the first suggestion, so what was typed comes first unless it is an existing tag.
  return query.trim() === '' || completions.includes(query) ? completions : [query, ...completions];
}
