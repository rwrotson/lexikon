import { type ReactNode, useId, useState } from 'react';

import styles from './dictionary-entry-view.module.css';
import type { DictionaryEntry, EntrySource, Example, Lexeme } from '../model/word';

function ExampleLine({
  example,
  showSources,
}: {
  readonly example: Example;
  readonly showSources: boolean;
}): ReactNode {
  const source = showSources ? example.source : null;
  return (
    <>
      <span className={styles.exampleText}>{example.text}</span>
      {(example.translation !== null || source !== null) && (
        <span className={styles.translation}>
          {example.translation}
          {example.translation !== null && source !== null && ' · '}
          {source}
        </span>
      )}
    </>
  );
}

function Chips({
  title,
  items,
}: {
  readonly title: string;
  readonly items: readonly string[];
}): ReactNode {
  if (items.length === 0) {
    return null;
  }
  return (
    <div className={styles.relations}>
      <p className={styles.label}>{title}</p>
      <ul className={styles.chips}>
        {items.map((item) => (
          <li key={item} className={styles.chip}>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Lexemes({
  lexemes,
  showSources,
}: {
  readonly lexemes: readonly Lexeme[];
  readonly showSources: boolean;
}): ReactNode {
  return lexemes.map((lexeme) => (
    <div key={lexeme.partOfSpeech} className={styles.lexeme}>
      <p className={styles.partOfSpeech}>{lexeme.partOfSpeech}</p>
      <ol className={styles.senses}>
        {lexeme.senses.map((sense) => (
          <li key={sense.definition} className={styles.sense}>
            <div>
              {sense.labels.length > 0 && (
                <ul className={styles.labels} aria-label="Usage">
                  {sense.labels.map((label) => (
                    <li key={label}>{label}</li>
                  ))}
                </ul>
              )}
              {sense.definition}
              {sense.examples.length > 0 && (
                <ul className={styles.examples}>
                  {sense.examples.map((example) => (
                    <li key={example}>{example}</li>
                  ))}
                </ul>
              )}
              {sense.translatedExamples.length > 0 && (
                <ul className={styles.translated}>
                  {sense.translatedExamples.map((example) => (
                    <li key={example.text}>
                      <ExampleLine example={example} showSources={showSources} />
                    </li>
                  ))}
                </ul>
              )}
              {sense.synonyms.length > 0 && (
                <p className={styles.muted}>Synonyms: {sense.synonyms.join(', ')}</p>
              )}
              {sense.antonyms.length > 0 && (
                <p className={styles.muted}>Antonyms: {sense.antonyms.join(', ')}</p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  ));
}

function SourceList({ sources }: { readonly sources: readonly EntrySource[] }): ReactNode {
  if (sources.length === 0) {
    return null;
  }
  return (
    <ul className={styles.attribution} aria-label="Sources">
      {sources.map((source) => (
        <li key={source.name}>
          {source.url === null ? (
            source.name
          ) : (
            <a href={source.url} target="_blank" rel="noreferrer">
              {source.name}
            </a>
          )}
          {source.license !== null && ` (${source.license})`}
        </li>
      ))}
    </ul>
  );
}

function CompactSources({
  entry,
  lexemes,
}: {
  readonly entry: DictionaryEntry;
  readonly lexemes: readonly Lexeme[];
}): ReactNode {
  const examples = new Map<string, Example>();
  const senseExamples = lexemes.flatMap((lexeme) =>
    lexeme.senses.flatMap((sense) => sense.translatedExamples),
  );
  for (const example of [...senseExamples, ...entry.examples]) {
    if (example.source !== null) {
      examples.set(JSON.stringify([example.text, example.source]), example);
    }
  }
  if (entry.sources.length === 0 && examples.size === 0) {
    return null;
  }
  return (
    <details className={styles.sourceDetails}>
      <summary className={styles.sourceSummary}>Sources</summary>
      <SourceList sources={entry.sources} />
      {examples.size > 0 && (
        <ul className={styles.exampleAttribution} aria-label="Example credits">
          {Array.from(examples, ([key, example]) => (
            <li key={key}>
              <q>{example.text}</q> · {example.source}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function EntryHeading({
  entry,
  headingId,
}: {
  readonly entry: DictionaryEntry;
  readonly headingId: string;
}): ReactNode {
  return (
    <>
      <div className={styles.top}>
        <h3 id={headingId} className={styles.headword}>
          {entry.headword}
        </h3>
        {entry.sourceUrl !== null && (
          <a className={styles.source} href={entry.sourceUrl} target="_blank" rel="noreferrer">
            Wiktionary
          </a>
        )}
      </div>
      {entry.formOf !== null && <p className={styles.muted}>{entry.formOf}</p>}
    </>
  );
}

/** Shows the dictionary entry with inline or collapsible source credits. */
export function DictionaryEntryView({
  entry,
  showSources = true,
}: {
  readonly entry: DictionaryEntry;
  readonly showSources?: boolean | undefined;
}): ReactNode {
  const headingId = useId();
  const [own, setOwn] = useState(true);
  const switchable = entry.monolingualLexemes.length > 0;
  const lexemes = switchable && own ? entry.monolingualLexemes : entry.lexemes;
  return (
    <section className={styles.entry} aria-labelledby={headingId}>
      <EntryHeading entry={entry} headingId={headingId} />
      {switchable && (
        <div className={styles.switcher} role="group" aria-label="Meanings language">
          <button
            type="button"
            className={styles.switch}
            aria-pressed={own}
            onClick={() => {
              setOwn(true);
            }}
          >
            In the word’s language
          </button>
          <button
            type="button"
            className={styles.switch}
            aria-pressed={!own}
            onClick={() => {
              setOwn(false);
            }}
          >
            In English
          </button>
        </div>
      )}
      <Lexemes lexemes={lexemes} showSources={showSources} />
      {entry.examples.length > 0 && (
        <div className={styles.section}>
          <h4 className={styles.sectionTitle}>Examples</h4>
          <ul className={styles.exampleList}>
            {entry.examples.map((example) => (
              <li key={example.text}>
                <ExampleLine example={example} showSources={showSources} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <Chips title="Synonyms" items={entry.synonyms} />
      <Chips title="Antonyms" items={entry.antonyms} />
      <Chips title="Derived & compounds" items={entry.derived} />
      <Chips title="Related terms" items={entry.related} />
      <Chips title="Collocations" items={entry.collocations} />
      {entry.etymology !== null && (
        <div className={styles.section}>
          <h4 className={styles.sectionTitle}>Etymology</h4>
          <p className={styles.etymology}>{entry.etymology}</p>
        </div>
      )}
      {showSources ? (
        <SourceList sources={entry.sources} />
      ) : (
        <CompactSources entry={entry} lexemes={lexemes} />
      )}
    </section>
  );
}
