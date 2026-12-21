import { useEffect } from 'react';

import { type Theme, useThemeStore } from './theme-store';

/** Sets `data-theme` on `root`; `system` removes it so the media query decides. */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  if (theme === 'system') {
    delete root.dataset['theme'];
  } else {
    root.dataset['theme'] = theme;
  }
}

/** Applies the persisted theme before the first render, avoiding a flash of the system theme. */
export function applyStoredTheme(): void {
  applyTheme(useThemeStore.getState().theme);
}

/** Keeps the document theme in sync with the selected theme. */
export function useApplyTheme(accountTheme?: Theme): void {
  const localTheme = useThemeStore((state) => state.theme);
  const theme = accountTheme ?? localTheme;
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
}
