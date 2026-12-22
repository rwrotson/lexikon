import { type ReactNode, useRef } from 'react';

import { type Word, WordCard } from '@/entities/word';

import styles from './word-list.module.css';
import { useRevealed } from '../model/use-revealed';

/**
 * One row of the list. With hidden translations the text is not rendered until the pointer is over
 * the row, its link has keyboard focus, or the button next to it is pressed.
 */
export function WordRow({
  word,
  selected,
  current,
  hideTranslation,
  pinned,
  onPin,
  onSelect,
  renderTitle,
}: {
  readonly word: Word;
  readonly selected: boolean;
  readonly current: boolean;
  readonly hideTranslation: boolean;
  readonly pinned: boolean;
  readonly onPin: () => void;
  readonly onSelect: (selected: boolean, range: boolean) => void;
  readonly renderTitle: ((word: Word) => ReactNode) | undefined;
}): ReactNode {
  const row = useRef<HTMLLIElement>(null);
  const revealed = useRevealed(row) || pinned;

  const translation = hideTranslation ? (
    <div className={styles.selfCheck}>
      {revealed ? (
        <p className={styles.revealed}>{word.translation}</p>
      ) : (
        <span className={styles.mask} aria-hidden="true" />
      )}
      <button
        type="button"
        className={styles.reveal}
        aria-label={`${pinned ? 'Hide' : 'Show'} translation of ${word.text}`}
        onClick={onPin}
      >
        {pinned ? 'Hide' : 'Show'}
      </button>
    </div>
  ) : undefined;

  return (
    <li ref={row} className={styles.item} data-word-id={word.id}>
      <WordCard
        word={word}
        current={current}
        translation={translation}
        leading={
          <input
            type="checkbox"
            className={styles.checkbox}
            aria-label={`Select ${word.text}`}
            checked={selected}
            onMouseDown={(event) => {
              // Shift-click selects a range of words, not of page text.
              if (event.shiftKey) {
                event.preventDefault();
              }
            }}
            onChange={(event) => {
              onSelect(event.target.checked, (event.nativeEvent as MouseEvent).shiftKey);
            }}
          />
        }
        {...(renderTitle === undefined ? {} : { renderTitle })}
      />
    </li>
  );
}
