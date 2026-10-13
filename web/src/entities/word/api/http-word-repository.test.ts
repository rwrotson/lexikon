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

    expect(word.entry).toEqual({
      headword: 'Haus',
      lemma: null,
      formOf: null,
      lexemes: [
        {
          partOfSpeech: 'noun',
          senses: [
            { definition: 'house', examples: ['Das Haus ist groß.'] },
            { definition: 'household, family', examples: [] },
          ],
        },
      ],
      sourceUrl: 'https://en.wiktionary.org/wiki/Haus',
      synonyms: ['Gebäude', 'Heim'],
    });
    expect(word.sourceApp).toBe('Safari');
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
          status: 'new',
        }),
      ),
    );

    const word = await createRepository().get(id);

    expect(word.entry).toEqual({
      headword: 'Häuser',
      lemma: null,
      formOf: null,
      lexemes: [{ partOfSpeech: 'noun', senses: [{ definition: 'plural of Haus', examples: [] }] }],
      sourceUrl: null,
      synonyms: [],
    });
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
