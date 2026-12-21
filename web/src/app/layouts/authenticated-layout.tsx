import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, Outlet, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { sessionQueries, useSessionRepository } from '@/entities/session';
import { LogOutButton } from '@/features/log-out';
import { APP_NAME } from '@/shared/config';

import styles from './authenticated-layout.module.css';

/** Page frame for signed-in users; leaves for the log-in page once the session ends. */
export function AuthenticatedLayout(): ReactNode {
  const session = useQuery(sessionQueries.current(useSessionRepository()));
  const location = useLocation();

  // `beforeLoad` has loaded the session; `null` arrives on log-out or a 401 from any request.
  if (session.data === null) {
    // The layout stays mounted while the log-in route loads; do not redirect to it again.
    return location.pathname === '/login' ? null : (
      <Navigate to="/login" search={{ redirect: location.href }} replace />
    );
  }
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>
          {APP_NAME}
        </Link>
        <nav className={styles.nav} aria-label="Main">
          <Link to="/review" className={styles.link}>
            Review
          </Link>
          <Link to="/words" className={styles.link} activeOptions={{ exact: true }}>
            Words
          </Link>
          <Link to="/words/new" className={styles.link}>
            Add word
          </Link>
        </nav>
        <div className={styles.account}>
          {session.data !== undefined && <span className={styles.email}>{session.data.email}</span>}
          <Link to="/settings" className={styles.link}>
            Settings
          </Link>
          <LogOutButton />
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
