import type { ReactNode, Ref } from 'react';

import {
  ContextSentence,
  EntryPronunciation,
  EXERCISE_LABELS,
  formatGrammar,
  type Grade,
  languageName,
  languageTone,
  STATUS_LABELS,
  type Word,
} from '@/entities/word';
import { GradeButtons } from '@/features/grade-word';

import styles from './card.module.css';
import { type Attempt, type SessionCard, suggestedGrade } from '../model/session';

/** Card in the tone of the word's language with its tags. */
export function CardFrame({
  card,
  children,
  ref,
}: {
  readonly card: SessionCard;
  readonly children: ReactNode;
  readonly ref?: Ref<HTMLElement>;
}): ReactNode {
  const { word, exercise } = card;
  return (
    <article
      ref={ref}
      tabIndex={-1}
      className={styles.card}
      data-tone={languageTone(word.language)}
      aria-label={EXERCISE_LABELS[exercise]}
    >
      <ul className={styles.tags} aria-label="About this card">
        <li className={styles.language}>{languageName(word.language)}</li>
        <li>{STATUS_LABELS[word.status]}</li>
        {card.repeat ? (
          <li className={styles.practice}>Repeat</li>
        ) : (
          !card.recorded && <li className={styles.practice}>Practice</li>
        )}
      </ul>
      {card.notice !== null && <p className={styles.notice}>{card.notice}</p>}
      {children}
    </article>
  );
}

/** The word with its pronunciation and grammar. */
export function Headword({ word }: { readonly word: Word }): ReactNode {
  const grammar = word.entry === null ? null : formatGrammar(word.entry);
  return (
    <>
      <h2 className={styles.word} lang={word.language}>
        {word.text}
      </h2>
      {word.entry !== null && (
        <div className={styles.pronunciation}>
          <EntryPronunciation entry={word.entry} lang={word.language} />
          {grammar !== null && <p className={styles.grammar}>{grammar}</p>}
        </div>
      )}
    </>
  );
}

/** Sentence the word was saved from. */
export function SavedContext({ word }: { readonly word: Word }): ReactNode {
  return (
    word.context !== null && (
      <div className={styles.context}>
        <div lang={word.language}>
          <ContextSentence context={word.context} text={word.text} />
        </div>
        {word.sourceApp !== null && <p className={styles.source}>Saved from {word.sourceApp}</p>}
      </div>
    )
  );
}

/** Translation and grade buttons shown with every answer. */
export function Answer({
  card,
  attempt,
  isPending,
  onGrade,
  ref,
}: {
  readonly card: SessionCard;
  readonly attempt: Attempt;
  readonly isPending: boolean;
  readonly onGrade: (grade: Grade) => void;
  /** Receives focus when nothing above announces the answer. */
  readonly ref?: Ref<HTMLDivElement>;
}): ReactNode {
  return (
    <div className={styles.answer}>
      <div ref={ref} tabIndex={-1} role="group" aria-label="Translation" className={styles.panel}>
        <p className={styles.translation}>{card.word.translation}</p>
      </div>
      <GradeButtons
        suggested={suggestedGrade(attempt)}
        intervals={card.recorded ? card.word.nextIntervals : null}
        disabled={isPending}
        onGrade={onGrade}
      />
      {!card.recorded && (
        <p className={styles.hint}>
          {card.repeat
            ? 'Your first answer is already saved. Again shows the word once more.'
            : 'The word is not due yet, so its schedule stays the same.'}
        </p>
      )}
    </div>
  );
}
