import { type ReactNode, useId } from 'react';

import { type LanguageOverview, languageName, languageTone } from '@/entities/word';

import styles from './language-picker.module.css';

/** Chips with the user's languages and the number of words waiting in each. */
export function LanguagePicker({
  languages,
  value,
  onChange,
}: {
  readonly languages: readonly LanguageOverview[];
  readonly value: string | undefined;
  readonly onChange: (language: string | undefined) => void;
}): ReactNode {
  const name = useId();
  const chips = languages.map(({ language, due, new: fresh }) => ({
    language,
    waiting: due + fresh,
  }));
  if (value !== undefined && !chips.some(({ language }) => language === value)) {
    chips.push({ language: value, waiting: 0 });
  }
  return (
    <fieldset className={styles.picker}>
      <legend className={styles.legend}>Language</legend>
      <label className={styles.chip}>
        <input
          type="radio"
          name={name}
          checked={value === undefined}
          onChange={() => {
            onChange(undefined);
          }}
        />
        All languages
      </label>
      {chips.map(({ language, waiting }) => (
        <label key={language} className={styles.chip} data-tone={languageTone(language)}>
          <input
            type="radio"
            name={name}
            checked={value === language}
            onChange={() => {
              onChange(language);
            }}
          />
          {languageName(language)}
          {waiting > 0 && <span className={styles.waiting}> {waiting}</span>}
        </label>
      ))}
    </fieldset>
  );
}
