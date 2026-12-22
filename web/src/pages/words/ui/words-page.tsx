import { getRouteApi, Link, Outlet, useNavigate, useParams } from '@tanstack/react-router';
import { type ReactNode, useLayoutEffect, useRef } from 'react';

import type { WordFilter } from '@/entities/word';
import { useMediaQuery } from '@/shared/lib/react';
import { WordList } from '@/widgets/word-list';

import styles from './words-page.module.css';

const route = getRouteApi('/_authenticated/words');

/** The list filters as URL params; the list does not choose words by id. */
const toSearch = ({ q, language, status, tag, difficult, sort }: WordFilter) => ({
  q,
  language,
  status,
  tag,
  difficult: difficult === true ? (true as const) : undefined,
  sort,
});

/** The fields that differ between two filters, including the cleared ones. */
const changedFields = (from: WordFilter, to: WordFilter): WordFilter => {
  const [before, after] = [toSearch(from), toSearch(to)];
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => before[key as keyof typeof before] !== value),
  );
};

/**
 * All saved words with the filters in the URL, next to the open word. Narrow screens show one of
 * the two and return to the same place in the list.
 */
export function WordsPage(): ReactNode {
  const filter = route.useSearch();
  const navigate = useNavigate();
  const wordId = useParams({ strict: false, select: (params) => params.wordId });
  const wide = useMediaQuery('(min-width: 64rem)');
  const list = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const listScroll = useRef(0);
  const shown = useRef(wordId);
  const Title = wordId === undefined ? 'h1' : 'p';

  // Layout effects stop listening before hiding the list moves the page.
  useLayoutEffect(() => {
    if (wide || wordId !== undefined) {
      return;
    }
    const remember = (): void => {
      listScroll.current = window.scrollY;
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => {
      window.removeEventListener('scroll', remember);
    };
  }, [wide, wordId]);

  useLayoutEffect(() => {
    const previous = shown.current;
    if (previous === wordId) {
      return;
    }
    shown.current = wordId;
    if (detail.current) {
      detail.current.scrollTop = 0;
    }
    if (wide) {
      return;
    }
    if (wordId === undefined) {
      window.scrollTo(0, listScroll.current);
      list.current
        ?.querySelector<HTMLElement>(`[data-word-id="${String(previous)}"] a`)
        ?.focus({ preventScroll: true });
    } else {
      window.scrollTo(0, 0);
      detail.current?.focus({ preventScroll: true });
    }
  }, [wide, wordId]);

  // Only for a deleted word, so its open field has nothing left to save.
  const showList = (): void => {
    void navigate({ to: '/words', search: true, resetScroll: false, ignoreBlocker: true });
  };

  return (
    <div className={styles.layout} data-open={wordId !== undefined || undefined}>
      <div ref={list} className={styles.list}>
        <WordList
          header={
            <div className={styles.header}>
              <Title className={styles.title}>Words</Title>
              <Link to="/words/new" className={styles.link}>
                Add word
              </Link>
            </div>
          }
          filter={filter}
          onFilterChange={(next) => {
            // `filter` lags behind the URL while a list loads; keep what was chosen meanwhile.
            const changes = changedFields(filter, next);
            void navigate({
              to: '.',
              search: (latest) => toSearch({ ...latest, ...changes }),
              replace: true,
              resetScroll: false,
            });
          }}
          activeId={wordId}
          onOpen={(id) =>
            void navigate({
              to: '/words/$wordId',
              params: { wordId: id },
              search: true,
              replace: wordId !== undefined,
              resetScroll: false,
            })
          }
          onDeleted={(ids) => {
            if (wordId !== undefined && ids.includes(wordId)) {
              showList();
            }
          }}
          renderTitle={(word) => (
            <Link
              to="/words/$wordId"
              params={{ wordId: word.id }}
              search
              resetScroll={false}
              className={styles.wordLink}
            >
              {word.text}
            </Link>
          )}
          renderTrain={(ids) => (
            <Link to="/review" search={{ ids: [...ids] }}>
              Train
            </Link>
          )}
        />
      </div>
      <section ref={detail} className={styles.detail} aria-label="Word" tabIndex={-1}>
        <Outlet />
      </section>
    </div>
  );
}
