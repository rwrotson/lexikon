import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '@/shared/api';
import { createHandlers, createLexikonDb } from '@/shared/mocks';
import { server } from '@/shared/testing';

import { describeSessionRepositoryContract } from '../testing';
import { createHttpSessionRepository } from './http-session-repository';

// Same origin as the test page; happy-dom enforces CORS on mocked cross-origin responses.
const BASE_URL = '';
const db = createLexikonDb([]);

beforeEach(() => {
  db.reset({ seed: [] });
  server.use(...createHandlers(db, BASE_URL));
});

const createRepository = () => createHttpSessionRepository(createApiClient({ baseUrl: BASE_URL }));

describeSessionRepositoryContract('HTTP repository with mock handlers', createRepository);

describe('createHttpSessionRepository', () => {
  it('passes through errors other than 401', async () => {
    const unavailable = () =>
      HttpResponse.json({ title: 'Service Unavailable', status: 503 }, { status: 503 });
    server.use(http.get(`${BASE_URL}/api/v1/auth/me`, unavailable));
    const repository = createRepository();

    await expect(repository.current()).rejects.toMatchObject({ name: 'ApiError', status: 503 });
  });

  it('has no user when signed out', async () => {
    db.reset({ seed: [], signedIn: false });

    await expect(createRepository().current()).resolves.toBeNull();
  });

  it.each(['access-not-granted', 'email-not-verified', 'email-taken'])(
    'reports an account without access: %s',
    async (reason) => {
      server.use(
        http.get('/api/v1/auth/me', () =>
          HttpResponse.json(
            { type: `urn:lexikon:${reason}`, title: 'Forbidden', status: 403 },
            { status: 403 },
          ),
        ),
      );

      await expect(createRepository().current()).rejects.toMatchObject({
        name: 'AccessDeniedError',
        reason,
      });
    },
  );

  it('passes through a 403 with another cause', async () => {
    server.use(
      http.get('/api/v1/auth/me', () =>
        HttpResponse.json(
          { type: 'urn:uye-gate:cross-origin', title: 'Forbidden', status: 403 },
          { status: 403 },
        ),
      ),
    );

    await expect(createRepository().current()).rejects.toMatchObject({ name: 'ApiError' });
  });

  it('leaves for the log-in page with the path to return to', () => {
    const navigate = vi.fn();

    createHttpSessionRepository(createApiClient({ baseUrl: BASE_URL }), navigate).startLogIn(
      '/words?q=a&sort=text',
    );

    expect(navigate).toHaveBeenCalledWith('/auth/login?next=%2Fwords%3Fq%3Da%26sort%3Dtext');
  });

  it('logs out of the gateway even when the backend is down', async () => {
    const loggedOut = vi.fn();
    server.use(
      http.post('/auth/logout', () => {
        loggedOut();
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('/api/v1/auth/logout', () => new HttpResponse(null, { status: 502 })),
    );

    await expect(createRepository().logOut()).rejects.toMatchObject({ status: 502 });
    expect(loggedOut).toHaveBeenCalledOnce();
  });
});
