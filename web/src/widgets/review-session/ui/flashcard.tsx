import { type ReactNode, useEffect, useRef } from 'react';

import type { Grade } from '@/entities/word';
import { isInteractive, useShortcuts } from '@/shared/lib/keyboard';
import { Button } from '@/shared/ui';

import { Answer, CardFrame, Headword, SavedContext } from './card-parts';
import styles from './card.module.css';
import type { Attempt, SessionCard } from '../model/session';

/** Shows the word first, then its translation. */
export function Flashcard({
  card,
  attempt,
  showContextBeforeAnswer,
  isPending,
  onShowAnswer,
  onGrade,
}: {
  readonly card: SessionCard;
  readonly attempt: Attempt | null;
  readonly showContextBeforeAnswer: boolean;
  readonly isPending: boolean;
  readonly onShowAnswer: (attempt: Attempt) => void;
  readonly onGrade: (grade: Grade) => void;
}): ReactNode {
  const { word } = card;
  const cardRef = useRef<HTMLElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const isAnswered = attempt !== null;
  const showAnswer = (): void => {
    onShowAnswer({ typed: null, result: null });
  };

  useEffect(() => {
    (isAnswered ? answerRef.current : cardRef.current)?.focus();
  }, [isAnswered]);

  useShortcuts((event) => {
    if (event.key === ' ' && !isAnswered && !isInteractive(event.target)) {
      event.preventDefault();
      showAnswer();
    }
  });

  return (
    <CardFrame card={card} ref={cardRef}>
      <Headword word={word} />
      {(isAnswered || showContextBeforeAnswer) && <SavedContext word={word} />}
      {isAnswered ? (
        <Answer
          ref={answerRef}
          card={card}
          attempt={attempt}
          isPending={isPending}
          onGrade={onGrade}
        />
      ) : (
        <Button aria-keyshortcuts="Space" onClick={showAnswer}>
          Show answer <kbd className={styles.key}>Space</kbd>
        </Button>
      )}
    </CardFrame>
  );
}
