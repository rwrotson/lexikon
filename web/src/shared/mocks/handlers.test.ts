import { beforeEach, describe, expect, it } from 'vitest';

import { server } from '@/shared/testing';

import { MOCK_CREDENTIALS } from './credentials';
import { createHandlers } from './handlers';
import { createLexikonDb, seedWords } from './lexikon-db';

const db = createLexikonDb();

beforeEach(() => {
  db.reset();
  server.use(...createHandlers(db));
});

const post = (path: string, body: unknown) =>
  fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('mock Lexikon handlers', () => {
  it('serves the seed words, newest first', async () => {
    const response = await fetch('/api/v1/words');

    const words = (await response.json()) as { id: string }[];
    expect(words.map((word) => word.id)).toEqual(seedWords.map(({ word }) => word.id));
  });

  it('pages with the X-Next-Cursor header', async () => {
    const first = await fetch('/api/v1/words?limit=2');
    const cursor = first.headers.get('X-Next-Cursor');

    expect(cursor).toBe(seedWords[1]?.word.id);
    const second = (await (
      await fetch(`/api/v1/words?limit=2&cursor=${String(cursor)}`)
    ).json()) as {
      id: string;
    }[];
    expect(second.map((word) => word.id)).toEqual(seedWords.slice(2, 4).map(({ word }) => word.id));
  });

  it('rejects an invalid body or query with problem details', async () => {
    const body = await fetch('/api/v1/words', { method: 'POST', body: 'not json' });
    const query = await fetch('/api/v1/words?limit=0');

    expect(body.status).toBe(422);
    expect(body.headers.get('Content-Type')).toBe('application/problem+json');
    await expect(body.json()).resolves.toMatchObject({
      status: 422,
      title: 'Unprocessable Content',
    });
    expect(query.status).toBe(422);
    expect((await post('/api/v1/auth/login', {})).status).toBe(422);
    expect((await fetch('/api/v1/reviews/queue?limit=500')).status).toBe(422);
    expect((await fetch('/api/v1/words/x', { method: 'PATCH', body: '[' })).status).toBe(422);
    expect((await post('/api/v1/words/x/reviews', { grade: 9 })).status).toBe(422);
    expect((await post('/api/v1/words/bulk/tags', { ids: [] })).status).toBe(422);
    expect((await post('/api/v1/words/bulk/delete', { ids: [] })).status).toBe(422);
    expect((await post('/api/v1/words/match', { language: 'German' })).status).toBe(422);
  });

  it('returns 404 problem details for a missing word', async () => {
    expect((await fetch('/api/v1/words/missing')).status).toBe(404);
    expect((await fetch('/api/v1/words/missing/reviews')).status).toBe(404);
    expect((await post('/api/v1/words/missing/dictionary/refresh', {})).status).toBe(404);
  });

  it('requires a session for every data route', async () => {
    db.reset({ signedIn: false });

    const responses = await Promise.all([
      fetch('/api/v1/auth/me'),
      fetch('/api/v1/words'),
      post('/api/v1/words', {}),
      fetch('/api/v1/words/x'),
      fetch('/api/v1/words/x', { method: 'PATCH', body: '{}' }),
      fetch('/api/v1/words/x', { method: 'DELETE' }),
      fetch('/api/v1/words/x/reviews'),
      post('/api/v1/words/x/reviews', {}),
      post('/api/v1/words/x/dictionary/refresh', {}),
      fetch('/api/v1/reviews/queue'),
      fetch('/api/v1/words/x/reviews/y', { method: 'DELETE' }),
      post('/api/v1/words/bulk/tags', {}),
      post('/api/v1/words/bulk/delete', {}),
      post('/api/v1/words/match', {}),
      fetch('/api/v1/overview'),
    ]);

    expect(responses.map((response) => response.status)).toEqual(Array(15).fill(401));
  });

  it('rejects a dictionary refresh when the entry was edited by hand', async () => {
    const id = String(seedWords[0]?.word.id);
    db.update(id, { entry_edited: true });

    const response = await post(`/api/v1/words/${id}/dictionary/refresh`, {});
    expect(response.status).toBe(409);
    expect(db.find(id)?.entry?.related).toEqual([]);
  });

  it('logs in with the demo credentials and reports wrong ones', async () => {
    db.reset({ signedIn: false });

    expect((await post('/api/v1/auth/login', { email: 'x@y.z', password: 'no' })).status).toBe(401);
    const response = await post('/api/v1/auth/login', MOCK_CREDENTIALS);

    expect(response.status).toBe(200);
    expect(db.signedIn).toBe(true);
  });

  it('notifies about session changes', () => {
    const changes: boolean[] = [];
    const tracked = createLexikonDb([], (signedIn) => changes.push(signedIn));

    tracked.logIn(MOCK_CREDENTIALS.email, MOCK_CREDENTIALS.password);
    tracked.logOut();

    expect(changes).toEqual([true, false]);
  });
});
