import type { ReactNode } from 'react';

import { formatInterval, type Grade, GRADES } from '@/entities/word';
import { isInteractive, isTextEntry, useShortcuts } from '@/shared/lib/keyboard';
import { Button } from '@/shared/ui';

import styles from './grade-buttons.module.css';

const LABELS: Record<Grade, string> = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };
const HINTS: Record<Grade, string> = {
  again: 'Forgot it',
  hard: 'Recalled with effort',
  good: 'Recalled',
  easy: 'Recalled instantly',
};

/** Again, Hard, Good, and Easy buttons, also on keys 1 to 4; Enter gives the suggested grade. */
export function GradeButtons({
  suggested,
  intervals,
  disabled = false,
  onGrade,
}: {
  readonly suggested: Grade;
  /** Days until the next review for each grade; `null` when the answer is not recorded. */
  readonly intervals: Readonly<Record<Grade, number>> | null;
  readonly disabled?: boolean;
  readonly onGrade: (grade: Grade) => void;
}): ReactNode {
  useShortcuts((event) => {
    const byNumber = isTextEntry(event.target) ? undefined : GRADES[Number(event.key) - 1];
    const byEnter = event.key === 'Enter' && !isInteractive(event.target) ? suggested : undefined;
    const grade = byNumber ?? byEnter;
    if (grade !== undefined && !disabled) {
      event.preventDefault();
      onGrade(grade);
    }
  });

  return (
    <div className={styles.buttons} role="group" aria-label="How well did you recall it?">
      {GRADES.map((grade, index) => (
        <Button
          key={grade}
          variant="secondary"
          data-suggested={grade === suggested || undefined}
          disabled={disabled}
          aria-keyshortcuts={grade === suggested ? `${String(index + 1)} Enter` : String(index + 1)}
          aria-description={
            grade === suggested ? `${HINTS[grade]}, suggested for this answer` : HINTS[grade]
          }
          onClick={() => {
            onGrade(grade);
          }}
        >
          <span className={styles.label}>
            {LABELS[grade]} <kbd className={styles.key}>{index + 1}</kbd>
          </span>{' '}
          {intervals !== null && (
            <span className={styles.interval}>{formatInterval(intervals[grade])}</span>
          )}
        </Button>
      ))}
    </div>
  );
}
