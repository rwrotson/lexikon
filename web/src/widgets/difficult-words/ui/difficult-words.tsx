import { useInfiniteQuery } from '@tanstack/react-query';
import { type ReactNode, useId } from 'react';

import { languageName, useWordRepository, type Word, wordQueries } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { ErrorState } from '@/shared/ui';

import styles from './difficult-words.module.css';

const SHOWN = 5;

export interface DifficultWordsProps {
  /** Link to a word's page, named by the word. */
  readonly renderWordLink: (word: Word) => ReactNode;
  /** Link that starts a review of the difficult words. */
  readonly renderTrainLink: (label: string) => ReactNode;
}

function Words({
  words,
  renderWordLink,
}: {
  readonly words: readonly Word[];
  readonly renderWordLink: DifficultWordsProps['renderWordLink'];
}): ReactNode {
  return (
    <ul className={styles.words}>
      {words.map((word) => (
        <li key={word.id}>
          <span className={styles.word} lang={word.language} data-word-title={word.id}>
            {renderWordLink(word)}
          </span>
          <span className={styles.translation}>{word.translation}</span>
          <span className={styles.language}>{languageName(word.language)}</span>
        </li>
      ))}
    </ul>
  );
}

function Block({
  action,
  children,
}: {
  readonly action?: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  const titleId = useId();
  return (
    <section className={styles.root} aria-labelledby={titleId}>
      <div className={styles.heading}>
        <h2 id={titleId} className={styles.title}>
          Difficult words
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The hardest words with a way to train them; renders nothing when there are none. */
export function DifficultWords({
  renderWordLink,
  renderTrainLink,
}: DifficultWordsProps): ReactNode {
  const query = useInfiniteQuery(
    wordQueries.list(useWordRepository(), { difficult: true, sort: 'difficulty' }),
  );
  if (query.data === undefined) {
    return query.isError ? (
      <Block>
        <ErrorState
          title="Could not load difficult words"
          message={getErrorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      </Block>
    ) : null;
  }
  const words = query.data.pages[0]?.words.slice(0, SHOWN) ?? [];
  if (words.length === 0) {
    return null;
  }
  return (
    <Block action={<div className={styles.train}>{renderTrainLink('Train difficult words')}</div>}>
      <Words words={words} renderWordLink={renderWordLink} />
    </Block>
  );
}
