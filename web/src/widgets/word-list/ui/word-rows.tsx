import { type ReactNode, type RefObject, useState } from 'react';

import type { Word } from '@/entities/word';

import styles from './word-list.module.css';
import { WordRow } from './word-row';
import { useSelfCheckStore } from '../model/self-check-store';
import { toggled, type useSelection } from '../model/use-selection';

/** The loaded rows. */
export function WordRows({
  ref,
  items,
  activeId,
  selection,
  renderTitle,
}: {
  readonly ref: RefObject<HTMLUListElement | null>;
  readonly items: readonly Word[];
  readonly activeId: string | undefined;
  readonly selection: ReturnType<typeof useSelection>;
  readonly renderTitle: ((word: Word) => ReactNode) | undefined;
}): ReactNode {
  const hidden = useSelfCheckStore((state) => state.hidden);
  const [pinned, setPinned] = useState<ReadonlySet<string>>(() => new Set());
  // Revealed translations are forgotten when the setting changes.
  const [shownHidden, setShownHidden] = useState(hidden);
  if (shownHidden !== hidden) {
    setShownHidden(hidden);
    setPinned(new Set());
  }

  return (
    <ul ref={ref} className={styles.list} aria-label="Word list">
      {items.map((word, index) => (
        <WordRow
          key={word.id}
          word={word}
          selected={selection.isSelected(word.id)}
          current={word.id === activeId}
          hideTranslation={hidden}
          pinned={pinned.has(word.id)}
          onPin={() => {
            setPinned(toggled(pinned, [word.id], !pinned.has(word.id)));
          }}
          onSelect={(on, range) => {
            selection.select(index, on, range);
          }}
          renderTitle={renderTitle}
        />
      ))}
    </ul>
  );
}
