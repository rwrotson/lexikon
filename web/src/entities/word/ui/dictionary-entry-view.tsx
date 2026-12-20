import { type ReactNode, useId } from 'react';

import styles from './dictionary-entry-view.module.css';
import type { DictionaryEntry } from '../model/word';

/** Shows a dictionary entry: parts of speech, numbered senses with examples, and synonyms. */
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
      {entry.lexemes.map((lexeme) => (
        <div key={lexeme.partOfSpeech} className={styles.lexeme}>
          <p className={styles.partOfSpeech}>{lexeme.partOfSpeech}</p>
          <ol className={styles.senses}>
            {lexeme.senses.map((sense) => (
              <li key={sense.definition} className={styles.sense}>
                <div>
                  {sense.definition}
                  {sense.examples.length > 0 && (
                    <ul className={styles.examples}>
                      {sense.examples.map((example) => (
                        <li key={example}>{example}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      ))}
      {entry.synonyms.length > 0 && (
        <div className={styles.relations}>
          <p className={styles.label}>Synonyms</p>
          <ul className={styles.chips}>
            {entry.synonyms.map((synonym) => (
              <li key={synonym} className={styles.chip}>
                {synonym}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
