import type { ReactNode } from 'react';

import { ComboboxField, type ComboboxOption } from '@/shared/ui';

import { languageName } from '../lib/format';
import {
  type LanguageChoice,
  languageChoices,
  resolveLanguage,
  searchLanguages,
} from '../lib/languages';
import { LANGUAGE_PATTERN } from '../model/word';

const toOption = ({ code, name }: LanguageChoice): ComboboxOption => ({
  value: code,
  label: name,
  hint: code,
});

/** Chooses a language by name or code and reports its code; other valid codes are accepted. */
export function LanguageField({
  label,
  name,
  value,
  onChange,
  onBlur,
  error,
  help,
  description,
  ownLanguages = [],
  emptyLabel,
}: {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (code: string) => void;
  readonly onBlur?: () => void;
  readonly error?: string | undefined;
  readonly help?: string;
  readonly description?: string;
  /** Listed first. */
  readonly ownLanguages?: readonly string[];
  /** Offers clearing the value under this name. */
  readonly emptyLabel?: string;
}): ReactNode {
  const choices = languageChoices(ownLanguages);
  const empty = emptyLabel === undefined ? [] : [{ value: '', label: emptyLabel }];

  const search = (query: string): readonly ComboboxOption[] => {
    const found = searchLanguages(choices, query).map(toOption);
    const code = query.trim();
    if (code === '') {
      return [...empty, ...found];
    }
    const listed = choices.some((choice) => choice.code.toLowerCase() === code.toLowerCase());
    return !listed && LANGUAGE_PATTERN.test(code)
      ? [...found, { value: code, label: `Use code “${code}”` }]
      : found;
  };

  return (
    <ComboboxField
      label={label}
      name={name}
      value={value}
      options={[...empty, ...choices.map(toOption)]}
      search={search}
      resolve={(text) => resolveLanguage(choices, text)}
      formatValue={languageName}
      onChange={onChange}
      error={error}
      {...(onBlur === undefined ? {} : { onBlur })}
      {...(help === undefined ? {} : { help })}
      {...(description === undefined ? {} : { description })}
      {...(emptyLabel === undefined ? {} : { placeholder: emptyLabel })}
    />
  );
}
