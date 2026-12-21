import { getRouteApi, Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useCurrentUser } from '@/entities/session';
import { WordDetails } from '@/widgets/word-details';

import styles from './word-page.module.css';

const route = getRouteApi('/_authenticated/words/$wordId');

/** One word: details, dictionary entry, history, editing, and deletion. */
export function WordPage(): ReactNode {
  const { wordId } = route.useParams();
  const navigate = route.useNavigate();
  const preferences = useCurrentUser()?.preferences;
  return (
    <section className={styles.page}>
      <Link to="/words" className={styles.back}>
        ← All words
      </Link>
      <WordDetails
        showSources={preferences?.showDictionarySources}
        wordId={wordId}
        onDeleted={() => void navigate({ to: '/words' })}
      />
    </section>
  );
}
