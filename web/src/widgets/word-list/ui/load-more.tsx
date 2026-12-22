import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { Button, Spinner } from '@/shared/ui';

import styles from './word-list.module.css';
import { useNearEnd } from '../model/use-near-end';

function Failure({ error }: { readonly error: Error | null }): ReactNode {
  return (
    error !== null && (
      <p role="alert" className={styles.error}>
        {getErrorMessage(error)}
      </p>
    )
  );
}

function LoadButton({
  loading,
  onClick,
}: {
  readonly loading: boolean;
  readonly onClick: () => void;
}): ReactNode {
  return (
    <Button variant="secondary" disabled={loading} onClick={onClick}>
      {loading ? 'Loading…' : 'Load more'}
    </Button>
  );
}

/** Loads the next page as the end of the list comes near; a button covers failures. */
export function LoadMore({
  hasMore,
  busy,
  loading,
  error,
  loaded,
  onLoadMore,
}: {
  readonly hasMore: boolean;
  readonly busy: boolean;
  readonly loading: boolean;
  readonly error: Error | null;
  readonly loaded: number;
  readonly onLoadMore: () => void;
}): ReactNode {
  const supported = typeof IntersectionObserver !== 'undefined';
  const failed = error !== null;
  // Without the observer, or after a failure, loading is up to the button.
  const manual = hasMore && (failed || !supported);
  const sentinel = useNearEnd({
    active: supported && hasMore && !busy && !failed,
    loaded,
    onNear: onLoadMore,
  });

  return (
    <>
      <div ref={sentinel} />
      <Failure error={error} />
      {manual ? (
        <LoadButton loading={loading} onClick={onLoadMore} />
      ) : (
        loading && <Spinner label="Loading more words" />
      )}
    </>
  );
}
