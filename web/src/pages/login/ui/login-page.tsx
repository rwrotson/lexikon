import { getRouteApi, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { LogInForm } from '@/features/log-in';
import { ThemeSelect } from '@/features/toggle-theme';
import { APP_NAME } from '@/shared/config';

import styles from './login-page.module.css';

const route = getRouteApi('/login');

/** Log-in screen; returns to the page that required the session. */
export function LoginPage(): ReactNode {
  const { redirect } = route.useSearch();
  const router = useRouter();
  return (
    <main className={styles.page}>
      <section className={styles.panel}>
        <h1 className={styles.title}>{APP_NAME}</h1>
        <p className={styles.lead}>Log in to review the words you saved.</p>
        <LogInForm
          onLoggedIn={() => {
            router.history.push(redirect ?? '/');
          }}
        />
      </section>
      <ThemeSelect />
    </main>
  );
}
