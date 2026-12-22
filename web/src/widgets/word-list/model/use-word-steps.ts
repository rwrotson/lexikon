import { type RefObject, useEffect, useRef } from 'react';

import type { Word } from '@/entities/word';

import type { WordNeighbors } from './neighbors';
import { useListKeys } from './use-list-keys';

const rowOf = (list: Element | null, id: string): Element | null =>
  list?.querySelector(`[data-word-id="${id}"]`) ?? null;

/** Opens the word before or after the focused or open one from the keyboard and follows it. */
export function useWordSteps({
  items,
  list,
  activeId,
  neighbors,
  onOpen,
  onEscape,
}: {
  readonly items: readonly Word[];
  readonly list: RefObject<HTMLUListElement | null>;
  readonly activeId: string | undefined;
  readonly neighbors: (id: string) => WordNeighbors;
  readonly onOpen: ((id: string) => void) | undefined;
  readonly onEscape: () => void;
}): void {
  // The row to focus once the word it opens is shown.
  const focusing = useRef<string | null>(null);
  const loading = useRef(false);
  const active = useRef(activeId);
  useEffect(() => {
    active.current = activeId;
    const id = focusing.current;
    const row = id === null || id !== activeId ? null : rowOf(list.current, id);
    if (row) {
      focusing.current = null;
      row.querySelector('a')?.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    }
  });

  const open = (id: string | undefined): void => {
    if (id !== undefined && onOpen) {
      focusing.current = id;
      onOpen(id);
    }
  };

  const openNext = async (current: string): Promise<void> => {
    if (loading.current) {
      return;
    }
    loading.current = true;
    const started = active.current;
    const id = await neighbors(current).loadNextId();
    loading.current = false;
    // Another word may have been opened while the page was loading.
    if (active.current === started) {
      open(id);
    }
  };

  useListKeys({
    isRow: (target) => list.current?.contains(target) === true,
    onStep: (step, target) => {
      const current = target.closest<HTMLElement>('[data-word-id]')?.dataset['wordId'] ?? activeId;
      if (current === undefined || !items.some(({ id }) => id === current)) {
        open(items[0]?.id);
      } else if (step === 1) {
        void openNext(current);
      } else {
        open(neighbors(current).previousId);
      }
    },
    onEscape,
  });
}
