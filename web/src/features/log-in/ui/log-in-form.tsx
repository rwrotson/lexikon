import { useForm } from '@tanstack/react-form';
import type { ReactNode } from 'react';

import { InvalidCredentialsError, type User } from '@/entities/session';
import { getErrorMessage } from '@/shared/api';
import { Button, TextField } from '@/shared/ui';

import styles from './log-in-form.module.css';
import { logInSchema } from '../model/schema';
import { useLogIn } from '../model/use-log-in';

/** Email and password form; `onLoggedIn` runs after the session is stored. */
export function LogInForm({
  onLoggedIn,
}: {
  readonly onLoggedIn: (user: User) => void;
}): ReactNode {
  const logIn = useLogIn();
  const form = useForm({
    defaultValues: { email: '', password: '' },
    validators: { onSubmit: logInSchema },
    onSubmit: async ({ value }) => {
      onLoggedIn(await logIn.mutateAsync({ email: value.email.trim(), password: value.password }));
    },
  });

  return (
    <form
      className={styles.form}
      aria-label="Log in"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit().catch(() => undefined);
      }}
    >
      <form.Field name="email">
        {(field) => (
          <TextField
            label="Email"
            name={field.name}
            type="email"
            autoComplete="username"
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
          />
        )}
      </form.Field>
      <form.Field name="password">
        {(field) => (
          <TextField
            label="Password"
            name={field.name}
            type="password"
            autoComplete="current-password"
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
          />
        )}
      </form.Field>
      {logIn.isError && (
        <p role="alert" className={styles.error}>
          {logIn.error instanceof InvalidCredentialsError
            ? logIn.error.message
            : getErrorMessage(logIn.error)}
        </p>
      )}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Logging in…' : 'Log in'}
          </Button>
        )}
      </form.Subscribe>
    </form>
  );
}
