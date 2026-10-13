import type { ReactNode } from 'react';

import styles from './word-status-badge.module.css';
import { STATUS_LABELS } from '../lib/format';
import type { WordStatus } from '../model/word';

/** Label for a word's learning stage. */
export function WordStatusBadge({ status }: { readonly status: WordStatus }): ReactNode {
  return (
    <span className={styles.badge} data-status={status}>
      {STATUS_LABELS[status]}
    </span>
  );
}
