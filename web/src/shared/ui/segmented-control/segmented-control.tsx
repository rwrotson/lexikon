import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { type ReactNode, useId } from 'react';

import styles from './segmented-control.module.css';

/** One choice of a `SegmentedControl`. */
export interface SegmentedOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly disabled?: boolean | undefined;
}

export interface SegmentedControlProps<Value extends string> {
  readonly label: string;
  /** Keeps the label for assistive technology only. */
  readonly hideLabel?: boolean;
  readonly value: Value;
  readonly options: readonly SegmentedOption<Value>[];
  readonly onChange: (value: Value) => void;
}

/** Radio group drawn as a row of pills, for a few short choices. */
export function SegmentedControl<Value extends string>({
  label,
  hideLabel = false,
  value,
  options,
  onChange,
}: SegmentedControlProps<Value>): ReactNode {
  const id = useId();
  return (
    <div className={styles.root}>
      <span id={id} className={styles.label} data-hidden={hideLabel || undefined}>
        {label}
      </span>
      <RadioGroup
        aria-labelledby={id}
        className={styles.group}
        value={value}
        onValueChange={(next) => {
          onChange(next);
        }}
      >
        {options.map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            disabled={option.disabled ?? false}
            className={styles.option}
          >
            {option.label}
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}
