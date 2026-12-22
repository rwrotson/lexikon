import { Field } from '@base-ui/react/field';
import type { ReactNode } from 'react';

import { FieldHelp } from '../field-help';
import styles from './text-field.module.css';

export interface TextFieldProps {
  readonly label: string;
  /** Keeps the label for assistive technology only. */
  readonly hideLabel?: boolean;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: () => void;
  /** Validation message; the field is marked invalid while it is set. */
  readonly error?: string | undefined;
  readonly description?: string;
  readonly help?: string;
  readonly placeholder?: string;
  readonly type?: 'text' | 'email' | 'password' | 'search' | 'url';
  readonly autoComplete?: string;
  readonly disabled?: boolean;
}

/** Labelled single-line text input with description and validation message. */
export function TextField({
  label,
  hideLabel = false,
  name,
  value,
  onChange,
  onBlur,
  error,
  description,
  help,
  placeholder,
  type = 'text',
  autoComplete,
  disabled = false,
}: TextFieldProps): ReactNode {
  return (
    <Field.Root
      name={name}
      invalid={error !== undefined}
      disabled={disabled}
      className={styles.field}
    >
      {help === undefined ? (
        <Field.Label className={styles.label} data-hidden={hideLabel || undefined}>
          {label}
        </Field.Label>
      ) : (
        <FieldHelp label={label} description={help} labelClassName={styles.label} />
      )}
      <Field.Control
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onValueChange={(next) => {
          onChange(next);
        }}
        onBlur={onBlur}
        className={styles.control}
      />
      {description !== undefined && (
        <Field.Description className={styles.description}>{description}</Field.Description>
      )}
      <Field.Error match={error !== undefined} className={styles.error}>
        {error}
      </Field.Error>
    </Field.Root>
  );
}
