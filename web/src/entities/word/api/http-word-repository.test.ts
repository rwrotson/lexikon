import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApiClient } from '@/shared/api';
import { createHandlers, createLexikonDb, seedWords } from '@/shared/mocks';
import { server } from '@/shared/testing';

import { describeWordRepositoryContract } from '../testing';
import { createHttpWordRepository } from './http-word-repository';

// Same origin as the test page; happy-dom enforces CORS on mocked cross-origin responses.
const BASE_URL = '';
const db = createLexikonDb([]);

beforeEach(() => {
  db.reset({ seed: [] });
  server.use(...createHandlers(db, BASE_URL));
});

const createRepository = () => createHttpWordRepository(createApiClient({ baseUrl: BASE_URL }));

describeWordRepositoryContract('HTTP repository with mock handlers', createRepository);

describe('createHttpWordRepository', () => {
  it('maps the dictionary entry to domain fields', async () => {
    db.reset({ seed: seedWords });
    const [haus] = seedWords;

    const word = await createRepository().get(String(haus?.word.id));

    expect(word.entry).toMatchObject({
      headword: 'Haus',
      formOf: null,
      sourceUrl: 'https://en.wiktionary.org/wiki/Haus',
      synonyms: ['Gebäude', 'Heim'],
      antonyms: ['Ruine'],
      etymology: expect.stringContaining('Proto-Germanic'),
      grammar: {
        gender: 'neuter',
        forms: expect.arrayContaining([{ form: 'das Haus', tags: ['nominative', 'singular'] }]),
      },
      frequency: { source: 'wordfreq', band: 'very_common', zipf: 5.6 },
      pronunciations: [
        {
          ipa: '/haʊ̯s/',
          region: 'Germany',
          audioUrl: 'https://upload.wikimedia.org/wikipedia/commons/7/7e/De-Haus.ogg',
        },
        { ipa: '/hɔʊ̯s/', region: 'Austria', audioUrl: null },
      ],
      sources: expect.arrayContaining([
        { name: 'Tatoeba', url: 'https://tatoeba.org', license: 'CC BY 2.0 FR' },
      ]),
      monolingualLexemes: [],
    });
    expect(word.entry?.lexemes[0]?.senses[0]).toMatchObject({
      labels: [],
      synonyms: ['Gebäude', 'Wohnhaus'],
      translatedExamples: [{ text: expect.stringContaining('Haus'), source: 'Tatoeba' }],
    });
    expect(word).toMatchObject({ entryEdited: false, notes: null, tags: [], ownExamples: [] });
    expect(word.sourceApp).toBe('Safari');
  });

  it('refreshes and persists dictionary relations for an inflected word', async () => {
    const word = db.insert({
      text: 'Haus',
      language: 'de',
      translation: 'дом',
      entry: { headword: 'Häuser', lemma: 'Haus', lexemes: [] },
    });
    if (word === 'duplicate') {
      throw new Error('Expected an empty dictionary');
    }
    const repository = createRepository();

    const refreshed = await repository.refreshDictionary(word.id);

    expect(refreshed.entry).toMatchObject({
      headword: 'Häuser',
      formOf: 'plural of Haus',
      related: ['hausen'],
    });
    await expect(repository.get(word.id)).resolves.toEqual(refreshed);
  });

  it('fills optional entry fields the API leaves out', async () => {
    const id = '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0099';
    server.use(
      http.get(`${BASE_URL}/api/v1/words/:id`, () =>
        HttpResponse.json({
          id,
          text: 'Häuser',
          language: 'de',
          translation: 'дома',
          context: null,
          source_app: null,
          source_url: null,
          entry: {
            headword: 'Häuser',
            lexemes: [{ part_of_speech: 'noun', senses: [{ definition: 'plural of Haus' }] }],
          },
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          due_at: '2026-01-01T00:00:00Z',
          entry_edited: false,
          notes: null,
          tags: [],
          own_examples: [],
          status: 'new',
          interval_days: 0,
          next_intervals: { again: 1, hard: 1, good: 1, easy: 3 },
        }),
      ),
    );

    const word = await createRepository().get(id);

    expect(word.entry).toEqual({
      headword: 'Häuser',
      lemma: null,
      formOf: null,
      lexemes: [
        {
          partOfSpeech: 'noun',
          senses: [
            {
              definition: 'plural of Haus',
              examples: [],
              labels: [],
              synonyms: [],
              antonyms: [],
              translatedExamples: [],
            },
          ],
        },
      ],
      monolingualLexemes: [],
      sourceUrl: null,
      synonyms: [],
      antonyms: [],
      derived: [],
      related: [],
      collocations: [],
      pronunciations: [],
      etymology: null,
      grammar: null,
      examples: [],
      frequency: null,
      sources: [],
    });
  });

  it('saves notes, tags, and own examples and sends the native language to the lookup', async () => {
    const repository = createRepository();
    const word = await repository.create({
      text: 'Haus',
      language: 'de',
      translation: 'дом',
      context: null,
      sourceUrl: null,
    });

    const updated = await repository.update(word.id, {
      notes: 'Mnemonic',
      tags: ['home'],
      ownExamples: ['Wir bleiben zu Hause.'],
    });

    expect(updated).toMatchObject({
      notes: 'Mnemonic',
      tags: ['home'],
      ownExamples: ['Wir bleiben zu Hause.'],
    });
    const entry = await repository.lookupEntry('maison', 'fr', undefined, 'ru');
    expect(entry?.grammar?.gender).toBe('feminine');
    await expect(repository.lookupEntry('Haus', 'de')).resolves.toMatchObject({ headword: 'Haus' });
  });

  it('requires the review id header', async () => {
    db.reset({ seed: seedWords });
    const [haus] = seedWords;
    server.use(
      http.post(`${BASE_URL}/api/v1/words/:id/reviews`, () =>
        HttpResponse.json(db.find(String(haus?.word.id)), { status: 201 }),
      ),
    );

    await expect(
      createRepository().review(String(haus?.word.id), 'good', 'listening'),
    ).rejects.toThrow('X-Review-Id');
  });

  it('passes through errors other than 404 and 409', async () => {
    server.use(
      http.get(`${BASE_URL}/api/v1/words/:id`, () =>
        HttpResponse.json(
          { title: 'Service Unavailable', status: 503, detail: 'Database is unavailable' },
          { status: 503 },
        ),
      ),
    );

    await expect(
      createRepository().get('00000000-0000-4000-8000-000000000001'),
    ).rejects.toMatchObject({ name: 'ApiError', status: 503 });
  });
});
