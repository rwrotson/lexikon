import { useForm } from '@tanstack/react-form';
import { type ReactNode, useState } from 'react';

import { blankToNull, DuplicateWordError, type Word, WORD_LIMITS } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, TextAreaField, TextField } from '@/shared/ui';

import styles from './create-word-form.module.css';
import { useLastLanguageStore } from '../model/language-store';
import { createWordSchema } from '../model/schema';
import { useCreateWord } from '../model/use-create-word';

/** Form that adds a word by hand; it clears for the next word and keeps the language. */
export function CreateWordForm({
  onCreated,
}: {
  /** Runs after a save, for example to link to the new word. */
  readonly onCreated?: (word: Word) => void;
}): ReactNode {
  const createWord = useCreateWord();
  const { language, setLanguage } = useLastLanguageStore();
  const [saved, setSaved] = useState<Word>();
  const form = useForm({
    defaultValues: { text: '', language, translation: '', context: '', sourceUrl: '' },
    validators: { onSubmit: createWordSchema },
    onSubmit: async ({ value, formApi }) => {
      const word = await createWord.mutateAsync({
        text: value.text.trim(),
        language: value.language.trim(),
        translation: value.translation.trim(),
        context: blankToNull(value.context),
        sourceUrl: blankToNull(value.sourceUrl),
      });
      setLanguage(word.language);
      setSaved(word);
      formApi.reset({
        text: '',
        language: word.language,
        translation: '',
        context: '',
        sourceUrl: '',
      });
      onCreated?.(word);
    },
  });

  return (
    <form
      className={styles.form}
      aria-label="Add a word"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(undefined);
        void form.handleSubmit().catch(() => undefined);
      }}
    >
      <div className={styles.row}>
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
        <form.Field name="language">
          {(field) => (
            <TextField
              label="Language"
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              error={field.state.meta.errors[0]?.message}
              description="Code such as de or fr"
            />
          )}
        </form.Field>
      </div>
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
            description={`Optional sentence with the word, up to ${String(WORD_LIMITS.context)} characters`}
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
            description="Optional"
          />
        )}
      </form.Field>
      {createWord.isError && (
        <p role="alert" className={styles.error}>
          {createWord.error instanceof DuplicateWordError
            ? createWord.error.message
            : getErrorMessage(createWord.error)}
        </p>
      )}
      <p role="status" className={styles.saved}>
        {saved === undefined ? '' : `Saved “${saved.text}”.`}
      </p>
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : 'Add word'}
          </Button>
        )}
      </form.Subscribe>
    </form>
  );
}
