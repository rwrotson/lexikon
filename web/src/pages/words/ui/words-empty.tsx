import type { ReactNode } from 'react';

import styles from './words-page.module.css';

/** The word pane while no word is open. */
export function WordsEmpty(): ReactNode {
  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>No word open</p>
      <p>Choose a word from the list to see its details.</p>
      <p>
        <kbd>J</kbd> and <kbd>K</kbd> move through the list.
      </p>
    </div>
  );
}
