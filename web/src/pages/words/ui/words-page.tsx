import { getRouteApi, Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { WordList } from '@/widgets/word-list';

import styles from './words-page.module.css';

const route = getRouteApi('/_authenticated/words');

/** All saved words, with the filters kept in the URL. */
export function WordsPage(): ReactNode {
  const filter = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <section className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>Words</h1>
        <Link to="/words/new" className={styles.link}>
          Add word
        </Link>
      </div>
      <WordList
        filter={filter}
        onFilterChange={(next) => void navigate({ search: next, replace: true })}
        renderTitle={(word) => (
          <Link to="/words/$wordId" params={{ wordId: word.id }} className={styles.wordLink}>
            {word.text}
          </Link>
        )}
      />
    </section>
  );
}
