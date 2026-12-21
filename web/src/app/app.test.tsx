import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { createFakeSessionRepository, DEMO_CREDENTIALS } from '@/entities/session/testing';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { ApiError } from '@/shared/api';
import { APP_NAME } from '@/shared/config';
import { createNoopLogger, type Logger } from '@/shared/lib/logger';
import { createTestQueryClient } from '@/shared/testing';

import { App } from './app';
import { type AppDependencies, createQueryClient } from './composition/dependencies';

const haus = makeWord({ id: '1', text: 'Haus', translation: 'дом' });

function renderApp(path: string, overrides: Partial<AppDependencies> = {}) {
  const dependencies: AppDependencies = {
    buildInfo: { version: '2026.12.1', gitSha: '0123456789abcdef' },
    logger: createNoopLogger(),
    queryClient: createTestQueryClient(),
    sessionRepository: createFakeSessionRepository(),
    wordRepository: createFakeWordRepository([haus]),
    ...overrides,
  };
  const history = createMemoryHistory({ initialEntries: [path] });
  render(<App dependencies={dependencies} history={history} />);
  return { dependencies, history };
}

describe('App', () => {
  it('shows the version and the short commit in the footer', async () => {
    renderApp('/');

    expect(await screen.findByRole('contentinfo')).toHaveTextContent('2026.12.1 · 0123456');
  });

  it('renders the home page with the review summary and navigates to the review', async () => {
    renderApp('/');

    expect(await screen.findByRole('heading', { level: 1, name: APP_NAME })).toBeVisible();
    expect(document.title).toBe(APP_NAME);
    expect(await screen.findByText(/1 new word to learn/)).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: 'Start review' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
    expect(await screen.findByRole('article', { name: 'Flashcard' })).toHaveTextContent('Haus');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Review' })).toHaveAttribute(
      'data-status',
      'active',
    );
    await waitFor(() => {
      expect(document.title).toBe(`Review · ${APP_NAME}`);
    });
  });

  it('sends a signed-out user to log in and back to the requested page', async () => {
    const { history } = renderApp('/words?status=new', {
      sessionRepository: createFakeSessionRepository({ signedIn: false }),
    });

    expect(await screen.findByRole('form', { name: 'Log in' })).toBeVisible();
    expect(history.location.search).toContain('redirect=');
    await userEvent.type(screen.getByRole('textbox', { name: 'Email' }), DEMO_CREDENTIALS.email);
    await userEvent.type(screen.getByLabelText('Password'), DEMO_CREDENTIALS.password);
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Words' })).toBeVisible();
    expect(history.location.pathname).toBe('/words');
    expect(screen.getByRole('button', { name: 'New', pressed: true })).toBeVisible();
    expect(screen.getByText(DEMO_CREDENTIALS.email)).toBeVisible();
  });

  it('leaves the log-in page for a signed-in user', async () => {
    const { history } = renderApp('/login?redirect=%2Fwords');

    expect(await screen.findByRole('heading', { level: 1, name: 'Words' })).toBeVisible();
    expect(history.location.pathname).toBe('/words');
  });

  it('ignores redirects to other sites', async () => {
    const { history } = renderApp('/login?redirect=%2F%2Fevil.example');

    expect(await screen.findByRole('heading', { level: 1, name: APP_NAME })).toBeVisible();
    expect(history.location.pathname).toBe('/');
  });

  it('logs out', async () => {
    renderApp('/');

    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));

    expect(await screen.findByRole('form', { name: 'Log in' })).toBeVisible();
  });

  it('returns to log-in when the session expires', async () => {
    const wordRepository = createFakeWordRepository([haus]);
    vi.spyOn(wordRepository, 'list').mockRejectedValue(new ApiError(401, undefined, undefined));
    renderApp('/words', {
      wordRepository,
      queryClient: createQueryClient(createNoopLogger()),
    });

    expect(await screen.findByRole('form', { name: 'Log in' })).toBeVisible();
  });

  it('searches words, opens one, and deletes it', async () => {
    const { history } = renderApp('/words');

    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search' }), 'дом');
    await waitFor(() => {
      expect(history.location.search).toContain('q=');
    });
    await userEvent.click(await screen.findByRole('link', { name: 'Haus' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Delete word' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/No words match these filters|No words yet/)).toBeVisible();
    expect(history.location.pathname).toBe('/words');
  });

  it('adds a word', async () => {
    const { dependencies } = renderApp('/words/new');

    await userEvent.type(await screen.findByRole('textbox', { name: 'Word' }), 'Baum');
    await userEvent.type(screen.getByRole('textbox', { name: 'Language' }), 'de');
    await userEvent.type(screen.getByRole('textbox', { name: 'Translation' }), 'дерево');
    const addWord = screen.getByRole('button', { name: 'Add word' });
    await waitFor(() => expect(addWord).toBeEnabled());
    await userEvent.click(addWord);

    expect(await screen.findByText('Saved “Baum”.')).toBeVisible();
    await expect(dependencies.wordRepository.list({ q: 'Baum' })).resolves.toMatchObject({
      words: [{ text: 'Baum' }],
    });
  });

  it('saves changed settings and clears the fixed language independently', async () => {
    const repository = createFakeSessionRepository();
    const update = vi.spyOn(repository, 'updatePreferences');
    renderApp('/settings', { sessionRepository: repository });
    const form = within(await screen.findByRole('form', { name: 'Interface settings' }));
    const language = form.getByRole('textbox', { name: 'Default word language' });
    const save = form.getByRole('button', { name: 'Save settings' });

    expect(save).toBeDisabled();
    await userEvent.type(language, 'invalid');
    await userEvent.click(save);
    expect(await form.findByText('Use a language code such as de, fr, or pt-BR')).toBeVisible();
    expect(update).not.toHaveBeenCalled();

    await userEvent.clear(language);
    await userEvent.type(language, 'pt-BR');
    await userEvent.click(form.getByRole('checkbox', { name: 'Show dictionary sources' }));
    await userEvent.click(form.getByRole('checkbox', { name: 'Show context before the answer' }));
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Theme' }), 'dark');
    await userEvent.click(save);

    await waitFor(() => expect(form.getByRole('status')).toHaveTextContent('Settings saved.'));
    expect(update).toHaveBeenLastCalledWith({
      defaultWordLanguage: 'pt-BR',
      showDictionarySources: false,
      showReviewContextBeforeAnswer: false,
      theme: 'dark',
    });
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');

    await userEvent.clear(language);
    await userEvent.click(save);
    await waitFor(() => expect(form.getByRole('status')).toHaveTextContent('Settings saved.'));
    expect(update).toHaveBeenLastCalledWith({ defaultWordLanguage: null });
    await expect(repository.current()).resolves.toMatchObject({
      preferences: { theme: 'dark', defaultWordLanguage: null },
    });
  });

  it('keeps unsaved settings after an error and applies them only after a retry', async () => {
    const repository = createFakeSessionRepository();
    const update = vi.spyOn(repository, 'updatePreferences');
    update.mockRejectedValueOnce(new Error('Could not save settings'));
    renderApp('/settings', { sessionRepository: repository });
    const form = within(await screen.findByRole('form', { name: 'Interface settings' }));
    const theme = form.getByRole('combobox', { name: 'Theme' });
    const save = form.getByRole('button', { name: 'Save settings' });

    await userEvent.selectOptions(theme, 'light');
    await userEvent.click(save);
    expect(await form.findByRole('alert')).toHaveTextContent(
      'Something unexpected happened. Try again later.',
    );
    expect(theme).toHaveValue('light');
    expect(document.documentElement).not.toHaveAttribute('data-theme', 'light');

    await userEvent.click(save);
    await waitFor(() => expect(form.getByRole('status')).toHaveTextContent('Settings saved.'));
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });

  it('reviews one language from the URL', async () => {
    renderApp('/review?language=fr');

    expect(await screen.findByRole('heading', { level: 1, name: 'Review · fr' })).toBeVisible();
    expect(await screen.findByText('Nothing to review right now.')).toBeVisible();
  });

  it('prefetches words in the route loader without a second request', async () => {
    const repository = createFakeWordRepository([haus]);
    const list = vi.spyOn(repository, 'list');
    // The production client: the prefetched data stays fresh when the widget mounts.
    renderApp('/words', {
      wordRepository: repository,
      queryClient: createQueryClient(createNoopLogger()),
    });

    expect(await screen.findByRole('article', { name: 'Haus' })).toBeVisible();
    expect(list).toHaveBeenCalledOnce();
  });

  it('leaves failed prefetches to the widgets', async () => {
    const repository = createFakeWordRepository();
    vi.spyOn(repository, 'list').mockRejectedValue(new Error('offline'));
    vi.spyOn(repository, 'get').mockRejectedValue(new Error('offline'));
    renderApp('/words', { wordRepository: repository });

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load words');
  });

  it('prefetches and shows a word page', async () => {
    renderApp('/words/1');

    expect(await screen.findByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
    await waitFor(() => {
      expect(document.title).toBe(`Word · ${APP_NAME}`);
    });
  });

  it('renders the not-found page for unknown URLs', async () => {
    renderApp('/missing');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    await waitFor(() => {
      expect(document.title).toBe(`Page not found · ${APP_NAME}`);
    });
  });

  it('logs route errors and offers a retry', async () => {
    const logger: Logger = { ...createNoopLogger(), error: vi.fn() };
    const repository = createFakeWordRepository();
    // A repository that breaks its contract makes the word list throw during render.
    const list = vi.spyOn(repository, 'list').mockResolvedValue({} as never);
    // React reports the render error to the console before the error component takes over.
    vi.mocked(console.error).mockImplementation(() => undefined);
    vi.mocked(console.warn).mockImplementation(() => undefined);
    renderApp('/words', { logger, wordRepository: repository });

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(logger.error).toHaveBeenCalledWith(
      'Route failed',
      expect.objectContaining({ error: expect.any(TypeError) }),
    );
    const callsBeforeRetry = list.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(list.mock.calls.length).toBeGreaterThan(callsBeforeRetry);
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });
});
