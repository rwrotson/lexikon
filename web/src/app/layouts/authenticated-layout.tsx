import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, Outlet, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { sessionQueries, useCurrentUser, useSessionRepository } from '@/entities/session';
import { APP_NAME } from '@/shared/config';
import { ProfileMenu } from '@/widgets/profile-menu';

import styles from './authenticated-layout.module.css';

/** Page frame for signed-in users; leaves for the log-in page once the session ends. */
export function AuthenticatedLayout(): ReactNode {
  const session = useQuery(sessionQueries.current(useSessionRepository()));
  const location = useLocation();
  const user = useCurrentUser();

  // `beforeLoad` has loaded the session; `null` arrives on log-out or a 401 from any request.
  if (session.data === null) {
    // The layout stays mounted while the log-in route loads; do not redirect to it again.
    return location.pathname === '/login' ? null : (
      <Navigate to="/login" search={{ redirect: location.href }} replace />
    );
  }
  // The session was read again after a request lost access; `RouteError` explains the failure.
  if (session.data === undefined && session.isError) {
    throw session.error;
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
        {user && (
          <div className={styles.account}>
            <ProfileMenu user={user} settingsLink={<Link to="/settings" />} />
          </div>
        )}
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
