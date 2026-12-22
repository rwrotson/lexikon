import { http, HttpResponse } from 'msw';

import { apiSchemas, type DictionaryEntry } from '@/shared/api';

import { hausEntry, maisonEntry } from './dictionary';
import type { LexikonDb } from './lexikon-db';
import { createRecording } from './recording';

const PROBLEM = { 'Content-Type': 'application/problem+json' };
const NEXT_CURSOR = 'X-Next-Cursor';
const REVIEW_ID = 'X-Review-Id';

function problem(status: number, title: string, detail?: unknown): Response {
  return HttpResponse.json(
    { type: 'about:blank', title, status, detail },
    { status, headers: PROBLEM },
  );
}

const unauthorized = () => problem(401, 'Unauthorized', 'Session expired');
const invalid = () => problem(422, 'Unprocessable Content', 'Request validation failed');
const notFound = () => problem(404, 'Not Found', 'Word not found');
const duplicate = () =>
  problem(409, 'Conflict', 'This word is already in your dictionary for that language');

const readJson = (request: Request): Promise<unknown> => request.json().catch(() => null);

/** Drops `null` and `undefined` values, which the API treats as absent. */
const present = <T extends object>(values: T): { [K in keyof T]?: NonNullable<T[K]> } =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== null && value !== undefined),
  ) as {
    [K in keyof T]?: NonNullable<T[K]>;
  };

const INTEGER_PARAMS = new Set(['limit', 'new_limit']);

/** Query parameters as an object, without empty values; `id` repeats, the rest are scalars. */
const searchParams = (request: Request): Record<string, unknown> => {
  const params = new URL(request.url).searchParams;
  const values = Object.fromEntries(
    [...params]
      .filter(([, value]) => value !== '')
      .map(([key, value]) => [key, INTEGER_PARAMS.has(key) ? Number(value) : value]),
  );
  return {
    ...values,
    ...(params.has('id') ? { id: params.getAll('id') } : {}),
    ...(params.has('difficult') ? { difficult: params.get('difficult') === 'true' } : {}),
  };
};

const germanTranslations = new Map([
  ['Baum', 'дерево'],
  ['Haus', 'дом'],
]);
const germanLemmas = new Map([
  ['Bäume', 'Baum'],
  ['Häuser', 'Haus'],
]);
const germanDefinitions = new Map([
  ['Baum', 'a tree'],
  ['Haus', 'a building'],
]);

function richEntry(headword: string, text: string, language: string): DictionaryEntry | undefined {
  const formOf = headword === text ? null : `plural of ${headword}`;
  if (language === 'de' && headword === 'Haus') {
    return { ...hausEntry, lemma: headword, form_of: formOf };
  }
  return language === 'fr' && headword.toLowerCase() === 'maison' ? maisonEntry : undefined;
}

function dictionaryEntry(text: string, language: string): DictionaryEntry {
  const headword = language === 'de' ? (germanLemmas.get(text) ?? text) : text;
  const rich = richEntry(headword, text, language);
  if (rich !== undefined) {
    return rich;
  }
  const definition = language === 'de' ? germanDefinitions.get(headword) : undefined;
  return {
    headword,
    lemma: headword,
    form_of: headword === text ? null : `plural of ${headword}`,
    lexemes: [
      {
        part_of_speech: 'noun',
        senses: [{ definition: definition ?? `«${text}» [${language}]`, examples: [] }],
      },
    ],
    source_url: `https://en.wiktionary.org/wiki/${encodeURIComponent(headword)}`,
    synonyms: [],
  };
}

/** Handlers implementing the Lexikon contract from `openapi/openapi.json` on top of `db`. */
export function createHandlers(db: LexikonDb, baseUrl = '') {
  const api = `${baseUrl}/api/v1`;
  const words = `${api}/words`;
  const signedIn = () => db.signedIn;

  return [
    http.post(`${api}/auth/login`, async ({ request }) => {
      const body = apiSchemas.zCredentials.safeParse(await readJson(request));
      if (!body.success) {
        return invalid();
      }
      const user = db.logIn(body.data.email, body.data.password);
      return user === undefined
        ? problem(401, 'Unauthorized', 'Wrong email or password')
        : HttpResponse.json(user);
    }),

    http.post(`${api}/auth/logout`, () => {
      db.logOut();
      return new HttpResponse(null, { status: 204 });
    }),

    http.get(`${api}/auth/me`, () => {
      const user = db.currentUser();
      return user === undefined ? unauthorized() : HttpResponse.json(user);
    }),

    http.patch(`${api}/auth/me/preferences`, async ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zUpdatePreferences.safeParse(await readJson(request));
      return body.success ? HttpResponse.json(db.updatePreferences(body.data)) : invalid();
    }),

    http.post(`${api}/translations/suggest`, async ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zSuggestTranslation.safeParse(await readJson(request));
      if (!body.success || body.data.text.trim() === '') {
        return invalid();
      }
      const { text, source_language: from, target_language: to } = body.data;
      const translation = from === 'de' && to === 'ru' ? germanTranslations.get(text) : undefined;
      return HttpResponse.json({ translation: translation ?? `«${text}» [${from}→${to}]` });
    }),

    http.post(`${api}/dictionary/lookup`, async ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zLookUpWord.safeParse(await readJson(request));
      if (!body.success || body.data.text.trim() === '') {
        return invalid();
      }
      const { text, language } = body.data;
      return HttpResponse.json(dictionaryEntry(text, language));
    }),

    http.get(words, ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const query = apiSchemas.zWordsListWordsQuery.safeParse(searchParams(request));
      if (!query.success) {
        return invalid();
      }
      const { limit, cursor, ...filter } = query.data;
      const page = db.list(present(filter), limit, cursor ?? undefined);
      if (page === 'wrong-cursor') {
        return problem(422, 'Unprocessable Content', 'The cursor belongs to another sort order');
      }
      return HttpResponse.json(page.words, {
        headers: page.nextCursor === undefined ? {} : { [NEXT_CURSOR]: page.nextCursor },
      });
    }),

    http.post(words, async ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zCreateWord.safeParse(await readJson(request));
      if (!body.success) {
        return invalid();
      }
      const word = db.insert(body.data);
      return word === 'duplicate' ? duplicate() : HttpResponse.json(word, { status: 201 });
    }),

    http.post(`${words}/bulk/tags`, async ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zBulkTags.safeParse(await readJson(request));
      if (!body.success) {
        return invalid();
      }
      const result = db.addTags(body.data.ids, body.data.tags);
      if (result === 'too-many-tags') {
        return problem(422, 'Unprocessable Content', 'A word would have more than 20 tags');
      }
      return result === 'ok' ? new HttpResponse(null, { status: 204 }) : notFound();
    }),

    http.post(`${words}/bulk/delete`, async ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zBulkDelete.safeParse(await readJson(request));
      if (!body.success) {
        return invalid();
      }
      return db.removeMany(body.data.ids) ? new HttpResponse(null, { status: 204 }) : notFound();
    }),

    http.post(`${words}/match`, async ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zMatchWords.safeParse(await readJson(request));
      return body.success
        ? HttpResponse.json(db.match(body.data.language, body.data.texts))
        : invalid();
    }),

    http.get(`${api}/overview`, () =>
      signedIn() ? HttpResponse.json(db.overview()) : unauthorized(),
    ),

    http.get(`${api}/reviews/queue`, ({ request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const query = apiSchemas.zReviewsQueueQuery.safeParse(searchParams(request));
      if (!query.success) {
        return invalid();
      }
      const { language, limit, new_limit: newLimit } = query.data;
      return HttpResponse.json(db.queue(language ?? undefined, limit, newLimit));
    }),

    http.get<{ id: string }>(`${words}/:id`, ({ params }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const word = db.find(params.id);
      return word === undefined ? notFound() : HttpResponse.json(word);
    }),

    http.post<{ id: string }>(`${words}/:id/dictionary/refresh`, ({ params }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const word = db.find(params.id);
      if (word === undefined) {
        return notFound();
      }
      if (word.entry_edited) {
        return problem(409, 'Conflict', 'This dictionary entry was edited by hand.');
      }
      const text = word.entry?.lemma === word.text ? word.entry.headword : word.text;
      return HttpResponse.json(
        db.update(params.id, {
          entry: { ...dictionaryEntry(text, word.language), headword: text },
          entry_edited: false,
        }),
      );
    }),

    http.patch<{ id: string }>(`${words}/:id`, async ({ params, request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zUpdateWord.safeParse(await readJson(request));
      if (!body.success) {
        return invalid();
      }
      const result = db.update(params.id, body.data);
      if (result === 'not-found') {
        return notFound();
      }
      return result === 'duplicate' ? duplicate() : HttpResponse.json(result);
    }),

    http.delete<{ id: string }>(`${words}/:id`, ({ params }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      return db.remove(params.id) ? new HttpResponse(null, { status: 204 }) : notFound();
    }),

    http.get<{ id: string }>(`${words}/:id/reviews`, ({ params }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const history = db.history(params.id);
      return history === undefined ? notFound() : HttpResponse.json(history);
    }),

    http.post<{ id: string }>(`${words}/:id/reviews`, async ({ params, request }) => {
      if (!signedIn()) {
        return unauthorized();
      }
      const body = apiSchemas.zCreateReview.safeParse(await readJson(request));
      if (!body.success) {
        return invalid();
      }
      const recorded = db.review(params.id, body.data.grade, body.data.exercise_type);
      return recorded === undefined
        ? notFound()
        : HttpResponse.json(recorded.word, {
            status: 201,
            headers: { [REVIEW_ID]: recorded.reviewId },
          });
    }),

    http.delete<{ id: string; reviewId: string }>(
      `${words}/:id/reviews/:reviewId`,
      ({ params }) => {
        if (!signedIn()) {
          return unauthorized();
        }
        const word = db.undoReview(params.id, params.reviewId);
        if (word === 'conflict') {
          return problem(409, 'Conflict', 'Only the latest review of a word can be undone');
        }
        return word === 'not-found' ? notFound() : HttpResponse.json(word);
      },
    ),

    // Wiktionary recordings; a real request would depend on the network.
    http.get(
      'https://upload.wikimedia.org/*',
      () => new HttpResponse(createRecording(), { headers: { 'Content-Type': 'audio/wav' } }),
    ),
  ];
}
