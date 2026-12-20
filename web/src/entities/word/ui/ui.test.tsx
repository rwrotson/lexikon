import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { makeWord } from '../testing';
import { ContextSentence } from './context-sentence';
import { DictionaryEntryView } from './dictionary-entry-view';
import { WordCard } from './word-card';
import { WordStatusBadge } from './word-status-badge';

describe('WordCard', () => {
  it('labels the article with the word and shows its details', () => {
    render(
      <WordCard
        word={makeWord({ id: '1', text: 'Haus', translation: 'дом', status: 'learning' })}
      />,
    );

    const card = screen.getByRole('article', { name: 'Haus' });
    expect(card).toHaveTextContent('de');
    expect(card).toHaveTextContent('дом');
    expect(card).toHaveTextContent('Learning');
    expect(card).toHaveTextContent('due now');
  });

  it('shows the first part of speech of the entry', () => {
    render(
      <WordCard
        word={makeWord({
          id: '1',
          entry: {
            headword: 'Haus',
            lemma: null,
            formOf: null,
            lexemes: [{ partOfSpeech: 'noun', senses: [] }],
            sourceUrl: null,
            synonyms: [],
          },
        })}
      />,
    );

    expect(screen.getByText('noun')).toBeVisible();
  });

  it('renders a custom title', () => {
    render(
      <WordCard
        word={makeWord({ id: '1' })}
        renderTitle={(word) => <a href={`/words/${word.id}`}>{word.text}</a>}
      />,
    );

    expect(screen.getByRole('link', { name: 'Haus' })).toHaveAttribute('href', '/words/1');
  });
});

describe('WordStatusBadge', () => {
  it('names the stage', () => {
    render(<WordStatusBadge status="mature" />);

    expect(screen.getByText('Mature')).toBeVisible();
  });
});

describe('ContextSentence', () => {
  it('highlights the word in the sentence', () => {
    render(<ContextSentence context="Das Haus ist alt." text="Haus" />);

    expect(screen.getByRole('blockquote')).toHaveTextContent('Das Haus ist alt.');
    expect(screen.getByRole('mark')).toHaveTextContent('Haus');
  });
});

describe('DictionaryEntryView', () => {
  it('shows senses, examples, synonyms, and the source', () => {
    render(
      <DictionaryEntryView
        entry={{
          headword: 'Haus',
          lemma: null,
          formOf: 'plural of Haus',
          lexemes: [
            {
              partOfSpeech: 'noun',
              senses: [
                { definition: 'house', examples: ['Das Haus ist groß.'] },
                { definition: 'family', examples: [] },
              ],
            },
          ],
          sourceUrl: 'https://en.wiktionary.org/wiki/Haus',
          synonyms: ['Heim'],
        }}
      />,
    );

    const entry = screen.getByRole('region', { name: 'Haus' });
    expect(entry).toHaveTextContent('plural of Haus');
    expect(
      within(entry)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['houseDas Haus ist groß.', 'Das Haus ist groß.', 'family', 'Heim']);
    expect(entry).toHaveTextContent('SynonymsHeim');
    expect(within(entry).getByRole('link', { name: 'Wiktionary' })).toHaveAttribute(
      'href',
      'https://en.wiktionary.org/wiki/Haus',
    );
  });

  it('leaves out missing parts', () => {
    render(
      <DictionaryEntryView
        entry={{
          headword: 'Haus',
          lemma: null,
          formOf: null,
          lexemes: [],
          sourceUrl: null,
          synonyms: [],
        }}
      />,
    );

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/Synonyms/)).not.toBeInTheDocument();
  });
});
