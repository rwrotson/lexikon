import { useRef, useState } from 'react';

import type { Word } from '@/entities/word';

/** Copy of `set` with `ids` added or removed. */
export function toggled(
  set: ReadonlySet<string>,
  ids: readonly string[],
  on: boolean,
): Set<string> {
  const next = new Set(set);
  for (const id of ids) {
    if (on) {
      next.add(id);
    } else {
      next.delete(id);
    }
  }
  return next;
}

/** Selected words among the loaded ones; changing `resetKey` clears the selection. */
export function useSelection(items: readonly Word[], resetKey: string) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set());
  const [shownKey, setShownKey] = useState(resetKey);
  const anchor = useRef<string | null>(null);
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    setChecked(new Set());
  }
  const selected = items.filter(({ id }) => checked.has(id)).map(({ id }) => id);

  return {
    selected,
    isSelected: (id: string): boolean => checked.has(id),
    /** Sets one row, or with `range` every row from the previously clicked one. */
    select: (index: number, on: boolean, range: boolean): void => {
      const from = range ? items.findIndex(({ id }) => id === anchor.current) : -1;
      const start = from === -1 ? index : Math.min(from, index);
      const end = from === -1 ? index : Math.max(from, index);
      anchor.current = items[index]?.id ?? null;
      setChecked(
        toggled(
          checked,
          items.slice(start, end + 1).map(({ id }) => id),
          on,
        ),
      );
    },
    selectAll: (on: boolean): void => {
      setChecked(new Set(on ? items.map(({ id }) => id) : []));
    },
    clear: (): void => {
      setChecked(new Set());
    },
  };
}
