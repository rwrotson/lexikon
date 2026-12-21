import { Field } from '@base-ui/react/field';
import type { ReactNode } from 'react';

import { FieldHelp } from '../field-help';
import styles from './text-area-field.module.css';

export interface TextAreaFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: () => void;
  /** Validation message; the field is marked invalid while it is set. */
  readonly error?: string | undefined;
  readonly description?: string;
  readonly help?: string;
  readonly placeholder?: string;
  readonly rows?: number;
  readonly disabled?: boolean;
}

/** Labelled multi-line text input with description and validation message. */
export function TextAreaField({
  label,
  name,
  value,
  onChange,
  onBlur,
  error,
  description,
  help,
  placeholder,
  rows = 3,
  disabled = false,
}: TextAreaFieldProps): ReactNode {
  return (
    <Field.Root
      name={name}
      invalid={error !== undefined}
      disabled={disabled}
      className={styles.field}
    >
      {help === undefined ? (
        <Field.Label className={styles.label}>{label}</Field.Label>
      ) : (
        <FieldHelp label={label} description={help} labelClassName={styles.label} />
      )}
      <Field.Control
        render={<textarea rows={rows} />}
        value={value}
        placeholder={placeholder}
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
