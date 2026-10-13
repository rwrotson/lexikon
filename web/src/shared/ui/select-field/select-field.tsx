import { Field } from '@base-ui/react/field';
import type { ReactNode } from 'react';

import styles from './select-field.module.css';

/** One choice of a `SelectField`. */
export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export interface SelectFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly onChange: (value: string) => void;
}

/** Labelled native select, which keeps platform keyboard and screen reader behavior. */
export function SelectField({
  label,
  name,
  value,
  options,
  onChange,
}: SelectFieldProps): ReactNode {
  return (
    <Field.Root name={name} className={styles.field}>
      <Field.Label className={styles.label}>{label}</Field.Label>
      <Field.Control
        render={
          <select>
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        }
        value={value}
        onValueChange={(next) => {
          onChange(next);
        }}
        className={styles.control}
      />
    </Field.Root>
  );
}
