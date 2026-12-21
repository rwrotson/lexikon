import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Menu, MenuGroup, MenuItem, MenuLinkItem, MenuRadioGroup, MenuSeparator } from './menu';

describe('Menu', () => {
  it('opens from the keyboard and runs actions and choices', async () => {
    const onClick = vi.fn();
    const onChange = vi.fn();
    render(
      <Menu label="Account menu" trigger="D">
        <MenuGroup label="demo@example.com">
          <MenuLinkItem link={<a href="/settings">Settings</a>}>Settings</MenuLinkItem>
        </MenuGroup>
        <MenuRadioGroup
          label="Theme"
          value="light"
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          onChange={onChange}
        />
        <MenuSeparator />
        <MenuItem onClick={onClick}>Log out</MenuItem>
      </Menu>,
    );

    screen.getByRole('button', { name: 'Account menu' }).focus();
    await userEvent.keyboard('{Enter}');

    expect(await screen.findByRole('menu')).toHaveTextContent('demo@example.com');
    expect(screen.getByRole('menuitem', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(screen.getByRole('menuitemradio', { name: /Light/ })).toBeChecked();
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }));
    expect(onChange).toHaveBeenCalledWith('dark');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
