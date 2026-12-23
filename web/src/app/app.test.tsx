import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AccessDeniedError } from '@/entities/session';
import { createFakeSessionRepository } from '@/entities/session/testing';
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

/** React reports an error to the console before the error component takes over. */
function allowRouteErrors(): void {
  vi.mocked(console.error).mockImplementation(() => undefined);
  vi.mocked(console.warn).mockImplementation(() => undefined);
}

describe('App', () => {
  it('shows the version and the short commit in the footer', async () => {
    renderApp('/');

    expect(await screen.findByRole('contentinfo')).toHaveTextContent('2026.12.1 · 0123456');
  });

  it('shows the privacy policy to a visitor without a session', async () => {
    const { history } = renderApp('/login', {
      sessionRepository: createFakeSessionRepository({ signedIn: false }),
    });
    await userEvent.click(await screen.findByRole('link', { name: 'Privacy policy' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
    expect(history.location.pathname).toBe('/privacy');
    expect(document.title).toBe(`Privacy policy · ${APP_NAME}`);
    expect(screen.getAllByRole('link', { name: 'privacy@uye.rocks' })[0]).toHaveAttribute(
      'href',
      'mailto:privacy@uye.rocks',
    );
  });

  it('renders the home page with the decks and navigates to the review', async () => {
    renderApp('/');

    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    expect(document.title).toBe(APP_NAME);
    expect(await screen.findByText('1 word waiting')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Review German' })).toHaveAttribute(
      'href',
      '/review?language=de',
    );
    await userEvent.click(screen.getByRole('link', { name: 'Start review' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Start review' }));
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
    const startLogIn = vi.fn();
    const { history } = renderApp('/words?status=new', {
      sessionRepository: createFakeSessionRepository({ signedIn: false, startLogIn }),
    });

    const logIn = await screen.findByRole('button', { name: 'Log in' });
    expect(history.location.pathname).toBe('/login');
    // Only the button leaves the app; an automatic log-in could loop.
    expect(startLogIn).not.toHaveBeenCalled();
    await userEvent.click(logIn);

    expect(startLogIn).toHaveBeenCalledExactlyOnceWith('/words?status=new');
  });

  it.each([
    ['denied', 'The login was cancelled.'],
    ['expired', 'The login page was open for too long. Log in again.'],
    ['failed', 'The login did not work. Try again.'],
    ['unavailable', 'Logging in is not possible right now. Try again in a few minutes.'],
  ])('explains a failed log-in and waits: %s', async (reason, message) => {
    const startLogIn = vi.fn();
    renderApp(`/?login_error=${reason}`, {
      sessionRepository: createFakeSessionRepository({ signedIn: false, startLogIn }),
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(startLogIn).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(startLogIn).toHaveBeenCalledExactlyOnceWith('/');
  });

  it('ignores an unknown log-in error', async () => {
    renderApp('/?login_error=%3Cb%3E', {
      sessionRepository: createFakeSessionRepository({ signedIn: false }),
    });
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('drops the log-in error for a signed-in user', async () => {
    const { history } = renderApp('/?login_error=failed');

    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    expect(history.location.search).toBe('');
  });

  it.each([
    ['access-not-granted', 'No access yet'],
    ['email-not-verified', 'Confirm your email'],
    ['email-taken', 'This email is in use'],
  ] as const)('explains a login without access: %s', async (reason, title) => {
    allowRouteErrors();
    const sessionRepository = createFakeSessionRepository();
    const current = vi
      .spyOn(sessionRepository, 'current')
      .mockRejectedValue(new AccessDeniedError(reason));
    renderApp('/words', { sessionRepository });

    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeVisible();
    current.mockRestore();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Words' })).toBeVisible();
  });

  it('logs out an account without access', async () => {
    allowRouteErrors();
    const sessionRepository = createFakeSessionRepository();
    vi.spyOn(sessionRepository, 'current').mockRejectedValue(
      new AccessDeniedError('access-not-granted'),
    );
    renderApp('/', { sessionRepository });

    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));

    expect(await screen.findByRole('button', { name: 'Log in' })).toBeVisible();
  });

  it('shows the reason when the access ends during the session', async () => {
    allowRouteErrors();
    const sessionRepository = createFakeSessionRepository();
    const wordRepository = createFakeWordRepository([haus]);
    renderApp('/', {
      sessionRepository,
      wordRepository,
      queryClient: createQueryClient(createNoopLogger()),
    });
    await screen.findByRole('heading', { level: 1, name: 'Today' });
    const current = vi
      .spyOn(sessionRepository, 'current')
      .mockRejectedValue(new AccessDeniedError('access-not-granted'));
    vi.spyOn(wordRepository, 'list').mockRejectedValue(
      new ApiError(
        403,
        { type: 'urn:lexikon:access-not-granted', title: 'Forbidden', status: 403 },
        undefined,
      ),
    );

    await userEvent.click(screen.getByRole('link', { name: 'Words' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'No access yet' })).toBeVisible();
    expect(current.mock.calls.length).toBeLessThan(4);
  });

  it('offers a retry instead of a log-in while the service is unavailable', async () => {
    allowRouteErrors();
    const sessionRepository = createFakeSessionRepository();
    const current = vi
      .spyOn(sessionRepository, 'current')
      .mockRejectedValue(new ApiError(503, undefined, undefined));
    const { history } = renderApp('/words', { sessionRepository });

    expect(await screen.findByRole('alert')).toHaveTextContent('Lexikon is unavailable');
    expect(history.location.pathname).toBe('/words');
    current.mockRestore();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Words' })).toBeVisible();
  });

  it('leaves the log-in page for a signed-in user', async () => {
    const { history } = renderApp('/login?redirect=%2Fwords');

    expect(await screen.findByRole('heading', { level: 1, name: 'Words' })).toBeVisible();
    expect(history.location.pathname).toBe('/words');
  });

  it.each(['//evil.example', 'https://evil.example', '/auth/login'])(
    'ignores a redirect to %s',
    async (target) => {
      const { history } = renderApp(`/login?redirect=${encodeURIComponent(target)}`);

      expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
      expect(history.location.pathname).toBe('/');
    },
  );

  it('logs out', async () => {
    renderApp('/');

    await userEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Log out' }));

    expect(await screen.findByRole('button', { name: 'Log in' })).toBeVisible();
  });

  it('returns to log-in when the session expires', async () => {
    const wordRepository = createFakeWordRepository([haus]);
    vi.spyOn(wordRepository, 'list').mockRejectedValue(new ApiError(401, undefined, undefined));
    renderApp('/words', {
      wordRepository,
      queryClient: createQueryClient(createNoopLogger()),
    });

    expect(await screen.findByRole('button', { name: 'Log in' })).toBeVisible();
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

  it('links the difficult words and refreshes the home counts after a deletion', async () => {
    const repository = createFakeWordRepository([haus]);
    await repository.review('1', 'again', 'flashcard');
    await repository.review('1', 'again', 'flashcard');
    renderApp('/', {
      wordRepository: repository,
      queryClient: createQueryClient(createNoopLogger()),
    });

    expect(await screen.findByRole('link', { name: 'Train difficult words' })).toHaveAttribute(
      'href',
      '/review?difficult=true',
    );
    await userEvent.click(screen.getByRole('link', { name: 'Haus' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete word' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await screen.findByRole('heading', { level: 1, name: 'Words' });
    await userEvent.click(screen.getByRole('link', { name: APP_NAME }));

    expect(await screen.findByText('No words yet')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Difficult words' })).not.toBeInTheDocument();
  });

  it('adds a word', async () => {
    const { dependencies } = renderApp('/words/new');

    await userEvent.type(await screen.findByRole('textbox', { name: 'Word' }), 'Baum');
    await userEvent.type(screen.getByRole('combobox', { name: 'Language' }), 'de{Enter}');
    await userEvent.type(screen.getByRole('textbox', { name: 'Translation' }), 'дерево');
    const addWord = screen.getByRole('button', { name: 'Add word' });
    await waitFor(() => expect(addWord).toBeEnabled());
    await userEvent.click(addWord);

    expect(await screen.findByText('Saved “Baum”.')).toBeVisible();
    await expect(dependencies.wordRepository.list({ q: 'Baum' })).resolves.toMatchObject({
      words: [{ text: 'Baum' }],
    });
  });

  it('opens settings from the account menu and saves each change at once', async () => {
    const repository = createFakeSessionRepository();
    const update = vi.spyOn(repository, 'updatePreferences');
    renderApp('/', { sessionRepository: repository });

    await userEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

    await userEvent.click(screen.getByRole('switch', { name: 'Show dictionary sources' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Show context before the answer' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    const language = screen.getByRole('combobox', { name: 'Default word language' });
    await userEvent.type(language, 'pt-BR{Enter}');

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Settings saved.'));
    expect(update.mock.calls.map(([changes]) => changes)).toEqual([
      { showDictionarySources: false },
      { showReviewContextBeforeAnswer: false },
      { theme: 'dark' },
      { defaultWordLanguage: 'pt-BR' },
    ]);
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');

    await userEvent.clear(language);
    await userEvent.type(language, 'Klingonish{Enter}');
    expect(await screen.findByText(/Choose a language or enter a code/)).toBeVisible();
    expect(update).toHaveBeenCalledTimes(4);

    await userEvent.clear(language);
    await userEvent.tab();
    await waitFor(() => {
      expect(update).toHaveBeenLastCalledWith({ defaultWordLanguage: null });
    });
    await expect(repository.current()).resolves.toMatchObject({
      preferences: { theme: 'dark', defaultWordLanguage: null },
    });
  });

  it('rolls a setting back and shows a toast when saving fails', async () => {
    const repository = createFakeSessionRepository();
    const saving = Promise.withResolvers<never>();
    vi.spyOn(repository, 'updatePreferences').mockReturnValueOnce(saving.promise);
    renderApp('/settings', { sessionRepository: repository });
    const sources = await screen.findByRole('switch', { name: 'Show dictionary sources' });

    await userEvent.click(sources);
    expect(sources).not.toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    saving.reject(new Error('offline'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save settings');
    expect(sources).toBeChecked();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('presets a review from the URL and keeps the choices in it', async () => {
    const { history } = renderApp('/review?language=fr&exercise=typing');

    const title = await screen.findByRole('heading', { level: 1, name: 'Review · French' });
    expect(title).toBeVisible();
    expect(await screen.findByText('All caught up')).toBeVisible();
    expect(screen.getByRole('radio', { name: 'French' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Typing' })).toBeChecked();

    await userEvent.click(screen.getByRole('radio', { name: 'Mixed' }));
    await userEvent.click(screen.getByRole('radio', { name: 'All languages' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
    expect(history.location.search).toBe('?exercise=mixed');
    localStorage.clear();
  });

  it('reviews chosen words from the URL and links to the forgotten ones', async () => {
    renderApp(`/review?ids=${encodeURIComponent('["1","1"]')}&difficult=no`);

    await userEvent.click(await screen.findByRole('button', { name: 'Start review' }));
    await userEvent.click(await screen.findByRole('button', { name: /Show answer/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Again/ }));
    await userEvent.click(await screen.findByRole('button', { name: /Show answer/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Good/ }));

    expect(await screen.findByRole('link', { name: 'Haus' })).toHaveAttribute('href', '/words/1');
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
    allowRouteErrors();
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

  it('shows a word next to the list, keeping the filters and the list', async () => {
    const repository = createFakeWordRepository([
      haus,
      makeWord({ id: '2', text: 'Baum', translation: 'дерево' }),
    ]);
    const list = vi.spyOn(repository, 'list');
    const { history } = renderApp('/words?sort=text&tag=&difficult=no', {
      wordRepository: repository,
      queryClient: createQueryClient(createNoopLogger()),
    });
    expect(await screen.findByText('No word open')).toBeVisible();

    await userEvent.click(screen.getByRole('link', { name: 'Haus' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(history.location.pathname).toBe('/words/1');
    expect(history.location.search).toContain('sort=text');
    expect(screen.getByRole('link', { name: 'Haus' })).toHaveAttribute('aria-current', 'page');
    await userEvent.keyboard('k');
    expect(await screen.findByRole('heading', { level: 1, name: 'Baum' })).toBeVisible();
    expect(history.location.search).toContain('sort=text');
    expect(list).toHaveBeenCalledOnce();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Baum' }));
    expect(screen.getByRole('link', { name: 'Train' })).toHaveAttribute(
      'href',
      `/review?ids=${encodeURIComponent('["2"]')}`,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('No word open')).toBeVisible();
    expect(history.location.pathname).toBe('/words');
    expect(history.location.search).toContain('sort=text');
  });

  it('opens a linked word that is outside the loaded list', async () => {
    const repository = createFakeWordRepository([haus]);
    const { history } = renderApp('/words/1?language=fr', { wordRepository: repository });

    expect(await screen.findByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
    expect(await screen.findByText('No words match these filters.')).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: /All words/ }));
    await screen.findByText('No word open');
    expect(history.location.search).toBe('?language=fr');
  });

  it('moves between the list and the word on a narrow screen', async () => {
    const media = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      media(query === '(min-width: 64rem)' ? '(min-width: 10000px)' : query),
    );
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    renderApp('/words');

    await userEvent.click(await screen.findByRole('link', { name: 'Haus' }));
    await screen.findByRole('heading', { level: 1, name: 'Haus' });
    expect(screen.getByRole('region', { name: 'Word' })).toHaveFocus();
    await userEvent.click(screen.getByRole('link', { name: /All words/ }));

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Haus' })).toHaveFocus();
    });
    expect(scroll).toHaveBeenCalledWith(0, 0);
  });
});
