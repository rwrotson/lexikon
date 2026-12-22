let pressed = false;

const release = (): void => {
  pressed = false;
};

document.addEventListener(
  'pointerdown',
  () => {
    pressed = true;
  },
  true,
);
document.addEventListener('pointerup', release, true);
document.addEventListener('pointercancel', release, true);

/**
 * Runs `task` once a click in progress has reached its target: closing a field on blur moves the
 * page, which would otherwise move the clicked control away from under the pointer.
 */
export function afterPointer(task: () => void): void {
  if (!pressed) {
    setTimeout(task);
    return;
  }
  const run = (): void => {
    document.removeEventListener('pointerup', run);
    document.removeEventListener('pointercancel', run);
    setTimeout(task);
  };
  document.addEventListener('pointerup', run);
  document.addEventListener('pointercancel', run);
}
