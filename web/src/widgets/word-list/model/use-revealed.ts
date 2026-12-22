import { type RefObject, useEffect, useState } from 'react';

/** Whether the mouse is over the row or its link has keyboard focus. */
export function useRevealed(row: RefObject<HTMLElement | null>): boolean {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const element = row.current;
    if (element === null) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    // A tap also enters; touch reveals with the button instead.
    element.addEventListener(
      'pointerenter',
      (event) => {
        setHovered(event.pointerType === 'mouse');
      },
      { signal },
    );
    element.addEventListener(
      'pointerleave',
      () => {
        setHovered(false);
      },
      { signal },
    );
    element.addEventListener(
      'focusin',
      ({ target }) => {
        setFocused(target instanceof HTMLAnchorElement && target.matches(':focus-visible'));
      },
      { signal },
    );
    element.addEventListener(
      'focusout',
      () => {
        setFocused(false);
      },
      { signal },
    );
    return () => {
      controller.abort();
    };
  }, [row]);

  return hovered || focused;
}
