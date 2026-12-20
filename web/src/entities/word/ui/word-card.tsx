import { type ReactNode, useId } from 'react';

import styles from './word-card.module.css';
import { WordStatusBadge } from './word-status-badge';
import { formatDue, languageTone } from '../lib/format';
import type { Word } from '../model/word';

export interface WordCardProps {
  readonly word: Word;
  /** Renders the word's text, for example as a link to its page; plain text by default. */
  readonly renderTitle?: (word: Word) => ReactNode;
}

/** Summary of a saved word: text, language, translation, stage, and due date. */
export function WordCard({ word, renderTitle }: WordCardProps): ReactNode {
  const titleId = useId();
  const partOfSpeech = word.entry?.lexemes[0]?.partOfSpeech;
  return (
    <article className={styles.card} aria-labelledby={titleId}>
      <div className={styles.heading}>
        <h2 id={titleId} className={styles.title} lang={word.language}>
          {renderTitle === undefined ? word.text : renderTitle(word)}
        </h2>
        <span className={styles.language} data-tone={languageTone(word.language)}>
          {word.language}
        </span>
        {partOfSpeech !== undefined && <span className={styles.partOfSpeech}>{partOfSpeech}</span>}
      </div>
      <p className={styles.translation}>{word.translation}</p>
      <p className={styles.meta}>
        <WordStatusBadge status={word.status} />
        <span>{formatDue(word.dueAt)}</span>
      </p>
    </article>
  );
}
