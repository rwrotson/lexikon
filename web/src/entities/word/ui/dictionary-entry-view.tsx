import { type ReactNode, useId } from 'react';

import styles from './dictionary-entry-view.module.css';
import type { DictionaryEntry } from '../model/word';

/** Shows a dictionary entry: parts of speech, numbered senses with examples, and synonyms. */
export function DictionaryEntryView({ entry }: { readonly entry: DictionaryEntry }): ReactNode {
  const headingId = useId();
  return (
    <section className={styles.entry} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.headword}>
        {entry.headword}
      </h3>
      {entry.formOf !== null && <p className={styles.muted}>{entry.formOf}</p>}
      {entry.lexemes.map((lexeme) => (
        <div key={lexeme.partOfSpeech} className={styles.lexeme}>
          <p className={styles.partOfSpeech}>{lexeme.partOfSpeech}</p>
          <ol className={styles.senses}>
            {lexeme.senses.map((sense) => (
              <li key={sense.definition}>
                {sense.definition}
                {sense.examples.length > 0 && (
                  <ul className={styles.examples}>
                    {sense.examples.map((example) => (
                      <li key={example}>{example}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {entry.synonyms.length > 0 && (
        <p>
          <span className={styles.muted}>Synonyms: </span>
          {entry.synonyms.join(', ')}
        </p>
      )}
      {entry.sourceUrl !== null && (
        <a className={styles.source} href={entry.sourceUrl} target="_blank" rel="noreferrer">
          Wiktionary
        </a>
      )}
    </section>
  );
}
