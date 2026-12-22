import { useEffect, useEffectEvent } from 'react';

/** Whether typing goes into the event target, so letters and digits are not shortcuts. */
export const isTextEntry = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Whether the event target handles Enter and Space itself. */
export const isInteractive = (target: EventTarget | null): boolean =>
  isTextEntry(target) ||
  (target instanceof HTMLElement && ['A', 'BUTTON', 'SUMMARY'].includes(target.tagName));

const OWN_KEYS = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]';

/** Whether a page shortcut must leave the key press to a text field, menu, or dialog. */
export const isShortcutTaken = (event: KeyboardEvent): boolean =>
  event.defaultPrevented ||
  isTextEntry(event.target) ||
  (event.target instanceof Element && event.target.closest(OWN_KEYS) !== null);

/** Runs `handler` on key presses anywhere on the page, except repeats and modifier chords. */
export function useShortcuts(handler: (event: KeyboardEvent) => void): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) {
      handler(event);
    }
  });
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
