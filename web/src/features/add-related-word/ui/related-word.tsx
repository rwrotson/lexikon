import { type ReactNode, useEffect, useRef } from 'react';

import styles from './related-word.module.css';
import type { RelatedWords } from '../model/use-related-words';

/** A related term: a link when it is saved, otherwise a button that adds it. */
export function RelatedWord({
  text,
  words,
  renderLink,
}: {
  readonly text: string;
  readonly words: RelatedWords;
  /** Renders the link to a saved word. */
  readonly renderLink: (id: string, text: string) => ReactNode;
}): ReactNode {
  const id = words.idOf(text);
  const adding = words.isAdding(text);
  const root = useRef<HTMLSpanElement>(null);
  const pressed = useRef(false);

  useEffect(() => {
    // The link takes the place of the focused button.
    if (id !== undefined && pressed.current) {
      pressed.current = false;
      if (document.activeElement === document.body) {
        root.current?.querySelector('a')?.focus({ preventScroll: true });
      }
    }
  }, [id]);

  return (
    <span ref={root}>
      {id === undefined ? (
        <button
          type="button"
          className={styles.add}
          aria-label={adding ? `Adding “${text}”` : `Add “${text}”`}
          aria-disabled={adding || undefined}
          onClick={() => {
            pressed.current = true;
            words.add(text);
          }}
        >
          <span aria-hidden="true">{adding ? '…' : '+'}</span> {text}
        </button>
      ) : (
        <span className={styles.saved}>{renderLink(id, text)}</span>
      )}
    </span>
  );
}
