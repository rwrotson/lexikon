import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { makeEntry, makeWord } from '../testing';
import { ContextSentence } from './context-sentence';
import { DictionaryEntryView } from './dictionary-entry-view';
import { EntryPronunciation } from './entry-pronunciation';
import { WordCard } from './word-card';
import { WordStatusBadge } from './word-status-badge';

const sense = (definition: string) => ({
  definition,
  examples: [],
  labels: [],
  synonyms: [],
  antonyms: [],
  translatedExamples: [],
});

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
          entry: makeEntry({
            headword: 'Haus',
            lexemes: [{ partOfSpeech: 'noun', senses: [] }],
          }),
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
        entry={makeEntry({
          headword: 'Haus',
          formOf: 'plural of Haus',
          lexemes: [
            {
              partOfSpeech: 'noun',
              senses: [{ ...sense('house'), examples: ['Das Haus ist groß.'] }, sense('family')],
            },
          ],
          sourceUrl: 'https://en.wiktionary.org/wiki/Haus',
          synonyms: ['Heim'],
        })}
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
    render(<DictionaryEntryView entry={makeEntry({ headword: 'Haus' })} />);

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/Synonyms/)).not.toBeInTheDocument();
  });
});

describe('rich DictionaryEntryView', () => {
  const rich = makeEntry({
    headword: 'Haus',
    lexemes: [
      {
        partOfSpeech: 'noun',
        senses: [
          { ...sense('house'), labels: ['colloquial'], synonyms: ['Heim'], antonyms: ['Ruine'] },
          {
            ...sense('home'),
            translatedExamples: [{ text: 'Zu Hause.', translation: 'Дома.', source: 'Tatoeba' }],
          },
        ],
      },
    ],
    antonyms: ['Ruine'],
    derived: ['Hausaufgabe'],
    collocations: ['zu Hause sein'],
    etymology: 'From Old High German hūs.',
    examples: [{ text: 'Ich gehe nach Hause.', translation: null, source: null }],
    sources: [
      { name: 'Wiktionary', url: 'https://en.wiktionary.org/wiki/Haus', license: 'CC BY-SA 4.0' },
      { name: 'wordfreq', url: null, license: null },
    ],
  });

  it('shows labels, translated examples, relations, etymology, and licensed sources', () => {
    render(<DictionaryEntryView entry={rich} />);

    const entry = screen.getByRole('region', { name: 'Haus' });
    expect(within(entry).getByText('colloquial')).toBeVisible();
    expect(entry).toHaveTextContent('Zu Hause.Дома. · Tatoeba');
    expect(entry).toHaveTextContent('Ich gehe nach Hause.');
    expect(entry).toHaveTextContent('Antonyms: Ruine');
    expect(entry).toHaveTextContent('Derived & compoundsHausaufgabe');
    expect(entry).toHaveTextContent('Collocationszu Hause sein');
    expect(entry).toHaveTextContent('From Old High German hūs.');
    expect(within(entry).getByRole('link', { name: 'Wiktionary' })).toHaveAttribute(
      'href',
      'https://en.wiktionary.org/wiki/Haus',
    );
    expect(within(entry).getByRole('list', { name: 'Sources' })).toHaveTextContent(
      'Wiktionary (CC BY-SA 4.0)wordfreq',
    );
  });

  it('switches meanings only when the entry has some in the word’s language', async () => {
    const { rerender } = render(<DictionaryEntryView entry={rich} />);
    expect(screen.queryByRole('group', { name: 'Meanings language' })).not.toBeInTheDocument();

    rerender(
      <DictionaryEntryView
        entry={{
          ...rich,
          monolingualLexemes: [
            { partOfSpeech: 'Substantiv', senses: [sense('Gebäude zum Wohnen')] },
          ],
        }}
      />,
    );

    expect(screen.getByText('Gebäude zum Wohnen')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'In English' }));
    expect(screen.queryByText('Gebäude zum Wohnen')).not.toBeInTheDocument();
    expect(screen.getByText('home')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'In the word’s language' }));
    expect(screen.getByText('Gebäude zum Wohnen')).toBeVisible();
  });

  it('moves credits into a collapsed block and updates them when meanings switch', async () => {
    render(
      <DictionaryEntryView
        entry={{
          ...rich,
          sourceUrl: 'https://en.wiktionary.org/wiki/Haus',
          examples: [
            { text: 'Ich gehe nach Hause.', translation: null, source: 'Tatoeba, auxitt' },
          ],
          monolingualLexemes: [{ partOfSpeech: 'noun', senses: [sense('Gebäude zum Wohnen')] }],
        }}
        showSources={false}
      />,
    );

    expect(screen.getAllByRole('link', { name: 'Wiktionary' })[0]).toBeVisible();
    expect(screen.getByText('Tatoeba, auxitt', { exact: false })).not.toBeVisible();
    expect(screen.getByRole('list', { name: 'Sources' })).not.toBeVisible();

    await userEvent.click(screen.getByText('Sources', { selector: 'summary' }));
    expect(screen.getByRole('list', { name: 'Sources' })).toHaveTextContent(
      'Wiktionary (CC BY-SA 4.0)wordfreq',
    );
    const credits = screen.getByRole('list', { name: 'Example credits' });
    expect(credits).toHaveTextContent('Ich gehe nach Hause. · Tatoeba, auxitt');
    expect(credits).not.toHaveTextContent('Zu Hause.');

    await userEvent.click(screen.getByRole('button', { name: 'In English' }));
    expect(credits).toHaveTextContent('Zu Hause. · Tatoeba');
    expect(screen.getByText('Дома.')).toBeVisible();
    expect(screen.getAllByText('Tatoeba', { exact: false })).toHaveLength(2);
  });

  it('only adds a compact block when there are credits to show', () => {
    const entry = makeEntry({ headword: 'Haus' });
    const { rerender } = render(<DictionaryEntryView entry={entry} showSources={false} />);
    expect(screen.queryByText('Sources', { selector: 'summary' })).not.toBeInTheDocument();

    const attributed = {
      ...entry,
      examples: [{ text: 'Zu Hause.', translation: null, source: 'Tatoeba, auxitt' }],
    };
    rerender(<DictionaryEntryView entry={attributed} showSources={false} />);
    expect(screen.getByText('Sources', { selector: 'summary' })).toBeVisible();
    rerender(<DictionaryEntryView entry={attributed} />);
    expect(screen.getByText('Tatoeba, auxitt')).toBeVisible();
  });
});

describe('EntryPronunciation', () => {
  it('shows IPA and plays a recording until it is left', async () => {
    const play = vi.fn(() => Promise.resolve());
    const pause = vi.fn();
    const Audio = vi.fn(function Audio(this: { play: typeof play; pause: typeof pause }) {
      this.play = play;
      this.pause = pause;
    });
    vi.stubGlobal('Audio', Audio);
    const { unmount } = render(
      <EntryPronunciation
        lang="de"
        entry={makeEntry({
          headword: 'Haus',
          pronunciations: [
            { ipa: '/haʊ̯s/', region: 'Germany', audioUrl: 'https://example.com/haus.ogg' },
            { ipa: '/hɔʊ̯s/', region: null, audioUrl: null },
            { ipa: null, region: null, audioUrl: null },
          ],
        })}
      />,
    );

    expect(screen.getByText('/haʊ̯s/')).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Play pronunciation (Germany)' }));
    expect(Audio).toHaveBeenCalledWith('https://example.com/haus.ogg');
    expect(play).toHaveBeenCalledOnce();
    expect(pause).not.toHaveBeenCalled();
    unmount();
    expect(pause).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('renders nothing without pronunciations', () => {
    const { container } = render(
      <EntryPronunciation entry={makeEntry({ headword: 'Haus' })} lang="de" />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
