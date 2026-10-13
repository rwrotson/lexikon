import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { APP_NAME } from '@/shared/config';
import { ReviewSummary } from '@/widgets/review-summary';

import styles from './home-page.module.css';

/** Start page: what is waiting for review today. */
export function HomePage(): ReactNode {
  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{APP_NAME}</h1>
      <ReviewSummary
        startAction={
          <Link to="/review" className={styles.cta}>
            Start review
          </Link>
        }
      />
    </section>
  );
}
