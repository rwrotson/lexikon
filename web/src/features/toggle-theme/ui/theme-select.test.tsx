import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { ThemeSelect } from './theme-select';
import { applyStoredTheme, applyTheme, useApplyTheme } from '../model/apply-theme';
import { useThemeStore } from '../model/theme-store';

afterEach(() => {
  act(() => {
    useThemeStore.getState().setTheme('system');
  });
  localStorage.clear();
  delete document.documentElement.dataset['theme'];
});

describe('ThemeSelect', () => {
  it('stores the selected theme', async () => {
    render(<ThemeSelect />);

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Theme' }), 'Dark');

    expect(useThemeStore.getState().theme).toBe('dark');
    expect(localStorage.getItem('app-theme')).toContain('"dark"');
  });
});

describe('applyTheme', () => {
  it('sets an explicit theme and clears it for system', () => {
    const root = document.createElement('html');

    applyTheme('light', root);
    expect(root.dataset['theme']).toBe('light');

    applyTheme('system', root);
    expect(root.dataset['theme']).toBeUndefined();
  });

  it('applies the stored theme', () => {
    useThemeStore.setState({ theme: 'light' });

    applyStoredTheme();

    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it('follows the store', () => {
    renderHook(() => {
      useApplyTheme();
    });

    act(() => {
      useThemeStore.getState().setTheme('dark');
    });

    expect(document.documentElement.dataset['theme']).toBe('dark');
  });

  it('prefers the account theme and remembers it in this browser', () => {
    useThemeStore.setState({ theme: 'light' });

    renderHook(() => {
      useApplyTheme('dark');
    });

    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(useThemeStore.getState().theme).toBe('dark');
  });
});
