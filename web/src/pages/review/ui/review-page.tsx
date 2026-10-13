import { getRouteApi } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { FlashcardSession } from '@/widgets/flashcard-session';

import styles from './review-page.module.css';

const route = getRouteApi('/_authenticated/review');

/** Flashcard review, optionally limited to one language with `?language=`. */
export function ReviewPage(): ReactNode {
  const { language } = route.useSearch();
  return (
    <section className={styles.page}>
      <h1 className={styles.title}>Review{language === undefined ? '' : ` · ${language}`}</h1>
      <FlashcardSession key={language ?? ''} {...(language === undefined ? {} : { language })} />
    </section>
  );
}
