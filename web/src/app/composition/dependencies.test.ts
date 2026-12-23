import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { sessionKeys } from '@/entities/session';
import { DuplicateWordError, WordNotFoundError } from '@/entities/word';
import { ApiError, NetworkError } from '@/shared/api';
import { readAppConfig } from '@/shared/config';
import { createNoopLogger, type Logger } from '@/shared/lib/logger';
import { createLexikonDb, createHandlers, mockUser } from '@/shared/mocks';
import { server } from '@/shared/testing';

import { createDependencies, createQueryClient } from './dependencies';

describe('createDependencies', () => {
  it('wires the HTTP repositories to the configured API', async () => {
    server.use(...createHandlers(createLexikonDb()));

    const dependencies = createDependencies(readAppConfig({}), createNoopLogger());

    await expect(dependencies.sessionRepository.current()).resolves.toMatchObject({
      email: mockUser.email,
    });
    await expect(dependencies.wordRepository.list({})).resolves.toMatchObject({
      words: expect.arrayContaining([expect.objectContaining({ text: 'Haus' })]),
    });
  });
});

describe('createQueryClient', () => {
  it('logs failed queries and mutations', async () => {
    const logger: Logger = { ...createNoopLogger(), error: vi.fn() };
    const client = createQueryClient(logger);
    const error = new Error('boom');

    await client
      .query({ queryKey: ['x'], queryFn: () => Promise.reject(error), retry: false })
      .catch(() => undefined);
    await client
      .getMutationCache()
      .build(client, { mutationKey: ['m'], mutationFn: () => Promise.reject(error) })
      .execute(undefined)
      .catch(() => undefined);

    expect(logger.error).toHaveBeenCalledWith('Query failed', { error, queryKey: ['x'] });
    expect(logger.error).toHaveBeenCalledWith('Mutation failed', { error, mutationKey: ['m'] });
  });

  it('logs failures the UI explains at info level', async () => {
    const logger: Logger = { ...createNoopLogger(), info: vi.fn(), error: vi.fn() };
    const client = createQueryClient(logger);
    const error = new DuplicateWordError('Haus');

    await client
      .getMutationCache()
      .build(client, { mutationKey: ['m'], mutationFn: () => Promise.reject(error) })
      .execute(undefined)
      .catch(() => undefined);
    await client
      .query({
        queryKey: ['x'],
        queryFn: () => Promise.reject(new WordNotFoundError('1')),
        retry: false,
      })
      .catch(() => undefined);

    expect(logger.info).toHaveBeenCalledWith('Mutation failed', { error, mutationKey: ['m'] });
    expect(logger.info).toHaveBeenCalledWith('Query failed', expect.anything());
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('ends the session when a query or mutation gets a 401', async () => {
    const client = createQueryClient(createNoopLogger());
    const unauthorized = new ApiError(401, undefined, undefined);
    client.setQueryData(sessionKeys.current(), mockUser);

    await client
      .query({ queryKey: ['x'], queryFn: () => Promise.reject(new Error('other')), retry: false })
      .catch(() => undefined);
    expect(client.getQueryData(sessionKeys.current())).toEqual(mockUser);

    await client
      .query({ queryKey: ['y'], queryFn: () => Promise.reject(unauthorized), retry: false })
      .catch(() => undefined);
    expect(client.getQueryData(sessionKeys.current())).toBeNull();

    client.setQueryData(sessionKeys.current(), mockUser);
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(unauthorized) })
      .execute(undefined)
      .catch(() => undefined);
    expect(client.getQueryData(sessionKeys.current())).toBeNull();
  });
});

describe('createQueryClient without access', () => {
  it('reads the session again and logs the refusal as expected', async () => {
    const logger: Logger = { ...createNoopLogger(), info: vi.fn(), error: vi.fn() };
    const client = createQueryClient(logger);
    client.setQueryData(sessionKeys.current(), mockUser);
    const problem = { type: 'urn:lexikon:access-not-granted', title: 'Forbidden', status: 403 };

    await client
      .query({
        queryKey: ['x'],
        queryFn: () => Promise.reject(new ApiError(403, problem, undefined)),
        retry: false,
      })
      .catch(() => undefined);

    expect(client.getQueryData(sessionKeys.current())).toBeUndefined();
    expect(logger.info).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('createQueryClient retries', () => {
  const retry = createQueryClient(createNoopLogger()).getDefaultOptions().queries?.retry;
  const shouldRetry = (failureCount: number, error: Error): unknown =>
    typeof retry === 'function' ? retry(failureCount, error) : retry;

  it('retries a transient failure once', () => {
    const error = new NetworkError(new TypeError('Failed to fetch'));

    expect(shouldRetry(0, error)).toBe(true);
    expect(shouldRetry(1, error)).toBe(false);
  });

  it('does not retry client errors or invalid responses', () => {
    expect(shouldRetry(0, new ApiError(404, undefined, undefined))).toBe(false);
    expect(shouldRetry(0, new Error('invalid response'))).toBe(false);
  });
});

describe('createDependencies against a failing API', () => {
  it('passes server errors through', async () => {
    server.use(
      http.get('/api/v1/auth/me', () =>
        HttpResponse.json({ title: 'Service Unavailable', status: 503 }, { status: 503 }),
      ),
    );

    const dependencies = createDependencies(readAppConfig({}), createNoopLogger());

    await expect(dependencies.sessionRepository.current()).rejects.toMatchObject({ status: 503 });
  });
});
