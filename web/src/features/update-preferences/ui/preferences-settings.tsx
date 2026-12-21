import { type ReactNode, useId, useState } from 'react';

import { THEME_OPTIONS, type User } from '@/entities/session';
import { LANGUAGE_PATTERN, LanguageField, useOwnLanguages } from '@/entities/word';
import { SegmentedControl, Switch } from '@/shared/ui';

import styles from './preferences-settings.module.css';
import { useUpdatePreferences } from '../model/use-update-preferences';

function Section({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}): ReactNode {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id} className={styles.title}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Settings that follow the signed-in user between browsers; each change is saved at once. */
export function PreferencesSettings({ user }: { readonly user: User }): ReactNode {
  const { preferences } = user;
  const { save, status } = useUpdatePreferences(user.id);
  const ownLanguages = useOwnLanguages();
  // Text that is not a language code stays in the field with a message and is not saved.
  const [invalidLanguage, setInvalidLanguage] = useState<string>();

  return (
    <div className={styles.root}>
      <Section title="Appearance">
        <SegmentedControl
          label="Theme"
          value={preferences.theme}
          options={THEME_OPTIONS}
          onChange={(theme) => {
            save({ theme });
          }}
        />
      </Section>
      <Section title="Review">
        <Switch
          label="Show context before the answer"
          checked={preferences.showReviewContextBeforeAnswer}
          onChange={(showReviewContextBeforeAnswer) => {
            save({ showReviewContextBeforeAnswer });
          }}
        />
      </Section>
      <Section title="Dictionary">
        <Switch
          label="Show dictionary sources"
          checked={preferences.showDictionarySources}
          onChange={(showDictionarySources) => {
            save({ showDictionarySources });
          }}
        />
        <LanguageField
          label="Default word language"
          name="defaultWordLanguage"
          value={invalidLanguage ?? preferences.defaultWordLanguage ?? ''}
          ownLanguages={ownLanguages}
          emptyLabel="Last used language"
          description="Preselected when you add a word."
          error={
            invalidLanguage === undefined
              ? undefined
              : 'Choose a language or enter a code such as pt-BR'
          }
          onChange={(code) => {
            const valid = code === '' || LANGUAGE_PATTERN.test(code);
            setInvalidLanguage(valid ? undefined : code);
            if (valid) {
              save({ defaultWordLanguage: code === '' ? null : code });
            }
          }}
        />
      </Section>
      <p role="status" className={styles.status}>
        {status === 'pending' && 'Saving…'}
        {status === 'success' && 'Settings saved.'}
      </p>
    </div>
  );
}
