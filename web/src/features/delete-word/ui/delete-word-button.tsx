import { type ReactNode, useState } from 'react';

import type { Word } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { isShortcutTaken, useShortcuts } from '@/shared/lib/keyboard';
import { ConfirmDialog, useToast } from '@/shared/ui';

import styles from './delete-word-button.module.css';
import { useDeleteWord } from '../model/use-delete-word';

/**
 * Button that deletes a word after confirmation, also on the Delete key; `onDeleted` runs once it
 * is gone.
 */
export function DeleteWordButton({
  word,
  onDeleted,
}: {
  readonly word: Word;
  readonly onDeleted: () => void;
}): ReactNode {
  const deleteWord = useDeleteWord();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  useShortcuts((event) => {
    if (event.key === 'Delete' && !event.shiftKey && !isShortcutTaken(event)) {
      event.preventDefault();
      setOpen(true);
    }
  });
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <>
          Delete
          <kbd className={styles.key} aria-hidden="true">
            Del
          </kbd>
        </>
      }
      triggerLabel="Delete word"
      triggerDescription={word.text}
      title={`Delete “${word.text}”?`}
      description="The word and its review history will be deleted."
      confirmLabel="Delete"
      onConfirm={() =>
        deleteWord.mutateAsync(word.id).then(onDeleted, (error: unknown) => {
          toast.show({
            title: 'Could not delete the word',
            description: getErrorMessage(error),
            type: 'error',
          });
        })
      }
    />
  );
}
