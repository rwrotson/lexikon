import { type ErrorComponentProps, useRouter } from '@tanstack/react-router';
import { type ReactNode, useEffect } from 'react';

import { AccessDeniedError } from '@/entities/session';
import { AccessDeniedPage } from '@/pages/login';
import { getErrorMessage, isApiError } from '@/shared/api';
import { useLogger } from '@/shared/lib/logger';
import { ErrorState } from '@/shared/ui';

/** The gateway, Keycloak, or the backend is down for the moment; the session is kept. */
const UNAVAILABLE_STATUSES = [502, 503, 504];

/** Shown when a route fails to load or render; logs the error and offers a retry. */
export function RouteError({ error, reset }: ErrorComponentProps): ReactNode {
  const logger = useLogger();
  const router = useRouter();
  const denied = error instanceof AccessDeniedError;

  useEffect(() => {
    if (!denied) {
      logger.error('Route failed', { error });
    }
  }, [logger, error, denied]);

  const retry = (): void => {
    reset();
    void router.invalidate();
  };
  if (denied) {
    return <AccessDeniedPage reason={error.reason} onRetry={retry} />;
  }
  const unavailable = UNAVAILABLE_STATUSES.some((status) => isApiError(error, status));
  return (
    <ErrorState
      title={unavailable ? 'Lexikon is unavailable for a moment' : 'Something went wrong'}
      message={
        unavailable ? 'You have not been logged out. Try again shortly.' : getErrorMessage(error)
      }
      onRetry={retry}
    />
  );
}
