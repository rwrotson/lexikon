import { type ReactNode, type Ref, useId, useState } from 'react';

import { type WordSort, WORD_SORTS } from '@/entities/word';

import {
  AppliedFilters,
  FilterPanel,
  type FilterProps,
  LanguageChips,
  panelFilterCount,
  SearchField,
} from './word-filters';
import styles from './word-list.module.css';
import type { useSelection } from '../model/use-selection';

const SORT_LABELS: Record<WordSort, string> = {
  created: 'Newest first',
  text: 'A to Z',
  due: 'Due soonest',
  difficulty: 'Hardest first',
};

function SelectAll({
  total,
  selection,
}: {
  readonly total: number;
  readonly selection: ReturnType<typeof useSelection>;
}): ReactNode {
  const count = selection.selected.length;
  return (
    <label className={styles.selectAll}>
      <input
        type="checkbox"
        className={styles.checkbox}
        aria-label="Select all loaded"
        disabled={total === 0}
        checked={total > 0 && count === total}
        ref={(input) => {
          if (input) {
            input.indeterminate = count > 0 && count < total;
          }
        }}
        onChange={(event) => {
          selection.selectAll(event.target.checked);
        }}
      />
      Select all
    </label>
  );
}

/** Everything above the rows, kept compact and in view while a wide list scrolls. */
export function WordControls({
  ref,
  header,
  total,
  selection,
  filter,
  onFilterChange,
}: FilterProps & {
  readonly ref: Ref<HTMLDivElement>;
  readonly header: ReactNode;
  readonly total: number;
  readonly selection: ReturnType<typeof useSelection>;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const active = panelFilterCount(filter);

  return (
    <div ref={ref} className={styles.controls}>
      {header}
      <SearchField filter={filter} onFilterChange={onFilterChange} />
      <LanguageChips filter={filter} onFilterChange={onFilterChange} />
      <div className={styles.toolbar}>
        <SelectAll total={total} selection={selection} />
        <select
          className={styles.select}
          aria-label="Sort"
          value={filter.sort ?? 'created'}
          onChange={(event) => {
            const sort = event.target.value as WordSort;
            onFilterChange({ ...filter, sort: sort === 'created' ? undefined : sort });
          }}
        >
          {WORD_SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {SORT_LABELS[sort]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={styles.chip}
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          onClick={() => {
            setOpen(!open);
          }}
        >
          Filters{active > 0 && ` (${String(active)})`}
        </button>
      </div>
      {open ? (
        <FilterPanel id={panel} filter={filter} onFilterChange={onFilterChange} />
      ) : (
        <AppliedFilters filter={filter} onFilterChange={onFilterChange} />
      )}
    </div>
  );
}
