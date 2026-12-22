import { Toast } from '@base-ui/react/toast';
import { type ReactNode, useMemo } from 'react';

import styles from './toast.module.css';

/** What a toast reports; errors interrupt assistive technology, successes wait their turn. */
export interface ToastOptions {
  readonly title: string;
  readonly description?: string;
  readonly type: 'success' | 'error';
  /** A button in the toast, such as Undo; using it closes the toast, which also stays longer. */
  readonly action?: { readonly label: string; readonly onClick: () => void };
}

/** Time to reach an action before the toast closes; hovering and focus pause it. */
const ACTION_TIMEOUT_MS = 10_000;

/** Shows toast notifications from the nearest `ToastProvider`. */
export interface Toaster {
  show(options: ToastOptions): void;
}

function ToastList(): ReactNode {
  const { toasts } = Toast.useToastManager();
  return toasts.map((toast) => (
    <Toast.Root key={toast.id} toast={toast} className={styles.toast}>
      <Toast.Title className={styles.title} />
      <Toast.Description className={styles.description} />
      <Toast.Action className={styles.action} />
      <Toast.Close className={styles.close} aria-label="Dismiss notification">
        ×
      </Toast.Close>
    </Toast.Root>
  ));
}

/** Holds toast state and renders the toast stack; mount once near the root. */
export function ToastProvider({
  children,
  timeout,
}: {
  readonly children: ReactNode;
  /** Milliseconds before a toast closes itself. */
  readonly timeout?: number;
}): ReactNode {
  return (
    <Toast.Provider {...(timeout === undefined ? {} : { timeout })}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className={styles.viewport}>
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

/** Returns a function that shows toasts; requires a `ToastProvider`. */
export function useToast(): Toaster {
  const manager = Toast.useToastManager();
  return useMemo(
    () => ({
      show: ({ title, description, type, action }) => {
        const id: string = manager.add({
          title,
          description,
          type,
          priority: type === 'error' ? 'high' : 'low',
          ...(action && {
            timeout: ACTION_TIMEOUT_MS,
            actionProps: {
              children: action.label,
              onClick: () => {
                manager.close(id);
                action.onClick();
              },
            },
          }),
        });
      },
    }),
    [manager],
  );
}
