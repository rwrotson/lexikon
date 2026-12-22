import { type ReactNode, useEffect, useRef } from 'react';

import styles from './entry-pronunciation.module.css';
import type { DictionaryEntry } from '../model/word';

/** IPA transcriptions of an entry, each with a play button when a recording exists. */
export function EntryPronunciation({
  entry,
  lang,
}: {
  readonly entry: DictionaryEntry;
  /** Language of the word, so screen readers pronounce the transcription correctly. */
  readonly lang: string;
}): ReactNode {
  const playing = useRef<HTMLAudioElement | null>(null);
  useEffect(
    () => () => {
      playing.current?.pause();
    },
    [],
  );
  const items = entry.pronunciations.filter(
    (pronunciation) => pronunciation.ipa !== null || pronunciation.audioUrl !== null,
  );
  if (items.length === 0) {
    return null;
  }
  return (
    <ul className={styles.list} aria-label="Pronunciation">
      {items.map((pronunciation) => (
        <li
          key={`${pronunciation.ipa ?? ''}${pronunciation.region ?? ''}${pronunciation.audioUrl ?? ''}`}
          className={styles.item}
        >
          {pronunciation.audioUrl !== null && (
            <button
              type="button"
              className={styles.play}
              aria-label={`Play pronunciation${pronunciation.region === null ? '' : ` (${pronunciation.region})`}`}
              onClick={() => {
                const { audioUrl } = pronunciation;
                if (audioUrl !== null) {
                  playing.current?.pause();
                  playing.current = new Audio(audioUrl);
                  void playing.current.play().catch(() => undefined);
                }
              }}
            >
              <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 4v16l13-8z" />
              </svg>
            </button>
          )}
          {pronunciation.ipa !== null && <span lang={`${lang}-fonipa`}>{pronunciation.ipa}</span>}
          {pronunciation.region !== null && (
            <span className={styles.region}>{pronunciation.region}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
