import { afterEach, describe, expect, it, vi } from 'vitest';

import { defaultViewTransition, viewTransitionTypes } from './view-transitions';

/** Makes the given media queries match. */
const matching = (...queries: string[]) => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: queries.includes(query) }) as MediaQueryList,
  );
};

const types = (from: string | undefined, to: string) =>
  viewTransitionTypes({
    fromLocation: from === undefined ? undefined : { pathname: from },
    toLocation: { pathname: to },
    pathChanged: from !== to,
  });

const WIDE = '(min-width: 64rem)';

/** A title of the word; jsdom has no layout, so a shown one is told so. */
const addTitle = (tag: string, id: string, shown: boolean): HTMLElement => {
  const title = document.createElement(tag);
  title.dataset['wordTitle'] = id;
  vi.spyOn(title, 'getClientRects').mockReturnValue({ length: shown ? 1 : 0 } as DOMRectList);
  document.body.append(title);
  return title;
};

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('viewTransitionTypes', () => {
  it('animates a change of page', () => {
    matching();

    expect(types('/', '/review')).toEqual(['page']);
    expect(types('/words', '/words/new')).toEqual(['page']);
    expect(types('/', '/words/1')).toEqual(['page', 'word']);
  });

  it('keeps the first load, search params, and reduced motion still', () => {
    matching();
    expect(types(undefined, '/')).toBe(false);
    expect(types('/words', '/words')).toBe(false);

    matching('(prefers-reduced-motion: reduce)');
    expect(types('/', '/review')).toBe(false);
  });

  it('opens and closes a word of the list on narrow screens only', () => {
    matching();
    expect(types('/words', '/words/1')).toEqual(['word']);
    expect(types('/words/1', '/words')).toEqual(['word']);
    expect(types('/words/1', '/words/2')).toBe(false);

    matching(WIDE);
    expect(types('/words', '/words/1')).toBe(false);
    expect(types('/words/1', '/words')).toBe(false);
    expect(types('/words/1', '/')).toEqual(['page', 'word']);
  });

  it('marks only the word that is opened or closed', () => {
    matching();
    const opened = addTitle('span', '1', true);
    const other = addTitle('span', '2', true);

    types('/words', '/words/1');
    expect(opened.dataset['morph']).toBe('');
    expect(other.dataset['morph']).toBeUndefined();

    types('/words', '/words/2');
    expect(opened.dataset['morph']).toBeUndefined();
    expect(other.dataset['morph']).toBe('');
  });

  it('leaves a title beside the page heading unnamed', () => {
    matching(WIDE);
    const row = addTitle('span', '1', true);
    addTitle('h1', '1', true);

    types('/words/1', '/');

    expect(row.dataset['morph']).toBeUndefined();
  });
});

describe('defaultViewTransition', () => {
  it('is off without view transitions or their types', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    expect(defaultViewTransition()).toBe(false);

    vi.stubGlobal('CSS', { supports: () => false });
    Object.assign(document, { startViewTransition: () => undefined });
    expect(defaultViewTransition()).toBe(false);

    const ready = Promise.reject(new DOMException('Transition was skipped', 'AbortError'));
    const handled = vi.spyOn(ready, 'catch');
    Object.assign(document, { startViewTransition: () => ({ ready }) });
    vi.stubGlobal('CSS', { supports: () => true });

    expect(defaultViewTransition()).toEqual({ types: viewTransitionTypes });
    document.startViewTransition();
    expect(handled).toHaveBeenCalledOnce();
    Reflect.deleteProperty(document, 'startViewTransition');
  });
});
