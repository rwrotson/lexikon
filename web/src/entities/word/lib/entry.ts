import type { DictionaryEntry } from '../model/word';

const BAND_LABELS: Record<string, string> = {
  very_common: 'very common',
  common: 'common',
  frequent: 'frequent',
  uncommon: 'uncommon',
  rare: 'rare',
};

/** Frequency chip text such as "frequency: very common", or `null` without frequency data. */
export function formatFrequency(entry: DictionaryEntry): string | null {
  const { frequency } = entry;
  if (frequency === null) {
    return null;
  }
  if (frequency.band !== null) {
    return `frequency: ${BAND_LABELS[frequency.band] ?? frequency.band.replaceAll('_', ' ')}`;
  }
  return frequency.zipf === null ? null : `frequency: Zipf ${frequency.zipf.toFixed(1)}`;
}

/** Grammar line such as "neuter · das Haus · des Hauses", or `null` when the entry has none. */
export function formatGrammar(entry: DictionaryEntry): string | null {
  const { grammar } = entry;
  if (grammar === null) {
    return null;
  }
  const parts = [grammar.gender, ...grammar.forms.map((form) => form.form)].filter(
    (part): part is string => part !== null && part !== '',
  );
  return parts.length === 0 ? null : parts.join(' · ');
}
