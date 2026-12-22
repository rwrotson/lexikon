import { Navigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { type AccessDenial, useCurrentUser } from '@/entities/session';
import { useLogOut } from '@/features/log-out';
import { Button } from '@/shared/ui';

import styles from './login-page.module.css';

const EXPLANATIONS: Record<AccessDenial, { title: string; text: string }> = {
  'access-not-granted': {
    title: 'No access yet',
    text: 'You are logged in, but this account may not use Lexikon yet. Ask the administrator for access. It works within five minutes after it is granted.',
  },
  'email-not-verified': {
    title: 'Confirm your email',
    text: 'Open the link in the message we sent you. Then log out and log in again.',
  },
  'email-taken': {
    title: 'This email is in use',
    text: 'The words saved under your email belong to another login. Ask the administrator to connect them to this one.',
  },
};

/** Shown to a person who is logged in but cannot use Lexikon. */
export function AccessDeniedPage({
  reason,
  onRetry,
}: {
  readonly reason: AccessDenial;
  readonly onRetry: () => void;
}): ReactNode {
  const { logOut, pending } = useLogOut();
  const { title, text } = EXPLANATIONS[reason];
  if (useCurrentUser() === null) {
    return <Navigate to="/login" replace />;
  }
  return (
    <main className={styles.page}>
      <section className={styles.panel}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.lead}>{text}</p>
        <Button onClick={onRetry}>Check again</Button>
        <Button variant="secondary" disabled={pending} onClick={logOut}>
          Log out
        </Button>
      </section>
    </main>
  );
}
