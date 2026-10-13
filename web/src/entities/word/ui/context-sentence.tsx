import type { ReactNode } from 'react';

import styles from './context-sentence.module.css';
import { splitContext } from '../lib/format';

export interface ContextSentenceProps {
  /** Sentence the word was found in. */
  readonly context: string;
  /** Word to highlight in the sentence. */
  readonly text: string;
}

/** Quotes the sentence a word came from, with the word highlighted. */
export function ContextSentence({ context, text }: ContextSentenceProps): ReactNode {
  return (
    <blockquote className={styles.quote}>
      {splitContext(context, text).map(({ part, match, start }) =>
        match ? (
          <mark key={start} className={styles.mark}>
            {part}
          </mark>
        ) : (
          <span key={start}>{part}</span>
        ),
      )}
    </blockquote>
  );
}
