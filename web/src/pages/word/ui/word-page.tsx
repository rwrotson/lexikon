import { getRouteApi, Link, useBlocker } from '@tanstack/react-router';
import { type ReactNode, useRef } from 'react';

import { useCurrentUser } from '@/entities/session';
import { Button } from '@/shared/ui';
import { type EditGuard, WordDetails } from '@/widgets/word-details';
import { useWordNeighbors } from '@/widgets/word-list';

import styles from './word-page.module.css';

const route = getRouteApi('/_authenticated/words/$wordId');

/** Buttons to the previous and next words of the list; the list itself handles J and K. */
function Steps({ wordId }: { readonly wordId: string }): ReactNode {
  const filter = route.useSearch();
  const navigate = route.useNavigate();
  const { previousId, hasNext, loadNextId } = useWordNeighbors(filter, wordId);
  const open = (id: string | undefined): void => {
    if (id !== undefined) {
      void navigate({
        to: '/words/$wordId',
        params: { wordId: id },
        search: true,
        replace: true,
        resetScroll: false,
      });
    }
  };

  if (previousId === undefined && !hasNext) {
    return null;
  }
  return (
    <nav className={styles.steps} aria-label="Neighboring words">
      <Button
        variant="secondary"
        disabled={previousId === undefined}
        aria-keyshortcuts="K"
        onClick={() => {
          open(previousId);
        }}
      >
        Previous
        <kbd className={styles.key} aria-hidden="true">
          K
        </kbd>
      </Button>
      <Button
        variant="secondary"
        disabled={!hasNext}
        aria-keyshortcuts="J"
        onClick={() => void loadNextId().then(open)}
      >
        Next
        <kbd className={styles.key} aria-hidden="true">
          J
        </kbd>
      </Button>
    </nav>
  );
}

/** One word: details, dictionary entry, memory curve, editing, and deletion. */
export function WordPage(): ReactNode {
  const { wordId } = route.useParams();
  const navigate = route.useNavigate();
  const user = useCurrentUser();
  const guard = useRef<EditGuard | null>(null);
  // Leaving the word saves the open field first and stays when that is not possible.
  useBlocker({
    shouldBlockFn: async ({ current, next }) =>
      next.pathname !== current.pathname &&
      next.pathname !== '/login' &&
      guard.current?.isDirty() === true &&
      !(await guard.current.flush()),
    enableBeforeUnload: () => guard.current?.isDirty() === true,
  });

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <Link to="/words" search resetScroll={false} className={styles.back}>
          ← All words
        </Link>
        <Steps wordId={wordId} />
      </div>
      <WordDetails
        // A new word must not inherit the open field of the previous one.
        key={wordId}
        editGuardRef={guard}
        showSources={user?.preferences.showDictionarySources}
        wordId={wordId}
        relations={
          user
            ? {
                nativeLanguage: user.nativeLanguage,
                renderLink: (id, text) => (
                  <Link to="/words/$wordId" params={{ wordId: id }} search resetScroll={false}>
                    {text}
                  </Link>
                ),
              }
            : undefined
        }
        renderTrain={(id) => (
          <Link to="/review" search={{ ids: [id] }}>
            Train now
          </Link>
        )}
        onDeleted={() =>
          void navigate({ to: '/words', search: true, resetScroll: false, ignoreBlocker: true })
        }
      />
    </div>
  );
}
