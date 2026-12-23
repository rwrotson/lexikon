import { HeadContent, Link, Outlet, useRouter } from '@tanstack/react-router';
import { lazy, type ReactNode, Suspense } from 'react';

import { useCurrentUser } from '@/entities/session';
import { useApplyTheme } from '@/features/toggle-theme';

import styles from './root-layout.module.css';

// Devtools are tree-shaken from production builds.
const Devtools = import.meta.env.DEV ? lazy(() => import('./devtools')) : () => null;

const SHORT_SHA_LENGTH = 7;

/** Document frame shared by all routes: head tags, theme, build footer, and devtools. */
export function RootLayout(): ReactNode {
  useApplyTheme(useCurrentUser()?.preferences.theme);
  const { version, gitSha } = useRouter().options.context.buildInfo;
  return (
    <>
      {/* React hoists the route's <title> into <head>. */}
      <HeadContent />
      <Outlet />
      <footer className={styles.footer}>
        <Link to="/privacy">Privacy policy</Link> · {version} · {gitSha.slice(0, SHORT_SHA_LENGTH)}
      </footer>
      <Suspense>
        <Devtools />
      </Suspense>
    </>
  );
}
