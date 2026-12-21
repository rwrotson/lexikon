import { useForm } from '@tanstack/react-form';
import type { ReactNode } from 'react';
import { z } from 'zod';

import type { Preferences, User } from '@/entities/session';
import { LANGUAGE_PATTERN } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, SelectField, TextField } from '@/shared/ui';

import styles from './preferences-form.module.css';
import { useUpdatePreferences } from '../model/use-update-preferences';

const theme = z.enum(['system', 'light', 'dark']);

const settingsSchema = z.object({
  showDictionarySources: z.boolean(),
  theme,
  defaultWordLanguage: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || LANGUAGE_PATTERN.test(value),
      'Use a language code such as de, fr, or pt-BR',
    ),
  showReviewContextBeforeAnswer: z.boolean(),
});

function toFormValues(preferences: Preferences) {
  return { ...preferences, defaultWordLanguage: preferences.defaultWordLanguage ?? '' };
}

/** Edits the preferences that follow the signed-in user between browsers. */
export function PreferencesForm({ user }: { readonly user: User }): ReactNode {
  const save = useUpdatePreferences(user.id);
  const form = useForm({
    defaultValues: toFormValues(user.preferences),
    validators: { onSubmit: settingsSchema },
    onSubmit: async ({ value, formApi }) => {
      const language = value.defaultWordLanguage.trim() || null;
      const previous = user.preferences;
      const changes = {
        ...(value.showDictionarySources === previous.showDictionarySources
          ? {}
          : { showDictionarySources: value.showDictionarySources }),
        ...(value.theme === previous.theme ? {} : { theme: value.theme }),
        ...(language === previous.defaultWordLanguage ? {} : { defaultWordLanguage: language }),
        ...(value.showReviewContextBeforeAnswer === previous.showReviewContextBeforeAnswer
          ? {}
          : { showReviewContextBeforeAnswer: value.showReviewContextBeforeAnswer }),
      };
      if (Object.keys(changes).length > 0) {
        const updated = await save.mutateAsync(changes);
        formApi.reset(toFormValues(updated.preferences));
      }
    },
  });

  return (
    <form
      aria-label="Interface settings"
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save.reset();
        void form.handleSubmit().catch(() => undefined);
      }}
    >
      <fieldset className={styles.fields} disabled={save.isPending}>
        <form.Field name="showDictionarySources">
          {(field) => (
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.checked);
                }}
              />
              Show dictionary sources
            </label>
          )}
        </form.Field>
        <form.Field name="theme">
          {(field) => (
            <SelectField
              label="Theme"
              name={field.name}
              value={field.state.value}
              options={[
                { value: 'system', label: 'System' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
              onChange={(value) => {
                field.handleChange(theme.parse(value));
              }}
            />
          )}
        </form.Field>
        <form.Field name="defaultWordLanguage">
          {(field) => (
            <TextField
              label="Default word language"
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              error={field.state.meta.errors[0]?.message}
              placeholder="Last used language"
              description="Use a code such as de or pt-BR. Leave blank to use the last language added in this browser."
            />
          )}
        </form.Field>
        <form.Field name="showReviewContextBeforeAnswer">
          {(field) => (
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.checked);
                }}
              />
              Show context before the answer
            </label>
          )}
        </form.Field>
      </fieldset>
      {save.isError && (
        <p role="alert" className={styles.error}>
          {getErrorMessage(save.error)}
        </p>
      )}
      <form.Subscribe selector={(state) => [state.isDirty, state.isSubmitting] as const}>
        {([isDirty, isSubmitting]) => (
          <div className={styles.actions}>
            <Button type="submit" disabled={!isDirty || isSubmitting || save.isPending}>
              {isSubmitting ? 'Saving…' : 'Save settings'}
            </Button>
            <span role="status">{save.isSuccess && !isDirty ? 'Settings saved.' : ''}</span>
          </div>
        )}
      </form.Subscribe>
    </form>
  );
}
