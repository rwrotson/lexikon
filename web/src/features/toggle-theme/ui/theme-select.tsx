import type { ReactNode } from 'react';

import styles from './theme-select.module.css';
import { THEMES, type Theme, useThemeStore } from '../model/theme-store';

const labels: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };

function isTheme(value: string): value is Theme {
  return (THEMES as readonly string[]).includes(value);
}

/** Selects the color theme. */
export function ThemeSelect(): ReactNode {
  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);
  return (
    <label className={styles.label}>
      Theme
      <select
        className={styles.select}
        value={theme}
        onChange={(event) => {
          if (isTheme(event.target.value)) {
            setTheme(event.target.value);
          }
        }}
      >
        {THEMES.map((option) => (
          <option key={option} value={option}>
            {labels[option]}
          </option>
        ))}
      </select>
    </label>
  );
}
