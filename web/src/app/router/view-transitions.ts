/** What the router passes about a navigation; it does not export its own type. */
interface LocationChange {
  readonly fromLocation?: { readonly pathname: string } | undefined;
  readonly toLocation: { readonly pathname: string };
  readonly pathChanged: boolean;
}

/** The same breakpoint as the two panes of the words page. */
const TWO_PANES = '(min-width: 64rem)';

const WORD_PATH = /^\/words\/(?!new\/?$)([^/]+)\/?$/;
const LIST_PATH = /^\/words\/?$/;

const wordIdOf = (path: string): string | undefined => WORD_PATH.exec(path)?.[1];

const inList = (path: string): boolean => LIST_PATH.test(path) || wordIdOf(path) !== undefined;

const isShown = (element: Element): boolean => element.getClientRects().length > 0;

/**
 * Marks the titles of the word that is opened or closed, so that only they share a transition name
 * with its page heading. A hidden title is marked too: it may be the one shown next.
 */
function markWord(id: string): void {
  for (const marked of document.querySelectorAll<HTMLElement>('[data-morph]')) {
    delete marked.dataset['morph'];
  }
  const titles = [...document.querySelectorAll<HTMLElement>('[data-word-title]')].filter(
    (title) => title.dataset['wordTitle'] === id,
  );
  // The page heading has the name anyway, so a title visible beside it must not get it.
  const headingShown = titles.some((title) => title.tagName === 'H1' && isShown(title));
  for (const title of titles) {
    if (title.tagName !== 'H1' && !(headingShown && isShown(title))) {
      title.dataset['morph'] = '';
    }
  }
}

/** Within the list: a step from word to word, or any move while both panes show. */
const changesAtOnce = (from: string | undefined, to: string | undefined): boolean =>
  (from !== undefined && to !== undefined) || window.matchMedia(TWO_PANES).matches;

/** The types for a change of path, moving the word that is opened or closed. */
function typesBetween(from: string, to: string): string[] | false {
  const fromWord = wordIdOf(from);
  const toWord = wordIdOf(to);
  const withinList = inList(from) && inList(to);
  if (withinList && changesAtOnce(fromWord, toWord)) {
    return false;
  }
  const id = toWord ?? fromWord;
  if (id === undefined) {
    return ['page'];
  }
  markWord(id);
  return withinList ? ['word'] : ['page', 'word'];
}

/**
 * Chooses the view transition of a navigation, or `false` for none: search params, reduced motion,
 * moves inside the two panes, and steps from word to word change at once.
 */
export function viewTransitionTypes({
  fromLocation,
  toLocation,
  pathChanged,
}: LocationChange): string[] | false {
  if (
    fromLocation === undefined ||
    !pathChanged ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return false;
  }
  return typesBetween(fromLocation.pathname, toLocation.pathname);
}

/**
 * A navigation that interrupts a transition rejects the `ready` promise of the earlier one, which
 * the router leaves unhandled.
 */
function ignoreSkippedTransitions(): void {
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = (options) => {
    const transition = start(options);
    transition.ready.catch(() => undefined);
    return transition;
  };
}

/**
 * The router option. Without view transition types the router would animate every navigation, so
 * such browsers get none.
 */
export function defaultViewTransition(): { types: typeof viewTransitionTypes } | false {
  const supported =
    'startViewTransition' in document &&
    CSS.supports('selector(:active-view-transition-type(page))');
  if (!supported) {
    return false;
  }
  ignoreSkippedTransitions();
  return { types: viewTransitionTypes };
}
