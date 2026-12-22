import { Autocomplete } from '@base-ui/react/autocomplete';
import { Field } from '@base-ui/react/field';
import { type ReactNode, useRef, useState } from 'react';

import { FieldHelp } from '../field-help';
import styles from './combobox-field.module.css';

/** One suggestion of a `ComboboxField`. */
export interface ComboboxOption {
  readonly value: string;
  readonly label: string;
  /** Secondary text beside the label, such as a code. */
  readonly hint?: string | undefined;
}

export interface ComboboxFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly options: readonly ComboboxOption[];
  /** Runs when a suggestion is chosen or typed text is confirmed with Enter or by leaving. */
  readonly onChange: (value: string) => void;
  /** Suggestions for the typed text; all `options` are shown before anything is typed. */
  readonly search: (query: string) => readonly ComboboxOption[];
  /** Turns typed text that was not chosen from the list into a value. */
  readonly resolve: (text: string) => string;
  /** Text shown for a value that is not among `options`. */
  readonly formatValue?: (value: string) => string;
  readonly onBlur?: () => void;
  readonly error?: string | undefined;
  readonly help?: string;
  readonly description?: string;
  readonly placeholder?: string;
  /** Where the suggestions open when there is room; below by default. */
  readonly side?: 'top' | 'bottom';
}

function displayText(
  value: string,
  options: readonly ComboboxOption[],
  format?: (value: string) => string,
): string {
  if (value === '') {
    return '';
  }
  return options.find((option) => option.value === value)?.label ?? format?.(value) ?? value;
}

function Suggestions({
  side,
  onChoose,
}: {
  readonly side: 'top' | 'bottom';
  readonly onChoose: (value: string) => void;
}): ReactNode {
  return (
    <Autocomplete.Portal>
      <Autocomplete.Positioner
        className={styles.positioner}
        side={side}
        sideOffset={4}
        collisionPadding={16}
        onMouseDown={(event) => {
          // Keeps focus in the input while the list is scrolled with the pointer.
          event.preventDefault();
        }}
      >
        {/* No `Autocomplete.Popup`: its focus manager hides the rest of the form from AT. */}
        <div className={styles.popup}>
          <Autocomplete.Empty>
            <div className={styles.empty}>No matches.</div>
          </Autocomplete.Empty>
          <Autocomplete.List className={styles.list}>
            {(option: ComboboxOption) => (
              <Autocomplete.Item
                key={option.value}
                value={option}
                className={styles.item}
                onClick={() => {
                  onChoose(option.value);
                }}
              >
                <span>{option.label}</span>
                {option.hint !== undefined && <span className={styles.hint}>{option.hint}</span>}
              </Autocomplete.Item>
            )}
          </Autocomplete.List>
        </div>
      </Autocomplete.Positioner>
    </Autocomplete.Portal>
  );
}

/** Labelled text input with a filtered list of suggestions that also accepts other text. */
export function ComboboxField({
  label,
  name,
  value,
  options,
  onChange,
  search,
  resolve,
  formatValue,
  onBlur,
  error,
  help,
  description,
  placeholder,
  side = 'bottom',
}: ComboboxFieldProps): ReactNode {
  // `null` while nothing is typed: the input then shows the current value.
  const [draft, setDraft] = useState<string | null>(null);
  // Read by handlers that run again before the next render, such as a blur after a choice.
  const pending = useRef<string | null>(null);
  const changeDraft = (next: string | null): void => {
    pending.current = next;
    setDraft(next);
  };
  const [open, setOpen] = useState(false);
  const shown = displayText(value, options, formatValue);

  const commit = (next: string): void => {
    changeDraft(null);
    if (next !== value) {
      onChange(next);
    }
  };
  const commitDraft = (): void => {
    if (pending.current !== null) {
      commit(resolve(pending.current));
    }
  };

  return (
    <Field.Root name={name} invalid={error !== undefined} className={styles.field}>
      {help === undefined ? (
        <Field.Label className={styles.label}>{label}</Field.Label>
      ) : (
        <FieldHelp label={label} description={help} labelClassName={styles.label} />
      )}
      <Autocomplete.Root
        items={draft === null ? options : search(draft)}
        mode="none"
        value={draft ?? shown}
        onValueChange={(text, details) => {
          // Other reasons rewrite the input on their own; only typing makes a draft.
          if (details.reason === 'input-change') {
            changeDraft(text);
          }
        }}
        open={open}
        onOpenChange={(next, details) => {
          setOpen(next);
          if (!next && details.reason === 'escape-key') {
            changeDraft(null);
          }
        }}
        autoHighlight
        openOnInputClick
      >
        <span className={styles.input}>
          <Autocomplete.Input
            className={styles.control}
            placeholder={placeholder}
            autoComplete="off"
            onFocus={(event) => {
              event.currentTarget.select();
            }}
            onKeyDown={(event) => {
              // The list itself chooses a highlighted suggestion. Otherwise the first Enter only
              // confirms typed text, without submitting the surrounding form.
              if (
                event.key === 'Enter' &&
                pending.current !== null &&
                !event.currentTarget.getAttribute('aria-activedescendant')
              ) {
                event.preventDefault();
                commitDraft();
              }
            }}
            onBlur={() => {
              commitDraft();
              onBlur?.();
            }}
          />
        </span>
        {/* Without `Autocomplete.Popup` nothing else unmounts the closed list. */}
        {open && <Suggestions side={side} onChoose={commit} />}
      </Autocomplete.Root>
      {description !== undefined && (
        <Field.Description className={styles.description}>{description}</Field.Description>
      )}
      <Field.Error match={error !== undefined} className={styles.error}>
        {error}
      </Field.Error>
    </Field.Root>
  );
}
