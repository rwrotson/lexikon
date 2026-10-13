import { RouterProvider, type RouterHistory } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';

import { AppProviders } from './composition/app-providers';
import type { AppDependencies } from './composition/dependencies';
import { createAppRouter } from './router/router';

/** Root component: providers and the router. */
export function App({
  dependencies,
  history,
}: {
  readonly dependencies: AppDependencies;
  readonly history?: RouterHistory;
}): ReactNode {
  const [router] = useState(() => createAppRouter(dependencies, history));
  return (
    <AppProviders dependencies={dependencies}>
      <RouterProvider router={router} />
    </AppProviders>
  );
}
