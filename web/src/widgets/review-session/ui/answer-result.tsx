import { type ReactNode, useEffect, useId, useRef } from 'react';

import type { Word } from '@/entities/word';

import styles from './answer-result.module.css';
import { diffAnswer } from '../lib/answer';
import type { Attempt } from '../model/session';

function verdict(result: Attempt['result'], isBlank: boolean): string {
  if (isBlank) {
    return 'Here is the word';
  }
  return result === 'correct'
    ? 'Correct'
    : result === 'diacritics'
      ? 'Almost: check the accents'
      : 'Not quite';
}

/** Verdict on a typed answer with its differences; takes focus so it is read out. */
export function AnswerResult({
  word,
  attempt,
}: {
  readonly word: Word;
  readonly attempt: Attempt;
}): ReactNode {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const typed = attempt.typed?.trim() ?? '';
  const showDifference = attempt.result !== 'correct' && typed !== '';

  useEffect(() => {
    root.current?.focus();
  }, []);

  return (
    <div
      ref={root}
      id={id}
      tabIndex={-1}
      role="group"
      aria-labelledby={id}
      className={styles.result}
      data-result={attempt.result}
    >
      <p className={styles.verdict}>{verdict(attempt.result, typed === '')}</p>{' '}
      {showDifference && (
        <p className={styles.comparison}>
          You typed{' '}
          <span className={styles.typed} lang={word.language}>
            {typed}
          </span>
          {attempt.result === 'diacritics' && (
            <>
              , the word is{' '}
              <span className={styles.expected} lang={word.language}>
                {diffAnswer(word.text, typed).map(({ text, changed }, index) =>
                  changed ? (
                    // eslint-disable-next-line react-x/no-array-index-key -- the parts never move
                    <em key={index}>{text}</em>
                  ) : (
                    text
                  ),
                )}
              </span>
            </>
          )}
        </p>
      )}
    </div>
  );
}
