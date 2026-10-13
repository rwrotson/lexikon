import { useForm } from '@tanstack/react-form';
import type { ReactNode } from 'react';

import { blankToNull, DuplicateWordError, type Word } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, TextAreaField, TextField } from '@/shared/ui';

import styles from './edit-word-form.module.css';
import { editWordSchema } from '../model/schema';
import { useEditWord } from '../model/use-edit-word';

export interface EditWordFormProps {
  readonly word: Word;
  readonly onSaved: (word: Word) => void;
  readonly onCancel: () => void;
}

/** Form that changes a word's text, translation, context, and source link. */
export function EditWordForm({ word, onSaved, onCancel }: EditWordFormProps): ReactNode {
  const editWord = useEditWord(word.id);
  const form = useForm({
    defaultValues: {
      text: word.text,
      translation: word.translation,
      context: word.context ?? '',
      sourceUrl: word.sourceUrl ?? '',
    },
    validators: { onSubmit: editWordSchema },
    onSubmit: async ({ value }) => {
      onSaved(
        await editWord.mutateAsync({
          text: value.text.trim(),
          translation: value.translation.trim(),
          context: blankToNull(value.context),
          sourceUrl: blankToNull(value.sourceUrl),
        }),
      );
    },
  });

  return (
    <form
      className={styles.form}
      aria-label={`Edit ${word.text}`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit().catch(() => undefined);
      }}
    >
      <form.Field name="text">
        {(field) => (
          <TextField
            label="Word"
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
          />
        )}
      </form.Field>
      <form.Field name="translation">
        {(field) => (
          <TextField
            label="Translation"
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
          />
        )}
      </form.Field>
      <form.Field name="context">
        {(field) => (
          <TextAreaField
            label="Context"
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
          />
        )}
      </form.Field>
      <form.Field name="sourceUrl">
        {(field) => (
          <TextField
            label="Source link"
            name={field.name}
            type="url"
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
          />
        )}
      </form.Field>
      {editWord.isError && (
        <p role="alert" className={styles.error}>
          {editWord.error instanceof DuplicateWordError
            ? editWord.error.message
            : getErrorMessage(editWord.error)}
        </p>
      )}
      <div className={styles.actions}>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save'}
            </Button>
          )}
        </form.Subscribe>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
