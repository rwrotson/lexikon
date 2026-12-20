import { type ReactNode, useEffect, useState } from 'react';

import { LANGUAGE_PATTERN, STATUS_LABELS, type WordFilter, WORD_STATUSES } from '@/entities/word';
import { TextField } from '@/shared/ui';

import styles from './word-list.module.css';

const SEARCH_DELAY_MS = 300;

const STATUS_OPTIONS = [
  { value: undefined, label: 'Any' },
  ...WORD_STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] })),
];

const toQuery = (value: string): string | undefined =>
  value.trim() === '' ? undefined : value.trim();

/** Search, language, and status inputs; typing applies after a pause, a complete language code at once. */
export function WordFilters({
  filter,
  onFilterChange,
}: {
  readonly filter: WordFilter;
  readonly onFilterChange: (filter: WordFilter) => void;
}): ReactNode {
  const [q, setQ] = useState(filter.q ?? '');
  const [language, setLanguage] = useState(filter.language ?? '');
  // Follow filter changes from outside, such as the browser's back button.
  const [shown, setShown] = useState(filter);
  if (shown.q !== filter.q || shown.language !== filter.language) {
    setShown(filter);
    setQ(filter.q ?? '');
    setLanguage(filter.language ?? '');
  }

  useEffect(() => {
    const next = toQuery(q);
    if (next === filter.q) {
      return;
    }
    const timer = setTimeout(() => {
      onFilterChange({ ...filter, q: next });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [q, filter, onFilterChange]);

  const changeLanguage = (value: string): void => {
    setLanguage(value);
    const code = toQuery(value);
    if (code === undefined || LANGUAGE_PATTERN.test(code)) {
      onFilterChange({ ...filter, language: code });
    }
  };

  return (
    <div role="search" className={styles.filters}>
      <TextField
        label="Search"
        name="q"
        type="search"
        value={q}
        onChange={setQ}
        placeholder="Word or translation"
      />
      <TextField
        label="Language"
        name="language"
        value={language}
        onChange={changeLanguage}
        placeholder="Any"
      />
      <div role="group" aria-label="Status" className={styles.chips}>
        {STATUS_OPTIONS.map((option) => (
          <button
            key={option.label}
            type="button"
            className={styles.chip}
            aria-pressed={filter.status === option.value}
            onClick={() => {
              onFilterChange({ ...filter, status: option.value });
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
