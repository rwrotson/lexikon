import { isTextEntry, useShortcuts } from '@/shared/lib/keyboard';

const OWN_KEYS = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]';

const isCheckbox = (target: EventTarget | null): boolean =>
  target instanceof HTMLInputElement && target.type === 'checkbox';

/** Whether the key press belongs to the focused control or is not a plain one. */
function isTaken(event: KeyboardEvent, target: Element): boolean {
  return (
    event.defaultPrevented ||
    event.shiftKey ||
    (isTextEntry(target) && !isCheckbox(target)) ||
    target.closest(OWN_KEYS) !== null
  );
}

/** The direction a key steps in; arrows count only on a row. */
function stepOf(key: string, onRow: boolean): 1 | -1 | undefined {
  if (key === 'j' || (onRow && key === 'ArrowDown')) {
    return 1;
  }
  return key === 'k' || (onRow && key === 'ArrowUp') ? -1 : undefined;
}

/**
 * J and K anywhere, and the up and down arrows on a list row, step through the words; Escape clears.
 * Text fields, menus, dialogs, and key chords keep their own behavior.
 */
export function useListKeys({
  isRow,
  onStep,
  onEscape,
}: {
  readonly isRow: (target: Element) => boolean;
  readonly onStep: (step: 1 | -1, target: Element) => void;
  readonly onEscape: () => void;
}): void {
  useShortcuts((event) => {
    const { target, key } = event;
    if (!(target instanceof Element) || isTaken(event, target)) {
      return;
    }
    if (key === 'Escape') {
      onEscape();
      return;
    }
    const step = stepOf(key, isRow(target));
    if (step !== undefined) {
      event.preventDefault();
      onStep(step, target);
    }
  });
}
