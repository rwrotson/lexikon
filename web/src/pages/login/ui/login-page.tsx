import { getRouteApi } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useSessionRepository } from '@/entities/session';
import { ThemeSelect } from '@/features/toggle-theme';
import { APP_NAME } from '@/shared/config';
import { Button } from '@/shared/ui';

import styles from './login-page.module.css';
import { LOGIN_ERROR_MESSAGES } from '../model/login-errors';

const route = getRouteApi('/login');

/**
 * Start of the log-in, which happens on another page and returns to the one that required the
 * session. It waits for the button: starting by itself would loop when the log-in keeps failing.
 */
export function LoginPage(): ReactNode {
  const { redirect = '/', login_error: error } = route.useSearch();
  const repository = useSessionRepository();
  return (
    <main className={styles.page}>
      <section className={styles.panel}>
        <h1 className={styles.title}>{APP_NAME}</h1>
        <p className={styles.lead}>Log in to review the words you saved.</p>
        {error !== undefined && (
          <p role="alert" className={styles.error}>
            {LOGIN_ERROR_MESSAGES[error]}
          </p>
        )}
        <Button
          onClick={() => {
            repository.startLogIn(redirect);
          }}
        >
          Log in
        </Button>
      </section>
      <ThemeSelect />
    </main>
  );
}
