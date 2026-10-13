import { http, HttpResponse } from 'msw';

import { apiSchemas } from '@/shared/api';

import { type LexikonDb, mockUser } from './lexikon-db';

const PROBLEM = { 'Content-Type': 'application/problem+json' };
const NEXT_CURSOR = 'X-Next-Cursor';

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

/** Query parameters as an object, without empty values and with integers parsed. */
const searchParams = (request: Request): Record<string, string | number> =>
  Object.fromEntries(
    [...new URL(request.url).searchParams]
      .filter(([, value]) => value !== '')
      .map(([key, value]) => [key, INTEGER_PARAMS.has(key) ? Number(value) : value]),
  );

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

    http.get(`${api}/auth/me`, () => (signedIn() ? HttpResponse.json(mockUser) : unauthorized())),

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
      const word = db.review(params.id, body.data.grade, body.data.exercise_type);
      return word === undefined ? notFound() : HttpResponse.json(word, { status: 201 });
    }),
  ];
}
