import { type ReactNode, useId } from 'react';

import { EXERCISE_CHOICES, EXERCISE_LABELS, type ExerciseChoice } from '@/entities/word';

import styles from './exercise-picker.module.css';

const DESCRIPTIONS: Record<ExerciseChoice, string> = {
  flashcard: 'See the word, recall what it means',
  typing: 'See the translation, type the word',
  cloze: 'Fill the gap in the sentence you saved',
  listening: 'Hear the word, type it',
  mixed: 'Any of these; new words come as flashcards',
};

/** Small picture of what the exercise shows. */
const SPECIMENS: Record<ExerciseChoice, ReactNode> = {
  flashcard: <span>word</span>,
  typing: (
    <span>
      wo
      <span className={styles.caret} />
    </span>
  ),
  cloze: (
    <span>
      a <span className={styles.gap} /> of
    </span>
  ),
  listening: (
    <svg className={styles.wave} viewBox="0 0 48 24">
      <path d="M4 9v6M12 4v16M20 8v8M28 2v20M36 7v10M44 10v4" />
    </svg>
  ),
  mixed: (
    <span className={styles.mix}>
      <i data-tone="1" />
      <i data-tone="2" />
      <i data-tone="3" />
      <i data-tone="4" />
    </span>
  ),
};

/** Tiles to choose the exercise of a session. */
export function ExercisePicker({
  value,
  onChange,
}: {
  readonly value: ExerciseChoice;
  readonly onChange: (exercise: ExerciseChoice) => void;
}): ReactNode {
  const id = useId();
  return (
    <fieldset className={styles.picker}>
      <legend className={styles.legend}>Exercise</legend>
      {EXERCISE_CHOICES.map((exercise) => (
        <label key={exercise} className={styles.tile}>
          <input
            type="radio"
            name={id}
            checked={value === exercise}
            aria-labelledby={`${id}-${exercise}`}
            aria-describedby={`${id}-${exercise}-description`}
            onChange={() => {
              onChange(exercise);
            }}
          />
          <span className={styles.specimen} data-exercise={exercise} aria-hidden="true">
            {SPECIMENS[exercise]}
          </span>
          <span className={styles.text}>
            <span id={`${id}-${exercise}`} className={styles.name}>
              {EXERCISE_LABELS[exercise]}
            </span>
            <span id={`${id}-${exercise}-description`} className={styles.description}>
              {DESCRIPTIONS[exercise]}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
