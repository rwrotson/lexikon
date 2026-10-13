import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useEffectEvent, useState } from 'react';

import {
  ContextSentence,
  DictionaryEntryView,
  useWordRepository,
  type Word,
  wordQueries,
} from '@/entities/word';
import { GradeButtons } from '@/features/grade-word';
import { getErrorMessage } from '@/shared/api';
import { Button, ErrorState, Spinner } from '@/shared/ui';

import styles from './flashcard-session.module.css';

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName));

function Flashcard({
  word,
  onGraded,
}: {
  readonly word: Word;
  readonly onGraded: () => void;
}): ReactNode {
  const [revealed, setRevealed] = useState(false);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === ' ' && !revealed && !event.repeat && !isTyping(event.target)) {
      event.preventDefault();
      setRevealed(true);
    }
  });
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <article className={styles.card} aria-label="Flashcard">
      <p className={styles.language}>{word.language}</p>
      <h2 className={styles.word} lang={word.language}>
        {word.text}
      </h2>
      {word.context !== null && (
        <div lang={word.language}>
          <ContextSentence context={word.context} text={word.text} />
        </div>
      )}
      {revealed ? (
        <div className={styles.answer}>
          <p className={styles.translation}>{word.translation}</p>
          {word.entry !== null && <DictionaryEntryView entry={word.entry} />}
          <GradeButtons word={word} onGraded={onGraded} />
        </div>
      ) : (
        <Button
          aria-keyshortcuts="Space"
          onClick={() => {
            setRevealed(true);
          }}
        >
          Show answer <kbd className={styles.key}>Space</kbd>
        </Button>
      )}
    </article>
  );
}

/** Flashcard review of the queue: the word first, then its translation and the grade buttons. */
export function FlashcardSession({ language }: { readonly language?: string }): ReactNode {
  const queue = useQuery({
    ...wordQueries.queue(useWordRepository(), language),
    // A refetch mid-session would reorder the cards; the session asks for more when it ends.
    refetchOnWindowFocus: false,
  });
  // The position belongs to one fetched queue; a new queue starts from its first card.
  const [position, setPosition] = useState({ fetchedAt: 0, index: 0 });

  if (queue.isPending) {
    return <Spinner label="Loading the review queue" />;
  }
  if (queue.isError) {
    return (
      <ErrorState
        title="Could not load the review queue"
        message={getErrorMessage(queue.error)}
        onRetry={() => void queue.refetch()}
      />
    );
  }

  const { words } = queue.data;
  const index = position.fetchedAt === queue.dataUpdatedAt ? position.index : 0;
  const word = words[index];

  if (word === undefined) {
    // Every card of this queue has been answered; a refetch that finds nothing says so.
    const reviewed = index;
    return (
      <section className={styles.done} aria-label="Session finished">
        <p className={styles.summary}>
          {reviewed === 0
            ? 'Nothing to review right now.'
            : `Done: ${String(reviewed)} ${reviewed === 1 ? 'word' : 'words'} reviewed.`}
        </p>
        {reviewed > 0 && (
          <Button
            variant="secondary"
            disabled={queue.isFetching}
            onClick={() => void queue.refetch()}
          >
            Check for more
          </Button>
        )}
      </section>
    );
  }

  return (
    <section className={styles.session} aria-label="Review session">
      <p className={styles.progress}>
        Card {index + 1} of {words.length}
        {` · ${String(queue.data.due)} due, ${String(queue.data.new)} new`}
      </p>
      <Flashcard
        key={word.id}
        word={word}
        onGraded={() => {
          setPosition({ fetchedAt: queue.dataUpdatedAt, index: index + 1 });
        }}
      />
    </section>
  );
}
