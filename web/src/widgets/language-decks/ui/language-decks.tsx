import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId } from 'react';

import {
  formatCount,
  type LanguageOverview,
  languageName,
  languageTone,
  useWordRepository,
  wordQueries,
} from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Spinner } from '@/shared/ui';

import styles from './language-decks.module.css';

/** What to say when no word is waiting. */
const later = (dueNextDay: number): string =>
  dueNextDay > 0
    ? `${formatCount(dueNextDay, 'word')} will be due within 24 hours.`
    : 'Nothing is due within 24 hours.';

export interface LanguageDecksProps {
  /** Link that starts a review of one language, or of all of them when it is `undefined`. */
  readonly renderStartLink: (language: string | undefined, label: string) => ReactNode;
  /** Link to the form that adds a word, offered while the dictionary is empty. */
  readonly renderAddLink: (label: string) => ReactNode;
}

function Deck({
  deck,
  renderStartLink,
}: {
  readonly deck: LanguageOverview;
  readonly renderStartLink: LanguageDecksProps['renderStartLink'];
}): ReactNode {
  const titleId = useId();
  const { language, total, due, new: fresh, mature, dueNextDay } = deck;
  const name = languageName(language);
  // Rounded down, so that 100% means every word.
  const share = total === 0 ? 0 : Math.floor((100 * mature) / total);
  return (
    <li className={styles.slot}>
      <article className={styles.deck} data-tone={languageTone(language)} aria-labelledby={titleId}>
        <div className={styles.heading}>
          <h3 id={titleId} className={styles.name}>
            {name}
          </h3>
          <p className={styles.total}>{formatCount(total, 'word')}</p>
        </div>
        <dl className={styles.counts}>
          <div>
            <dt>Due</dt>
            <dd>{due}</dd>
          </div>
          <div>
            <dt>New</dt>
            <dd>{fresh}</dd>
          </div>
        </dl>
        <div className={styles.progress}>
          <p>
            {share}% mature, {mature} of {formatCount(total, 'word')}
          </p>
          <div className={styles.meter} aria-hidden="true">
            <i style={{ inlineSize: `${String(share)}%` }} />
          </div>
        </div>
        {due + fresh > 0 ? (
          <div className={styles.action}>{renderStartLink(language, `Review ${name}`)}</div>
        ) : (
          <p className={styles.rest}>
            <strong>Caught up.</strong> {later(dueNextDay)}
          </p>
        )}
      </article>
    </li>
  );
}

function Today({
  languages,
  renderStartLink,
  renderAddLink,
}: LanguageDecksProps & { readonly languages: readonly LanguageOverview[] }): ReactNode {
  if (languages.length === 0) {
    return (
      <>
        <p className={styles.headline}>No words yet</p>
        <p className={styles.details}>
          Add a word here, or save words from any app with Lexikon for macOS: select a word and
          choose Lex in the context menu.
        </p>
        <div className={styles.start}>{renderAddLink('Add your first word')}</div>
      </>
    );
  }
  const sum = (key: 'due' | 'new' | 'dueNextDay'): number =>
    languages.reduce((total, item) => total + item[key], 0);
  const due = sum('due');
  const fresh = sum('new');
  if (due + fresh === 0) {
    return (
      <>
        <p className={styles.headline}>All caught up</p>
        <p className={styles.details}>{later(sum('dueNextDay'))}</p>
      </>
    );
  }
  return (
    <>
      <p className={styles.headline}>{formatCount(due + fresh, 'word')} waiting</p>
      <p className={styles.details}>
        {due} due and {fresh} new.
      </p>
      <div className={styles.start}>{renderStartLink(undefined, 'Start review')}</div>
    </>
  );
}

/** What is waiting today: a start for everything and a deck for each language. */
export function LanguageDecks(props: LanguageDecksProps): ReactNode {
  const overview = useQuery(wordQueries.overview(useWordRepository()));
  const decksId = useId();
  const languages = overview.data?.languages;
  return (
    <div className={styles.root}>
      <div className={styles.hero}>
        <h1 className={styles.title}>Today</h1>
        {languages === undefined ? (
          overview.isError ? (
            <ErrorState
              title="Could not load your words"
              message={getErrorMessage(overview.error)}
              onRetry={() => void overview.refetch()}
            />
          ) : (
            <Spinner label="Counting words" />
          )
        ) : (
          <Today {...props} languages={languages} />
        )}
      </div>
      {languages !== undefined && languages.length > 0 && (
        <section className={styles.decks} aria-labelledby={decksId}>
          <h2 id={decksId} className={styles.subtitle}>
            Languages
          </h2>
          <ul className={styles.list}>
            {languages.map((deck) => (
              <Deck key={deck.language} deck={deck} renderStartLink={props.renderStartLink} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
