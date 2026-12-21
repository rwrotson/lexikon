import type { ReactNode } from 'react';

import { useCurrentUser } from '@/entities/session';
import { PreferencesSettings } from '@/features/update-preferences';

import styles from './settings-page.module.css';

/** Interface settings for the signed-in account. */
export function SettingsPage(): ReactNode {
  const user = useCurrentUser();
  return (
    <section className={styles.root}>
      <h1 className={styles.title}>Settings</h1>
      {user && <PreferencesSettings key={user.id} user={user} />}
    </section>
  );
}
