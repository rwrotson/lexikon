import type { ReactNode } from 'react';

import { formatCount } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { ConfirmDialog, useToast } from '@/shared/ui';

import { useDeleteWords } from '../model/use-delete-words';

/** Button that deletes the chosen words after confirmation; `onDeleted` runs once they are gone. */
export function DeleteWordsButton({
  ids,
  onDeleted,
}: {
  readonly ids: readonly string[];
  readonly onDeleted: (ids: readonly string[]) => void;
}): ReactNode {
  const deleteWords = useDeleteWords();
  const toast = useToast();
  const count = formatCount(ids.length, 'word');
  return (
    <ConfirmDialog
      trigger="Delete"
      title={`Delete ${count}?`}
      description="The words and their review history will be deleted."
      confirmLabel="Delete"
      onConfirm={() =>
        deleteWords.mutateAsync(ids).then(
          () => {
            toast.show({ title: `Deleted ${count}`, type: 'success' });
            onDeleted(ids);
          },
          (error: unknown) => {
            toast.show({
              title: 'Could not delete the words',
              description: getErrorMessage(error),
              type: 'error',
            });
          },
        )
      }
    />
  );
}
