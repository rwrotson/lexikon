import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { Button, useToast } from '@/shared/ui';

import { useLogOut } from '../model/use-log-out';

/** Button that ends the session; the app then shows the log-in page. */
export function LogOutButton(): ReactNode {
  const logOut = useLogOut();
  const toast = useToast();
  return (
    <Button
      variant="secondary"
      disabled={logOut.isPending}
      onClick={() => {
        logOut.mutateAsync().catch((error: unknown) => {
          toast.show({
            title: 'Could not log out',
            description: getErrorMessage(error),
            type: 'error',
          });
        });
      }}
    >
      Log out
    </Button>
  );
}
