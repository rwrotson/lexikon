import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { CreateWordForm } from '@/features/create-word';

import styles from './new-word-page.module.css';

/** Adds words by hand, one after another. */
export function NewWordPage(): ReactNode {
  return (
    <section className={styles.page}>
      <Link to="/words" className={styles.back}>
        ← All words
      </Link>
      <h1 className={styles.title}>Add a word</h1>
      <p className={styles.lead}>
        Words saved from the macOS app also get a suggested translation and a dictionary entry.
      </p>
      <CreateWordForm />
    </section>
  );
}
