import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useCurrentUser } from '@/entities/session';
import { CreateWordForm } from '@/features/create-word';

import styles from './new-word-page.module.css';

/** Adds words with translation and dictionary suggestions, one after another. */
export function NewWordPage(): ReactNode {
  const preferences = useCurrentUser()?.preferences;
  return (
    <section className={styles.page}>
      <Link to="/words" className={styles.back}>
        ← All words
      </Link>
      <h1 className={styles.title}>Add a word</h1>
      <CreateWordForm
        defaultLanguage={preferences?.defaultWordLanguage}
        showSources={preferences?.showDictionarySources}
      />
    </section>
  );
}
