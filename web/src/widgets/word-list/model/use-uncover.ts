import { type RefObject, useEffect } from 'react';

const underSticky = (box: DOMRect, head: HTMLElement | null): boolean =>
  head !== null &&
  getComputedStyle(head).position === 'sticky' &&
  box.top < head.getBoundingClientRect().bottom;

const underBar = (box: DOMRect, bar: HTMLElement | null): boolean =>
  bar !== null && box.bottom > bar.getBoundingClientRect().top;

/** Whether the sticky `head` or the floating `bar` lies over the element. */
function isCovered(element: Element, head: HTMLElement | null, bar: HTMLElement | null): boolean {
  const box = element.getBoundingClientRect();
  const own = head?.contains(element) === true || bar?.contains(element) === true;
  return box.height > 0 && !own && (underSticky(box, head) || underBar(box, bar));
}

/** Scrolls a focused element of `root` out from under the list's overlays. */
export function useUncover(
  root: RefObject<HTMLElement | null>,
  head: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const element = root.current;
    const uncover = ({ target }: FocusEvent): void => {
      if (target instanceof HTMLElement && isCovered(target, head.current, bar.current)) {
        // The rows' scroll margins keep them clear of both.
        target.scrollIntoView({ block: 'nearest' });
      }
    };
    element?.addEventListener('focusin', uncover);
    return () => {
      element?.removeEventListener('focusin', uncover);
    };
  }, [root, head, bar]);
}
