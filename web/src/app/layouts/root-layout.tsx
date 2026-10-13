import { HeadContent, Outlet } from '@tanstack/react-router';
import { lazy, type ReactNode, Suspense } from 'react';

import { useApplyTheme } from '@/features/toggle-theme';

// Devtools are tree-shaken from production builds.
const Devtools = import.meta.env.DEV ? lazy(() => import('./devtools')) : () => null;

/** Document frame shared by all routes: head tags, theme, and devtools. */
export function RootLayout(): ReactNode {
  useApplyTheme();
  return (
    <>
      {/* React hoists the route's <title> into <head>. */}
      <HeadContent />
      <Outlet />
      <Suspense>
        <Devtools />
      </Suspense>
    </>
  );
}
