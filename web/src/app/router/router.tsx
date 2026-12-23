import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';

import { sessionQueries } from '@/entities/session';
import { wordQueries } from '@/entities/word';
import { HomePage } from '@/pages/home';
import { LoginPage } from '@/pages/login';
import { NotFoundPage } from '@/pages/not-found';
import { APP_NAME } from '@/shared/config';
import { Spinner } from '@/shared/ui';

import {
  loginErrorSearchSchema,
  loginSearchSchema,
  reviewSearchSchema,
  wordsSearchSchema,
} from './search';
import { defaultViewTransition } from './view-transitions';
import type { AppDependencies } from '../composition/dependencies';
import { AuthenticatedLayout } from '../layouts/authenticated-layout';
import { RootLayout } from '../layouts/root-layout';
import { RouteError } from '../layouts/route-error';

/** `head` option that sets the document title; the deepest matched route wins. */
const title = (page?: string) => () => ({
  meta: [{ title: page === undefined ? APP_NAME : `${page} · ${APP_NAME}` }],
});

/** Values available to route loaders and `beforeLoad`: the application dependencies. */
export type RouterContext = AppDependencies;

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  errorComponent: RouteError,
  // Shown for `notFound()` thrown by loaders; unknown URLs match `notFoundRoute` below.
  notFoundComponent: NotFoundPage,
  head: title(),
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  head: title('Log in'),
  validateSearch: loginSearchSchema,
  beforeLoad: async ({ context, search }) => {
    const user = await context.queryClient.query(sessionQueries.current(context.sessionRepository));
    if (user !== null) {
      redirect({ href: search.redirect ?? '/', throw: true });
    }
  },
  component: LoginPage,
});

// Public: the sign-up page and Google link here, so it must not need a session.
const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  head: title('Privacy policy'),
  component: lazyRouteComponent(() => import('@/pages/privacy'), 'PrivacyPage'),
});

// Pathless layout: every child requires a session and gets the main navigation.
const authenticatedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_authenticated',
  beforeLoad: async ({ context, location }) => {
    const { login_error } = loginErrorSearchSchema.parse(location.search);
    if (login_error !== undefined) {
      redirect({ to: '/login', search: { login_error }, replace: true, throw: true });
    }
    const user = await context.queryClient.query(sessionQueries.current(context.sessionRepository));
    if (user === null) {
      redirect({ to: '/login', search: { redirect: location.href }, throw: true });
    }
  },
  component: AuthenticatedLayout,
});

const homeRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: '/',
  loader: async ({ context }) => {
    await context.queryClient
      .query(wordQueries.overview(context.wordRepository))
      .catch(() => undefined);
  },
  component: HomePage,
});

const reviewRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: 'review',
  head: title('Review'),
  validateSearch: reviewSearchSchema,
  loader: async ({ context }) => {
    await context.queryClient
      .query(wordQueries.overview(context.wordRepository))
      .catch(() => undefined);
  },
  component: lazyRouteComponent(() => import('@/pages/review'), 'ReviewPage'),
});

const wordsRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: 'words',
  head: title('Words'),
  validateSearch: wordsSearchSchema,
  loaderDeps: ({ search }) => search,
  // Starts the request in parallel with the page chunk. Errors are swallowed so that `WordList`
  // shows them with a retry instead of the route error page.
  // Opening a word keeps the list, so the loader runs only for new filters or a retry.
  shouldReload: false,
  loader: async ({ context, deps }) => {
    await context.queryClient
      .infiniteQuery(wordQueries.list(context.wordRepository, deps))
      .catch(() => undefined);
  },
  component: lazyRouteComponent(() => import('@/pages/words'), 'WordsPage'),
});

const wordsIndexRoute = createRoute({
  getParentRoute: () => wordsRoute,
  path: '/',
  component: lazyRouteComponent(() => import('@/pages/words'), 'WordsEmpty'),
});

const newWordRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: 'words/new',
  head: title('Add a word'),
  component: lazyRouteComponent(() => import('@/pages/new-word'), 'NewWordPage'),
});

const wordRoute = createRoute({
  getParentRoute: () => wordsRoute,
  path: '$wordId',
  head: title('Word'),
  loader: async ({ context, params }) => {
    await context.queryClient
      .query(wordQueries.detail(context.wordRepository, params.wordId))
      .catch(() => undefined);
  },
  component: lazyRouteComponent(() => import('@/pages/word'), 'WordPage'),
});

const settingsRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: 'settings',
  head: title('Settings'),
  component: lazyRouteComponent(() => import('@/pages/settings'), 'SettingsPage'),
});

const notFoundRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: '$',
  head: title('Page not found'),
  component: NotFoundPage,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  privacyRoute,
  authenticatedRoute.addChildren([
    homeRoute,
    reviewRoute,
    wordsRoute.addChildren([wordsIndexRoute, wordRoute]),
    newWordRoute,
    settingsRoute,
    notFoundRoute,
  ]),
]);

/** Creates the application router; tests pass a memory history. */
export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context,
    defaultPreload: 'intent',
    defaultPendingComponent: () => <Spinner label="Loading page" />,
    scrollRestoration: true,
    defaultViewTransition: defaultViewTransition(),
    ...(history === undefined ? {} : { history }),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
