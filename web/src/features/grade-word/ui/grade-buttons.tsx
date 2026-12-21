import { type ReactNode, useEffect, useEffectEvent } from 'react';

import { type Grade, GRADES, type Word } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, useToast } from '@/shared/ui';

import styles from './grade-buttons.module.css';
import { useGradeWord } from '../model/use-grade-word';

const LABELS: Record<Grade, string> = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };
const HINTS: Record<Grade, string> = {
  again: 'Forgot it',
  hard: 'Recalled with effort',
  good: 'Recalled',
  easy: 'Recalled instantly',
};

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Again, Hard, Good, and Easy buttons for a flashcard, also on keys 1 to 4. */
export function GradeButtons({
  word,
  onGraded,
}: {
  readonly word: Word;
  /** Runs with the rescheduled word. */
  readonly onGraded: (word: Word) => void;
}): ReactNode {
  const gradeWord = useGradeWord();
  const toast = useToast();

  const grade = (value: Grade): void => {
    if (gradeWord.isPending) {
      return;
    }
    gradeWord.mutateAsync({ id: word.id, grade: value }).then(
      (recorded) => {
        onGraded(recorded.word);
      },
      (error: unknown) => {
        toast.show({
          title: 'Could not save the answer',
          description: getErrorMessage(error),
          type: 'error',
        });
      },
    );
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const value = GRADES[Number(event.key) - 1];
    if (
      value === undefined ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      isTyping(event.target)
    ) {
      return;
    }
    event.preventDefault();
    grade(value);
  });

  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div className={styles.buttons} role="group" aria-label="How well did you recall it?">
      {GRADES.map((value, index) => (
        <Button
          key={value}
          variant="secondary"
          data-grade={value}
          disabled={gradeWord.isPending}
          aria-keyshortcuts={String(index + 1)}
          aria-description={HINTS[value]}
          onClick={() => {
            grade(value);
          }}
        >
          {LABELS[value]} <kbd className={styles.key}>{index + 1}</kbd>
        </Button>
      ))}
    </div>
  );
}
