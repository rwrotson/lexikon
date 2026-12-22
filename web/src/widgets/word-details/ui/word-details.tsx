import { useQuery } from '@tanstack/react-query';
import { type ReactNode, type RefObject, useId } from 'react';

import {
  blankToNull,
  ContextSentence,
  type DictionaryEntry,
  DictionaryEntryView,
  EntryPronunciation,
  formatFrequency,
  formatGrammar,
  formatDateTime,
  formatDue,
  languageName,
  languageTone,
  splitLines,
  splitTags,
  useWordRepository,
  wordFieldSchemas,
  wordNoteFieldSchemas,
  type Word,
  WordNotFoundError,
  wordQueries,
  WordStatusBadge,
} from '@/entities/word';
import { RelatedWord, useRelatedWords } from '@/features/add-related-word';
import { DeleteWordButton } from '@/features/delete-word';
import {
  EditableField,
  type EditGuard,
  EditScopeProvider,
  useEditScope,
  useRefreshDictionary,
} from '@/features/edit-word';
import { getErrorMessage } from '@/shared/api';
import { isShortcutTaken, useShortcuts } from '@/shared/lib/keyboard';
import { Button, ErrorState, Spinner } from '@/shared/ui';

import { MemoryCurve } from './memory-curve';
import styles from './word-details.module.css';

function ReviewHistory({ word }: { readonly word: Word }): ReactNode {
  const history = useQuery(wordQueries.history(useWordRepository(), word.id));
  if (history.isPending) {
    return <Spinner label="Loading review history" />;
  }
  if (history.isError) {
    return (
      <ErrorState
        title="Could not load the review history"
        message={getErrorMessage(history.error)}
        onRetry={() => void history.refetch()}
      />
    );
  }
  return <MemoryCurve word={word} reviews={history.data} />;
}

function EntryHeadline({
  entry,
  language,
}: {
  readonly entry: DictionaryEntry;
  readonly language: string;
}): ReactNode {
  const frequency = formatFrequency(entry);
  const grammar = formatGrammar(entry);
  return (
    <>
      {frequency !== null && <p className={styles.chip}>{frequency}</p>}
      <EntryPronunciation entry={entry} lang={language} />
      {grammar !== null && <p className={styles.grammar}>{grammar}</p>}
    </>
  );
}

/** A term and its editable value; an empty one shows only the button that adds it. */
function Row({
  term,
  empty,
  children,
}: {
  readonly term: string;
  readonly empty: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className={styles.row} data-empty={empty || undefined}>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Details({ word }: { readonly word: Word }): ReactNode {
  return (
    <dl className={styles.fields}>
      <Row term="Context" empty={word.context === null}>
        <EditableField
          name="context"
          label="Context"
          multiline
          value={word.context ?? ''}
          schema={wordFieldSchemas.context}
          toChanges={(text) => ({ context: blankToNull(text) })}
        >
          <div lang={word.language}>
            <ContextSentence context={word.context ?? ''} text={word.text} />
          </div>
        </EditableField>
      </Row>
      <Row term="Source" empty={word.sourceApp === null && word.sourceUrl === null}>
        {word.sourceApp !== null && <p>{word.sourceApp}</p>}
        <EditableField
          name="sourceUrl"
          label="Source link"
          type="url"
          value={word.sourceUrl ?? ''}
          schema={wordFieldSchemas.sourceUrl}
          toChanges={(text) => ({ sourceUrl: blankToNull(text) })}
        >
          <a
            className={styles.sourceLink}
            href={word.sourceUrl ?? undefined}
            target="_blank"
            rel="noreferrer"
          >
            {word.sourceUrl}
          </a>
        </EditableField>
      </Row>
      <Row term="Review" empty={false}>
        <span className={styles.schedule}>
          <WordStatusBadge status={word.status} />
          <span>{formatDue(word.dueAt)}</span>
        </span>
      </Row>
      <Row term="Added" empty={false}>
        <time dateTime={word.createdAt}>{formatDateTime(word.createdAt)}</time>
      </Row>
    </dl>
  );
}

function Hero({ word, titleId }: { readonly word: Word; readonly titleId: string }): ReactNode {
  return (
    <header className={styles.hero} data-tone={languageTone(word.language)}>
      <div className={styles.headword}>
        <p className={styles.language}>
          {word.language.toUpperCase()} · {languageName(word.language)}
        </p>
        <EditableField
          name="text"
          label="Word"
          keepValue
          value={word.text}
          schema={wordFieldSchemas.text}
          toChanges={(text) => ({ text: text.trim() })}
        >
          <h1 id={titleId} className={styles.title} lang={word.language} data-word-title={word.id}>
            {word.text}
          </h1>
        </EditableField>
        {word.entry !== null && <EntryHeadline entry={word.entry} language={word.language} />}
      </div>
      <div className={styles.translationPanel}>
        <p className={styles.label}>Translation</p>
        <EditableField
          name="translation"
          label="Translation"
          shortcut="E"
          value={word.translation}
          schema={wordFieldSchemas.translation}
          toChanges={(text) => ({ translation: text.trim() })}
        >
          <p className={styles.translation}>{word.translation}</p>
        </EditableField>
        <EditableField
          name="tags"
          label="Tags"
          hint="Separate tags with commas."
          value={word.tags.join(', ')}
          schema={wordNoteFieldSchemas.tags}
          toChanges={(text) => ({ tags: splitTags(text) })}
        >
          <ul className={styles.tags} aria-label="Tags">
            {word.tags.map((tag) => (
              <li key={tag} className={styles.tag}>
                #{tag}
              </li>
            ))}
          </ul>
        </EditableField>
      </div>
    </header>
  );
}

/** A panel of a long text of the user's own; without one it is just the button that adds it. */
function OwnPanel({
  id,
  title,
  empty,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly empty: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <section className={styles.panel} aria-labelledby={id} data-empty={empty || undefined}>
      <h2 id={id} className={styles.subtitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function OwnExamples({ word, id }: { readonly word: Word; readonly id: string }): ReactNode {
  return (
    <OwnPanel id={`${id}-own`} title="Your examples" empty={word.ownExamples.length === 0}>
      <EditableField
        name="ownExamples"
        label="Your examples"
        addLabel="Add examples"
        multiline
        hint="One sentence per line."
        value={word.ownExamples.join('\n')}
        schema={wordNoteFieldSchemas.ownExamples}
        toChanges={(text) => ({ ownExamples: splitLines(text) })}
      >
        <ul className={styles.ownExamples}>
          {word.ownExamples.map((example, index) => (
            // eslint-disable-next-line react-x/no-array-index-key -- lines may repeat
            <li key={index} lang={word.language}>
              {example}
            </li>
          ))}
        </ul>
      </EditableField>
    </OwnPanel>
  );
}

function Notes({ word, id }: { readonly word: Word; readonly id: string }): ReactNode {
  return (
    <OwnPanel id={`${id}-notes`} title="Your notes" empty={word.notes === null}>
      <EditableField
        name="notes"
        label="Notes"
        multiline
        hint="A mnemonic or anything you want to remember."
        value={word.notes ?? ''}
        schema={wordNoteFieldSchemas.notes}
        toChanges={(text) => ({ notes: blankToNull(text) })}
      >
        <p className={styles.notes}>{word.notes}</p>
      </EditableField>
    </OwnPanel>
  );
}

/** Terms of an entry that can be saved as words of their own. */
function relationTerms(entry: DictionaryEntry | null): string[] {
  if (entry === null) {
    return [];
  }
  const senses = [...entry.lexemes, ...entry.monolingualLexemes].flatMap((lexeme) => lexeme.senses);
  return [
    ...new Set([
      ...senses.flatMap((sense) => [...sense.synonyms, ...sense.antonyms]),
      ...entry.synonyms,
      ...entry.antonyms,
      ...entry.derived,
      ...entry.related,
    ]),
  ];
}

export interface Relations {
  /** Language the added words are translated into. */
  readonly nativeLanguage: string;
  /** Renders a link to a saved word. */
  readonly renderLink: (id: string, text: string) => ReactNode;
}

function LiveEntry({
  entry,
  language,
  relations,
  showSources,
}: {
  readonly entry: DictionaryEntry;
  readonly language: string;
  readonly relations: Relations;
  readonly showSources: boolean;
}): ReactNode {
  const words = useRelatedWords({
    language,
    nativeLanguage: relations.nativeLanguage,
    texts: relationTerms(entry),
  });
  return (
    <DictionaryEntryView
      entry={entry}
      showSources={showSources}
      renderRelation={(text) => (
        <RelatedWord text={text} words={words} renderLink={relations.renderLink} />
      )}
    />
  );
}

function DictionaryPanel({
  word,
  id,
  showSources,
  relations,
}: {
  readonly word: Word;
  readonly id: string;
  readonly showSources: boolean;
  readonly relations: Relations | undefined;
}): ReactNode {
  const refresh = useRefreshDictionary(word.id);
  return (
    <section className={styles.panel} aria-labelledby={`${id}-entry`}>
      <h2 id={`${id}-entry`} className={styles.subtitle}>
        Dictionary
      </h2>
      <div className={styles.actions}>
        {word.entryEdited ? (
          <p className={styles.muted}>Edited by hand.</p>
        ) : (
          <Button
            variant="secondary"
            disabled={refresh.isPending}
            onClick={() => {
              refresh.mutate();
            }}
          >
            {refresh.isPending ? 'Refreshing…' : 'Refresh from dictionary'}
          </Button>
        )}
      </div>
      {refresh.isError && <p role="alert">{getErrorMessage(refresh.error)}</p>}
      {word.entry !== null &&
        (relations ? (
          <LiveEntry
            entry={word.entry}
            language={word.language}
            relations={relations}
            showSources={showSources}
          />
        ) : (
          <DictionaryEntryView entry={word.entry} showSources={showSources} />
        ))}
    </section>
  );
}

/** E opens the translation. */
function EditShortcut(): null {
  const { open } = useEditScope();
  useShortcuts((event) => {
    if (event.key === 'e' && !isShortcutTaken(event)) {
      event.preventDefault();
      void open('translation');
    }
  });
  return null;
}

export interface WordDetailsProps {
  readonly wordId: string;
  readonly showSources?: boolean | undefined;
  /** Runs after the word is deleted, for example to leave its page. */
  readonly onDeleted: () => void;
  /** Makes the related terms of the entry links and buttons that add them. */
  readonly relations?: Relations | undefined;
  /** Renders the link that trains this word. */
  readonly renderTrain?: (wordId: string) => ReactNode;
  /** Receives the guard of the open field, for asking before the page is left. */
  readonly editGuardRef?: RefObject<EditGuard | null> | undefined;
}

/** A word with its details, dictionary entry, memory curve, editing in place, and deletion. */
export function WordDetails({
  wordId,
  onDeleted,
  showSources = true,
  relations,
  renderTrain,
  editGuardRef,
}: WordDetailsProps): ReactNode {
  const word = useQuery(wordQueries.detail(useWordRepository(), wordId));
  const id = useId();

  if (word.isPending) {
    return <Spinner label="Loading word" />;
  }
  if (word.isError && word.data === undefined) {
    return word.error instanceof WordNotFoundError ? (
      <ErrorState title="Word not found" message="It may have been deleted." />
    ) : (
      <ErrorState
        title="Could not load the word"
        message={getErrorMessage(word.error)}
        onRetry={() => void word.refetch()}
      />
    );
  }

  return (
    <EditScopeProvider wordId={wordId} guardRef={editGuardRef}>
      <EditShortcut />
      <article className={styles.root} aria-labelledby={`${id}-title`}>
        <Hero word={word.data} titleId={`${id}-title`} />
        <div className={styles.actions}>
          {renderTrain && <span className={styles.train}>{renderTrain(wordId)}</span>}
          <DeleteWordButton word={word.data} onDeleted={onDeleted} />
        </div>
        <div className={styles.columns}>
          <div className={styles.main}>
            <DictionaryPanel
              word={word.data}
              id={id}
              showSources={showSources}
              relations={relations}
            />
            <OwnExamples word={word.data} id={id} />
          </div>
          <div className={styles.side}>
            <section className={styles.panel} aria-labelledby={`${id}-details`}>
              <h2 id={`${id}-details`} className={styles.subtitle}>
                Details
              </h2>
              <Details word={word.data} />
            </section>
            <Notes word={word.data} id={id} />
            <section className={styles.panel} aria-labelledby={`${id}-history`}>
              <h2 id={`${id}-history`} className={styles.subtitle}>
                Review history
              </h2>
              <ReviewHistory word={word.data} />
            </section>
          </div>
        </div>
      </article>
    </EditScopeProvider>
  );
}
