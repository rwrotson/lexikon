import { type RefObject, useEffect, useEffectEvent, useRef } from 'react';

import { useMediaQuery } from '@/shared/lib/react';

/** Nearest scrolling ancestor, or `null` when the page itself scrolls. */
function scrollParent(element: Element): Element | null {
  for (let node = element.parentElement; node !== null; node = node.parentElement) {
    if (['auto', 'scroll'].includes(getComputedStyle(node).overflowY)) {
      return node;
    }
  }
  return null;
}

/**
 * Calls `onNear` when the returned element comes near the view while `active`. A new `loaded` count
 * checks again, so a short page keeps loading.
 */
export function useNearEnd({
  active,
  loaded,
  onNear,
}: {
  readonly active: boolean;
  readonly loaded: number;
  readonly onNear: () => void;
}): RefObject<HTMLDivElement | null> {
  const sentinel = useRef<HTMLDivElement>(null);
  // The scrolling element differs between the one and two pane layouts.
  const wide = useMediaQuery('(min-width: 64rem)');
  const near = useEffectEvent(onNear);

  useEffect(() => {
    const element = sentinel.current;
    if (!active || element === null) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          near();
        }
      },
      { root: scrollParent(element), rootMargin: '0px 0px 200px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [active, loaded, wide]);

  return sentinel;
}
