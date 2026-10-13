import type { ReactNode } from 'react';

import type { Word } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { ConfirmDialog, useToast } from '@/shared/ui';

import { useDeleteWord } from '../model/use-delete-word';

/** Button that deletes a word after confirmation; `onDeleted` runs once it is gone. */
export function DeleteWordButton({
  word,
  onDeleted,
}: {
  readonly word: Word;
  readonly onDeleted: () => void;
}): ReactNode {
  const deleteWord = useDeleteWord();
  const toast = useToast();
  return (
    <ConfirmDialog
      trigger="Delete"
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
