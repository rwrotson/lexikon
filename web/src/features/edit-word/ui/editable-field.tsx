import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import { DuplicateWordError, type WordChanges } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, TextAreaField, TextField } from '@/shared/ui';

import { useEditScope } from './edit-scope';
import styles from './editable-field.module.css';
import { afterPointer } from '../model/after-pointer';
import { useEditWord } from '../model/use-edit-word';

/** Enter saves a single line; a multi-line text needs ⌘ or Ctrl with it. */
function isSaveKey(event: KeyboardEvent, multiline: boolean): boolean {
  if (event.key !== 'Enter') {
    return false;
  }
  return multiline ? event.metaKey || event.ctrlKey : event.target instanceof HTMLInputElement;
}

/** The part of a Zod schema that checks a typed value. */
interface Schema {
  safeParse(value: string): {
    readonly success: boolean;
    readonly error?: { readonly issues: readonly { readonly message: string }[] } | undefined;
  };
}

export interface EditableFieldProps {
  /** Identifies the field within its word. */
  readonly name: string;
  readonly label: string;
  /** Current text as it is typed; empty means the field has no value. */
  readonly value: string;
  readonly schema: Schema;
  /** Turns the typed text into the change to save. */
  readonly toChanges: (text: string) => WordChanges;
  readonly multiline?: boolean;
  readonly type?: 'text' | 'url';
  readonly hint?: string;
  /** Text of the button that fills an empty field. */
  readonly addLabel?: string;
  /** Key that opens the field, shown on its trigger. */
  readonly shortcut?: string;
  /** Keeps the value on screen while it is edited, for headings. */
  readonly keepValue?: boolean;
  /** The value as it reads. */
  readonly children: ReactNode;
}

function Editor({
  name,
  label,
  value,
  schema,
  toChanges,
  multiline = false,
  type = 'text',
  hint,
}: Omit<EditableFieldProps, 'children'>): ReactNode {
  const scope = useEditScope();
  const editWord = useEditWord(scope.wordId);
  const [start] = useState(value);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string>();
  const root = useRef<HTMLDivElement>(null);
  const saving = useRef<Promise<boolean> | null>(null);
  // Set once the field is saved or discarded, so that a late blur does nothing.
  const done = useRef(false);

  const input = (): HTMLElement | null => root.current?.querySelector('input, textarea') ?? null;
  const holdsFocus = (): boolean => root.current?.contains(document.activeElement) === true;

  const close = (refocus: boolean): void => {
    done.current = true;
    // Focus that already moved somewhere else stays there.
    scope.close(name, refocus && (holdsFocus() || document.activeElement === document.body));
  };

  const commit = (refocus: boolean): Promise<boolean> => {
    if (done.current) {
      return Promise.resolve(true);
    }
    if (saving.current) {
      return saving.current;
    }
    if (draft === start) {
      close(refocus);
      return Promise.resolve(true);
    }
    const parsed = schema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error?.issues[0]?.message);
      return Promise.resolve(false);
    }
    setError(undefined);
    saving.current = editWord.mutateAsync(toChanges(draft)).then(
      () => {
        close(refocus);
        return true;
      },
      (failure: unknown) => {
        saving.current = null;
        setError(
          failure instanceof DuplicateWordError ? failure.message : getErrorMessage(failure),
        );
        return false;
      },
    );
    return saving.current;
  };

  useEffect(() => {
    const control = root.current?.querySelector<HTMLInputElement>('input, textarea');
    control?.focus();
    // URL inputs have no selection; elsewhere the caret goes to the end.
    if (control && control.type !== 'url') {
      control.setSelectionRange(control.value.length, control.value.length);
    }
  }, []);

  useEffect(() =>
    scope.register({
      isDirty: () => !done.current && draft !== start,
      commit: () => commit(false),
      focus: () => input()?.focus(),
    }),
  );

  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });

  const onBlur = (event: FocusEvent): void => {
    if (event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    afterPointer(() => {
      // Switching windows blurs the field but leaves it focused.
      if (!holdsFocus()) {
        void latest.current(false);
      }
    });
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!saving.current) {
        close(true);
      }
      return;
    }
    if (isSaveKey(event, multiline)) {
      event.preventDefault();
      void commit(true);
    }
  };

  const fieldProps = {
    label,
    name,
    value: draft,
    error,
    ...(hint === undefined ? {} : { description: hint }),
    onChange: (text: string) => {
      if (!saving.current) {
        setDraft(text);
        setError(undefined);
      }
    },
  };

  return (
    // The keys and focus of the controls inside are handled here.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- delegated events only
    <div ref={root} className={styles.editor} onBlur={onBlur} onKeyDown={onKeyDown}>
      {multiline ? (
        <TextAreaField {...fieldProps} rows={4} />
      ) : (
        <TextField {...fieldProps} type={type} />
      )}
      <div className={styles.actions}>
        {/* Keeping focus in the text stops the blur from saving before the click arrives. */}
        <Button
          disabled={editWord.isPending}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => void commit(true)}
        >
          {editWord.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button
          variant="secondary"
          disabled={editWord.isPending}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            close(true);
          }}
        >
          Cancel
        </Button>
        <span className={styles.keys}>
          {multiline ? '⌘ or Ctrl + Enter saves' : 'Enter saves'}, Esc cancels
        </span>
      </div>
    </div>
  );
}

function Trigger({
  name,
  label,
  value,
  addLabel,
  shortcut,
}: Pick<EditableFieldProps, 'name' | 'label' | 'value' | 'addLabel' | 'shortcut'>): ReactNode {
  const scope = useEditScope();
  const empty = value === '';
  return (
    <button
      type="button"
      ref={(element) => {
        scope.focusTrigger(name, element);
      }}
      className={empty ? styles.add : styles.edit}
      aria-label={empty ? undefined : `Edit ${label.toLowerCase()}`}
      aria-keyshortcuts={shortcut}
      onClick={() => void scope.open(name)}
    >
      {empty ? (
        <>
          <span aria-hidden="true">+</span> {addLabel ?? `Add ${label.toLowerCase()}`}
        </>
      ) : (
        <svg className={styles.icon} viewBox="0 0 16 16" aria-hidden="true">
          <path d="M11.5 1.5l3 3L5 14l-4 1 1-4z" />
        </svg>
      )}
      {shortcut !== undefined && (
        <kbd className={styles.key} aria-hidden="true">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

/** A value that reads as text and turns into a field, saved by Enter or by leaving it. */
export function EditableField(props: EditableFieldProps): ReactNode {
  const scope = useEditScope();
  const editing = scope.openName === props.name;
  return (
    <div className={styles.field} data-editing={editing || undefined}>
      {props.value !== '' && (props.keepValue === true || !editing) && (
        <div className={styles.value}>{props.children}</div>
      )}
      {editing ? <Editor {...props} /> : <Trigger {...props} />}
    </div>
  );
}
