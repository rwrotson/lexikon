import type { ReactElement, ReactNode } from 'react';

import { THEME_OPTIONS, type User } from '@/entities/session';
import { useLogOut } from '@/features/log-out';
import { useUpdatePreferences } from '@/features/update-preferences';
import {
  Menu,
  MenuGroup,
  MenuItem,
  MenuLinkItem,
  MenuRadioGroup,
  MenuSeparator,
} from '@/shared/ui';

/** Account menu of the header: theme, settings, and log-out. */
export function ProfileMenu({
  user,
  settingsLink,
}: {
  readonly user: User;
  readonly settingsLink: ReactElement;
}): ReactNode {
  const { logOut, pending } = useLogOut();
  const { save } = useUpdatePreferences(user.id);
  return (
    <Menu label="Account menu" trigger={user.email.charAt(0).toUpperCase()}>
      <MenuGroup label={user.email}>
        <MenuLinkItem link={settingsLink}>Settings</MenuLinkItem>
      </MenuGroup>
      <MenuSeparator />
      <MenuRadioGroup
        label="Theme"
        value={user.preferences.theme}
        options={THEME_OPTIONS}
        onChange={(theme) => {
          save({ theme });
        }}
      />
      <MenuSeparator />
      <MenuItem onClick={logOut} disabled={pending}>
        Log out
      </MenuItem>
    </Menu>
  );
}
