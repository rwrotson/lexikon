import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';

import {
  languageName,
  languageTone,
  STATUS_LABELS,
  useWordRepository,
  type WordFilter,
  wordQueries,
  WORD_STATUSES,
} from '@/entities/word';
import { Button, Switch, TextField } from '@/shared/ui';

import styles from './word-list.module.css';
import { useSelfCheckStore } from '../model/self-check-store';

const SEARCH_DELAY_MS = 300;
const SHOWN_TAGS = 5;

const STATUS_OPTIONS = [
  { value: undefined, label: 'Any' },
  ...WORD_STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] })),
];

const toQuery = (value: string): string | undefined =>
  value.trim() === '' ? undefined : value.trim();

const sameTag = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Whether anything narrows the list; the order does not. */
export const isFiltered = (filter: WordFilter): boolean =>
  Object.entries(filter).some(([key, value]) => key !== 'sort' && value !== undefined);

/** The filter with nothing but its order. */
export const withoutFilters = ({ sort }: WordFilter): WordFilter =>
  sort === undefined ? {} : { sort };

/** Number of active filters that live in the panel. */
export const panelFilterCount = ({ tag, status, difficult }: WordFilter): number =>
  [tag, status, difficult].filter((value) => value !== undefined).length;

export interface FilterProps {
  readonly filter: WordFilter;
  readonly onFilterChange: (filter: WordFilter) => void;
}

/** Search box; typing applies after a pause. */
export function SearchField({ filter, onFilterChange }: FilterProps): ReactNode {
  const [q, setQ] = useState(filter.q ?? '');
  // Follow filter changes from outside, such as the browser's back button.
  const [shown, setShown] = useState(filter.q);
  if (shown !== filter.q) {
    setShown(filter.q);
    setQ(filter.q ?? '');
  }

  const search = useEffectEvent((next: string | undefined) => {
    onFilterChange({ ...filter, q: next });
  });
  useEffect(() => {
    const next = toQuery(q);
    if (next === filter.q) {
      return;
    }
    const timer = setTimeout(() => {
      search(next);
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [q, filter.q]);

  return (
    <div role="search">
      <TextField
        label="Search"
        hideLabel
        name="q"
        type="search"
        value={q}
        onChange={setQ}
        placeholder="Search words or translations"
      />
    </div>
  );
}

function Chip({
  pressed,
  onClick,
  tone,
  count,
  children,
}: {
  readonly pressed: boolean;
  readonly onClick: () => void;
  readonly tone?: number;
  readonly count?: number | undefined;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <button
      type="button"
      className={styles.chip}
      data-tone={tone}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {children}
      {count !== undefined && <span className={styles.count}> {count}</span>}
    </button>
  );
}

/** One line of language chips that scrolls sideways and keeps the chosen one in view. */
export function LanguageChips({ filter, onFilterChange }: FilterProps): ReactNode {
  const overview = useQuery(wordQueries.overview(useWordRepository()));
  const known = overview.data?.languages ?? [];
  const active = filter.language;
  const languages: readonly { readonly language: string; readonly total?: number }[] =
    active === undefined || known.some(({ language }) => language === active)
      ? known
      : [...known, { language: active }];

  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = line.current;
    const chip = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !chip) {
      return;
    }
    // Only the line scrolls; `scrollIntoView` would move the page too.
    const end = chip.offsetLeft + chip.offsetWidth - box.clientWidth;
    box.scrollLeft = Math.min(Math.max(box.scrollLeft, end), chip.offsetLeft);
  }, [active, languages.length]);

  if (languages.length === 0) {
    return null;
  }
  return (
    <div ref={line} role="group" aria-label="Language" className={styles.line}>
      <Chip
        pressed={active === undefined}
        onClick={() => {
          onFilterChange({ ...filter, language: undefined });
        }}
      >
        All
      </Chip>
      {languages.map(({ language, total }) => (
        <Chip
          key={language}
          tone={languageTone(language)}
          pressed={active === language}
          count={total}
          onClick={() => {
            onFilterChange({ ...filter, language: active === language ? undefined : language });
          }}
        >
          {languageName(language)}
        </Chip>
      ))}
    </div>
  );
}

function TagChips({ filter, onFilterChange }: FilterProps): ReactNode {
  const overview = useQuery(wordQueries.overview(useWordRepository()));
  const tags = overview.data?.tags ?? [];
  const active = filter.tag;
  const isActive = (tag: string) => active !== undefined && sameTag(tag, active);
  const top = tags.slice(0, SHOWN_TAGS);
  const extra =
    active === undefined || top.some(({ tag }) => isActive(tag))
      ? []
      : [tags.find(({ tag }) => isActive(tag)) ?? { tag: active, count: undefined }];
  const shown = [...top, ...extra];
  const rest = tags.slice(SHOWN_TAGS).filter(({ tag }) => !isActive(tag));
  if (shown.length === 0) {
    return null;
  }
  return (
    <div role="group" aria-label="Tags" className={styles.chips}>
      {shown.map(({ tag, count }) => (
        <Chip
          key={tag}
          pressed={isActive(tag)}
          count={count}
          onClick={() => {
            onFilterChange({ ...filter, tag: isActive(tag) ? undefined : tag });
          }}
        >
          #{tag}
        </Chip>
      ))}
      {rest.length > 0 && (
        <select
          className={styles.select}
          aria-label="More tags"
          value=""
          onChange={(event) => {
            onFilterChange({ ...filter, tag: event.target.value });
          }}
        >
          <option value="" disabled>
            More tags…
          </option>
          {rest.map(({ tag, count }) => (
            <option key={tag} value={tag}>
              #{tag} ({count})
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** Stage, difficulty, tag, and self-check controls behind the "Filters" button. */
export function FilterPanel({
  id,
  filter,
  onFilterChange,
}: FilterProps & { id: string }): ReactNode {
  const overview = useQuery(wordQueries.overview(useWordRepository()));
  const hidden = useSelfCheckStore((state) => state.hidden);
  const setHidden = useSelfCheckStore((state) => state.setHidden);
  return (
    <div id={id} role="group" aria-label="Filters" className={styles.panel}>
      <div role="group" aria-label="Stage" className={styles.chips}>
        {STATUS_OPTIONS.map((option) => (
          <Chip
            key={option.label}
            pressed={filter.status === option.value}
            onClick={() => {
              onFilterChange({ ...filter, status: option.value });
            }}
          >
            {option.label}
          </Chip>
        ))}
        <Chip
          pressed={filter.difficult === true}
          count={overview.data?.difficult}
          onClick={() => {
            onFilterChange({ ...filter, difficult: filter.difficult ? undefined : true });
          }}
        >
          Difficult
        </Chip>
      </div>
      <TagChips filter={filter} onFilterChange={onFilterChange} />
      <Switch label="Self-check: hide translations" checked={hidden} onChange={setHidden} />
      {isFiltered(filter) && (
        <Button
          variant="secondary"
          onClick={() => {
            onFilterChange(withoutFilters(filter));
          }}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
}

function Removable({
  label,
  onRemove,
  children,
}: {
  readonly label: string;
  readonly onRemove: () => void;
  readonly children: string;
}): ReactNode {
  return (
    <button type="button" className={styles.chip} aria-label={label} onClick={onRemove}>
      {children} <span aria-hidden="true">×</span>
    </button>
  );
}

/** What the closed panel is filtering or hiding, each removable; nothing when it does neither. */
export function AppliedFilters({ filter, onFilterChange }: FilterProps): ReactNode {
  const hidden = useSelfCheckStore((state) => state.hidden);
  const setHidden = useSelfCheckStore((state) => state.setHidden);
  const count = panelFilterCount(filter);
  if (count === 0 && !hidden) {
    return null;
  }
  const chips = [
    { key: 'status', text: filter.status && STATUS_LABELS[filter.status] },
    { key: 'difficult', text: filter.difficult && 'Difficult' },
    { key: 'tag', text: filter.tag && `#${filter.tag}` },
  ] as const;
  return (
    <div role="group" aria-label="Active filters" className={styles.line}>
      {chips.map(
        ({ key, text }) =>
          typeof text === 'string' && (
            <Removable
              key={key}
              label={`Remove filter: ${text}`}
              onRemove={() => {
                onFilterChange({ ...filter, [key]: undefined });
              }}
            >
              {text}
            </Removable>
          ),
      )}
      {hidden && (
        <Removable
          label="Translations hidden: turn self-check off"
          onRemove={() => {
            setHidden(false);
          }}
        >
          Translations hidden
        </Removable>
      )}
      {count > 0 && (
        <button
          type="button"
          className={styles.clear}
          aria-label="Clear filters"
          onClick={() => {
            onFilterChange(withoutFilters(filter));
          }}
        >
          Clear
        </button>
      )}
    </div>
  );
}
