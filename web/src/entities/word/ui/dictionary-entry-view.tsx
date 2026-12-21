import { type ReactNode, useId, useState } from 'react';

import styles from './dictionary-entry-view.module.css';
import type { DictionaryEntry, Example, Lexeme } from '../model/word';

function ExampleLine({ example }: { readonly example: Example }): ReactNode {
  return (
    <>
      <span className={styles.exampleText}>{example.text}</span>
      {example.translation !== null && (
        <span className={styles.translation}>
          {example.translation}
          {example.source !== null && ` · ${example.source}`}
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

function Lexemes({ lexemes }: { readonly lexemes: readonly Lexeme[] }): ReactNode {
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
                      <ExampleLine example={example} />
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

function Meanings({ entry }: { readonly entry: DictionaryEntry }): ReactNode {
  const [own, setOwn] = useState(true);
  const switchable = entry.monolingualLexemes.length > 0;
  return (
    <>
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
      <Lexemes lexemes={switchable && own ? entry.monolingualLexemes : entry.lexemes} />
    </>
  );
}

/** Shows a dictionary entry: numbered senses with examples, relations, etymology, and sources. */
export function DictionaryEntryView({ entry }: { readonly entry: DictionaryEntry }): ReactNode {
  const headingId = useId();
  return (
    <section className={styles.entry} aria-labelledby={headingId}>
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
      <Meanings entry={entry} />
      {entry.examples.length > 0 && (
        <div className={styles.section}>
          <h4 className={styles.sectionTitle}>Examples</h4>
          <ul className={styles.exampleList}>
            {entry.examples.map((example) => (
              <li key={example.text}>
                <ExampleLine example={example} />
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
      {entry.sources.length > 0 && (
        <ul className={styles.attribution} aria-label="Sources">
          {entry.sources.map((source) => (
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
      )}
    </section>
  );
}
