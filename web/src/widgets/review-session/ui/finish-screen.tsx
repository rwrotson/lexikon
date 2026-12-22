import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef } from 'react';

import { languageTone, useWordRepository, type Word, wordQueries } from '@/entities/word';
import { Button } from '@/shared/ui';

import styles from './finish-screen.module.css';
import { overviewCounts } from './start-screen';
import { count } from '../lib/count';
import type { FirstAnswer } from '../model/session';
import { MORE_NEW_WORDS } from '../model/start-session';

function Score({ answers }: { readonly answers: readonly FirstAnswer[] }): ReactNode {
  const recalled = answers.filter(({ grade }) => grade !== 'again').length;
  const practice = answers.filter(({ recorded }) => !recorded).length;
  if (answers.length === 0) {
    return <p className={styles.sentence}>No words were reviewed.</p>;
  }
  return (
    <>
      <p className={styles.score}>{Math.round((100 * recalled) / answers.length)}%</p>
      <p className={styles.sentence}>
        {recalled} of {count(answers.length, 'word')} recalled at the first try.
      </p>
      <div className={styles.tape} aria-hidden="true">
        {answers.map(({ word, grade }) => (
          <i key={word.id} data-grade={grade} />
        ))}
      </div>
      {practice > 0 && (
        <p className={styles.note}>
          {practice === answers.length
            ? 'This was practice, so the schedule has not changed.'
            : `${count(practice, 'answer')} ${practice === 1 ? 'was' : 'were'} practice and did not change the schedule.`}
        </p>
      )}
    </>
  );
}

function Forgotten({
  answers,
  renderWordLink,
}: {
  readonly answers: readonly FirstAnswer[];
  readonly renderWordLink: (word: Word) => ReactNode;
}): ReactNode {
  const forgotten = answers.filter(({ grade }) => grade === 'again');
  if (forgotten.length === 0) {
    return null;
  }
  return (
    <section className={styles.forgotten} aria-labelledby="forgotten-words">
      <h3 id="forgotten-words" className={styles.subtitle}>
        Worth another look
      </h3>
      <ul className={styles.words}>
        {forgotten.map(({ word }) => (
          <li key={word.id}>
            <span className={styles.word} lang={word.language}>
              {renderWordLink(word)}
            </span>{' '}
            <span className={styles.translation}>{word.translation}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Totals after the session; the cached overview predates it, so it is not used while loading. */
function useFreshCounts(language: string | undefined) {
  const overview = useQuery(wordQueries.overview(useWordRepository()));
  const counts =
    overview.data === undefined || overview.isFetching
      ? undefined
      : overviewCounts(overview.data, language);
  return { counts, isError: overview.isError };
}

function forecast({ counts, isError }: ReturnType<typeof useFreshCounts>): string {
  if (counts === undefined) {
    return isError
      ? 'Could not check when the next words are due.'
      : 'Checking when the next words are due…';
  }
  if (counts.due > 0) {
    return `${count(counts.due, 'word')} still due now, ${String(counts.dueNextDay)} more within 24 hours.`;
  }
  return counts.dueNextDay > 0
    ? `${count(counts.dueNextDay, 'word')} will be due within 24 hours.`
    : 'Nothing is due within 24 hours.';
}

/** Results of a session and what comes next. */
export function FinishScreen({
  title,
  language,
  answers,
  renderWordLink,
  isStarting,
  problem,
  onMoreNewWords,
  onLeave,
  undoButton,
}: {
  readonly title: string;
  readonly language: string | undefined;
  readonly answers: readonly FirstAnswer[];
  readonly renderWordLink: (word: Word) => ReactNode;
  readonly isStarting: boolean;
  readonly problem: string | undefined;
  readonly onMoreNewWords: (() => void) | undefined;
  readonly onLeave: () => void;
  readonly undoButton: ReactNode;
}): ReactNode {
  const heading = useRef<HTMLHeadingElement>(null);
  const fresh = useFreshCounts(language);
  const more = Math.min(fresh.counts?.new ?? 0, MORE_NEW_WORDS);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className={styles.finish}>
      <h1 className={styles.title}>{title}</h1>
      <div className={styles.columns}>
        <div
          className={styles.card}
          data-tone={language === undefined ? undefined : languageTone(language)}
        >
          <h2 ref={heading} tabIndex={-1} className={styles.heading}>
            Session finished
          </h2>
          <Score answers={answers} />
        </div>
        <div className={styles.next}>
          <Forgotten answers={answers} renderWordLink={renderWordLink} />
          <p className={styles.forecast}>{forecast(fresh)}</p>
          <div className={styles.actions}>
            {onMoreNewWords !== undefined && more > 0 && (
              <Button disabled={isStarting} onClick={onMoreNewWords}>
                {count(more, 'more new word')}
              </Button>
            )}
            <Button variant="secondary" disabled={isStarting} onClick={onLeave}>
              New session
            </Button>
            {undoButton}
          </div>
          {problem !== undefined && (
            <p role="alert" className={styles.problem}>
              {problem}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
