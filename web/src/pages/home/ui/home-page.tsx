import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { DifficultWords } from '@/widgets/difficult-words';
import { LanguageDecks } from '@/widgets/language-decks';

import styles from './home-page.module.css';

/** Start page: what is waiting for review today. */
export function HomePage(): ReactNode {
  return (
    <div className={styles.page}>
      <LanguageDecks
        renderStartLink={(language, label) => (
          <Link to="/review" search={language === undefined ? {} : { language }}>
            {label}
          </Link>
        )}
        renderAddLink={(label) => <Link to="/words/new">{label}</Link>}
      />
      <DifficultWords
        renderWordLink={(word) => (
          <Link to="/words/$wordId" params={{ wordId: word.id }}>
            {word.text}
          </Link>
        )}
        renderTrainLink={(label) => (
          <Link to="/review" search={{ difficult: true }}>
            {label}
          </Link>
        )}
      />
    </div>
  );
}
