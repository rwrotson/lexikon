import { type ReactNode, useId } from 'react';

import styles from './word-card.module.css';
import { WordStatusBadge } from './word-status-badge';
import { formatDue, languageTone } from '../lib/format';
import type { Word } from '../model/word';

export interface WordCardProps {
  readonly word: Word;
  /** Renders the word's text, for example as a link; a link covers the card below the checkbox. */
  readonly renderTitle?: (word: Word) => ReactNode;
  /** Replaces the translation line. */
  readonly translation?: ReactNode;
  /** Control shown before the word, such as a checkbox. */
  readonly leading?: ReactNode;
  /** Highlights the word that is open. */
  readonly current?: boolean;
}

/** Compact row of a saved word: text, language, translation, stage, and due date. */
export function WordCard({
  word,
  renderTitle,
  translation,
  leading,
  current = false,
}: WordCardProps): ReactNode {
  const titleId = useId();
  const partOfSpeech = word.entry?.lexemes[0]?.partOfSpeech;
  return (
    <article className={styles.card} aria-labelledby={titleId} data-current={current || undefined}>
      {leading}
      <div className={styles.body}>
        <div className={styles.top}>
          <p className={styles.heading}>
            <span
              id={titleId}
              className={styles.title}
              lang={word.language}
              data-word-title={word.id}
            >
              {renderTitle === undefined ? word.text : renderTitle(word)}
            </span>
            <span className={styles.language} data-tone={languageTone(word.language)}>
              {word.language}
            </span>
            {partOfSpeech !== undefined && (
              <span className={styles.partOfSpeech}>{partOfSpeech}</span>
            )}
          </p>
          <p className={styles.meta}>
            <WordStatusBadge status={word.status} />
            <span>{formatDue(word.dueAt)}</span>
          </p>
        </div>
        {translation ?? <p className={styles.translation}>{word.translation}</p>}
      </div>
    </article>
  );
}
