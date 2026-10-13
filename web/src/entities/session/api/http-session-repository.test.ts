import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApiClient } from '@/shared/api';
import { createHandlers, createLexikonDb } from '@/shared/mocks';
import { server } from '@/shared/testing';

import { describeSessionRepositoryContract } from '../testing';
import { createHttpSessionRepository } from './http-session-repository';

// Same origin as the test page; happy-dom enforces CORS on mocked cross-origin responses.
const BASE_URL = '';
const db = createLexikonDb([]);

beforeEach(() => {
  db.reset({ seed: [], signedIn: false });
  server.use(...createHandlers(db, BASE_URL));
});

const createRepository = () => createHttpSessionRepository(createApiClient({ baseUrl: BASE_URL }));

describeSessionRepositoryContract('HTTP repository with mock handlers', createRepository);

describe('createHttpSessionRepository', () => {
  it('passes through errors other than 401', async () => {
    const unavailable = () =>
      HttpResponse.json({ title: 'Service Unavailable', status: 503 }, { status: 503 });
    server.use(
      http.get(`${BASE_URL}/api/v1/auth/me`, unavailable),
      http.post(`${BASE_URL}/api/v1/auth/login`, unavailable),
    );
    const repository = createRepository();

    await expect(repository.current()).rejects.toMatchObject({ name: 'ApiError', status: 503 });
    await expect(repository.logIn('a@b.c', 'secret')).rejects.toMatchObject({
      name: 'ApiError',
      status: 503,
    });
  });
});
