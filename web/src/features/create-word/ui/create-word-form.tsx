import { useForm, useSelector } from '@tanstack/react-form';
import { type ReactNode, useEffect, useState } from 'react';

import {
  blankToNull,
  DictionaryEntryView,
  DuplicateWordError,
  EntryPronunciation,
  LanguageField,
  languageTone,
  splitLines,
  splitTags,
  useOwnLanguages,
  type Word,
  WORD_LIMITS,
} from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, TextAreaField, TextField } from '@/shared/ui';

import styles from './create-word-form.module.css';
import { useLastLanguageStore } from '../model/language-store';
import { createWordSchema } from '../model/schema';
import { useCreateWord } from '../model/use-create-word';
import { useWordSuggestions } from '../model/use-word-suggestions';

function SuggestionFeedback({
  pending,
  message,
  error,
  retry,
  retryLabel,
}: {
  readonly pending: boolean;
  readonly message: string;
  readonly error: Error | null;
  readonly retry: () => void;
  readonly retryLabel: string;
}): ReactNode {
  if (pending) {
    return (
      <p className={styles.note} aria-live="polite">
        {message}
      </p>
    );
  }
  if (error === null) {
    return null;
  }
  return (
    <div className={styles.feedback}>
      <p role="alert" className={styles.error}>
        {getErrorMessage(error)}
      </p>
      <Button type="button" onClick={retry}>
        {retryLabel}
      </Button>
    </div>
  );
}

function saveErrorMessage(error: Error): string {
  return error instanceof DuplicateWordError ? error.message : getErrorMessage(error);
}

function pendingLemma(lemma: string | null | undefined, text: string): string | undefined {
  const trimmed = lemma?.trim();
  return trimmed && trimmed !== text.trim() ? trimmed : undefined;
}

/** Adds a word with translation and dictionary suggestions, then clears the form. */
export function CreateWordForm({
  onCreated,
  defaultLanguage,
  showSources,
}: {
  /** Runs after a save, for example to link to the new word. */
  readonly onCreated?: (word: Word) => void;
  readonly defaultLanguage?: string | null | undefined;
  readonly showSources?: boolean | undefined;
}): ReactNode {
  const createWord = useCreateWord();
  const ownLanguages = useOwnLanguages();
  const { language, setLanguage } = useLastLanguageStore();
  const [saved, setSaved] = useState<Word>();
  const [lookupText, setLookupText] = useState('');
  const [manualTranslation, setManualTranslation] = useState(false);
  const form = useForm({
    defaultValues: {
      text: '',
      language: defaultLanguage ?? language,
      translation: '',
      context: '',
      sourceUrl: '',
      notes: '',
      tags: '',
      ownExamples: '',
    },
    validators: { onSubmit: createWordSchema },
    onSubmit: async ({ value, formApi }): Promise<void> => {
      if (waitingForEntry || (!manualTranslation && value.translation !== suggestion)) {
        return;
      }
      const word = await createWord.mutateAsync({
        text: value.text.trim(),
        language: value.language.trim(),
        translation: value.translation.trim(),
        context: blankToNull(value.context),
        sourceUrl: blankToNull(value.sourceUrl),
        entry: entry ?? null,
        notes: blankToNull(value.notes),
        tags: splitTags(value.tags),
        ownExamples: splitLines(value.ownExamples),
      });
      setLanguage(word.language);
      setSaved(word);
      setLookupText('');
      setManualTranslation(false);
      formApi.reset({
        text: '',
        language: defaultLanguage ?? word.language,
        translation: '',
        context: '',
        sourceUrl: '',
        notes: '',
        tags: '',
        ownExamples: '',
      });
      onCreated?.(word);
    },
  });

  const values = useSelector(form.store, (state) => state.values);
  const {
    entry,
    lookupPending,
    lookupError,
    retryLookup,
    suggestion,
    translating,
    translationError,
    retryTranslation,
  } = useWordSuggestions({
    lookupText,
    text: values.text.trim(),
    language: values.language.trim(),
    context: values.context.trim(),
    manualTranslation,
  });
  const lemma = pendingLemma(entry?.lemma, values.text);
  const waitingForEntry = lookupPending || lemma !== undefined;

  useEffect(() => {
    if (lemma !== undefined) {
      form.setFieldValue('text', lemma);
    }
  }, [form, lemma]);

  useEffect(() => {
    if (!manualTranslation) {
      form.setFieldValue('translation', suggestion ?? '', { dontUpdateMeta: true });
    }
  }, [form, manualTranslation, suggestion, values.text, values.language, values.context]);

  return (
    <div className={styles.layout}>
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
                onChange={(text) => {
                  setLookupText(text.trim());
                  field.handleChange(text);
                }}
                onBlur={field.handleBlur}
                error={field.state.meta.errors[0]?.message}
              />
            )}
          </form.Field>
          <form.Field name="language">
            {(field) => (
              <LanguageField
                label="Language"
                name={field.name}
                value={field.state.value}
                ownLanguages={ownLanguages}
                onChange={(language) => {
                  setLookupText(form.getFieldValue('text').trim());
                  field.handleChange(language);
                }}
                onBlur={field.handleBlur}
                error={field.state.meta.errors[0]?.message}
                help="Name or code, such as German or de"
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
              onChange={(translation) => {
                setManualTranslation(true);
                field.handleChange(translation);
              }}
              onBlur={field.handleBlur}
              error={field.state.meta.errors[0]?.message}
            />
          )}
        </form.Field>
        <SuggestionFeedback
          pending={translating}
          message="Translating…"
          error={translationError}
          retry={() => void retryTranslation()}
          retryLabel="Retry translation"
        />
        <SuggestionFeedback
          pending={lookupPending}
          message="Looking up dictionary entry…"
          error={lookupError}
          retry={() => void retryLookup()}
          retryLabel="Retry dictionary lookup"
        />
        {entry === null && (
          <p className={styles.note} aria-live="polite">
            No dictionary entry found.
          </p>
        )}
        <form.Field name="context">
          {(field) => (
            <TextAreaField
              label="Context"
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              error={field.state.meta.errors[0]?.message}
              help={`Optional sentence with the word, up to ${String(WORD_LIMITS.context)} characters`}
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
              help="Optional"
            />
          )}
        </form.Field>
        <details className={styles.more}>
          <summary className={styles.summary}>Your notes</summary>
          <div className={styles.moreFields}>
            <form.Field name="notes">
              {(field) => (
                <TextAreaField
                  label="Notes"
                  name={field.name}
                  help="A mnemonic or anything you want to remember."
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  error={field.state.meta.errors[0]?.message}
                />
              )}
            </form.Field>
            <form.Field name="tags">
              {(field) => (
                <TextField
                  label="Tags"
                  name={field.name}
                  help="Separate tags with commas."
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  error={field.state.meta.errors[0]?.message}
                />
              )}
            </form.Field>
            <form.Field name="ownExamples">
              {(field) => (
                <TextAreaField
                  label="Your examples"
                  name={field.name}
                  help="One sentence per line."
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  error={field.state.meta.errors[0]?.message}
                />
              )}
            </form.Field>
          </div>
        </details>
        {createWord.isError && (
          <p role="alert" className={styles.error}>
            {saveErrorMessage(createWord.error)}
          </p>
        )}
        <p role="status" className={styles.saved}>
          {saved === undefined ? '' : `Saved “${saved.text}”.`}
        </p>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting || waitingForEntry}>
              {isSubmitting ? 'Saving…' : 'Add word'}
            </Button>
          )}
        </form.Subscribe>
      </form>
      {entry && (
        <aside
          className={styles.preview}
          data-tone={languageTone(values.language.trim())}
          aria-label="Dictionary entry"
        >
          <EntryPronunciation entry={entry} lang={values.language.trim()} />
          <DictionaryEntryView entry={entry} showSources={showSources} />
        </aside>
      )}
    </div>
  );
}
