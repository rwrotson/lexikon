import { AlertDialog } from '@base-ui/react/alert-dialog';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '../button';
import styles from './confirm-dialog.module.css';

export interface ConfirmDialogProps {
  /** Content of the button that opens the dialog. */
  readonly trigger: ReactNode;
  readonly triggerLabel?: string;
  /** Accessible description of the trigger, such as the item it acts on. */
  readonly triggerDescription?: string;
  readonly title: string;
  readonly description: ReactNode;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  /** Opens the dialog from outside, for example by a shortcut; pair with `onOpenChange`. */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Runs on confirmation; the dialog closes when the promise settles. The caller reports failures. */
  readonly onConfirm: () => Promise<unknown>;
}

/** Alert dialog that asks the user to confirm a destructive action. */
export function ConfirmDialog({
  trigger,
  triggerLabel,
  triggerDescription,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  open: controlled,
  onOpenChange,
}: ConfirmDialogProps): ReactNode {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = (next: boolean): void => {
    setOwn(next);
    onOpenChange?.(next);
  };
  const [pending, setPending] = useState(false);
  const descriptionId = useId();

  const confirm = async (): Promise<void> => {
    setPending(true);
    try {
      await onConfirm();
    } catch {
      // A rejection is the caller's to report; the dialog only closes.
    } finally {
      setPending(false);
      setOpen(false);
    }
  };

  return (
    <AlertDialog.Root open={open} onOpenChange={setOpen}>
      <AlertDialog.Trigger
        render={<Button variant="secondary" />}
        {...(triggerLabel === undefined ? {} : { 'aria-label': triggerLabel })}
        {...(triggerDescription === undefined ? {} : { 'aria-describedby': descriptionId })}
      >
        {trigger}
      </AlertDialog.Trigger>
      {/* Hidden elements still provide `aria-describedby` text. */}
      {triggerDescription !== undefined && (
        <span id={descriptionId} hidden>
          {triggerDescription}
        </span>
      )}
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={styles.backdrop} />
        <AlertDialog.Popup className={styles.popup}>
          <AlertDialog.Title className={styles.title}>{title}</AlertDialog.Title>
          <AlertDialog.Description className={styles.description}>
            {description}
          </AlertDialog.Description>
          <div className={styles.actions}>
            <AlertDialog.Close render={<Button variant="secondary" />} disabled={pending}>
              {cancelLabel}
            </AlertDialog.Close>
            <Button variant="danger" disabled={pending} onClick={() => void confirm()}>
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
