import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';

import { WORD_LIMITS } from '@/entities/word';
import { DeleteWordsButton } from '@/features/delete-word';
import { TagWordsForm } from '@/features/tag-words';
import { Button } from '@/shared/ui';

import styles from './word-list.module.css';

function LimitNote({ id, count }: { readonly id: string; readonly count: number }): ReactNode {
  if (count <= WORD_LIMITS.filterIds) {
    return null;
  }
  return (
    <p id={id} className={styles.limit}>
      Train takes up to {WORD_LIMITS.filterIds} words.
      {count > WORD_LIMITS.bulk && ` Tag and delete take up to ${String(WORD_LIMITS.bulk)}.`}
    </p>
  );
}

/** Floating actions for the selected words. */
export function SelectionBar({
  ref,
  ids,
  renderTrain,
  onDeleted,
  onClear,
}: {
  readonly ref: Ref<HTMLDivElement>;
  readonly ids: readonly string[];
  readonly renderTrain: ((ids: readonly string[]) => ReactNode) | undefined;
  readonly onDeleted: (ids: readonly string[]) => void;
  readonly onClear: () => void;
}): ReactNode {
  const [tagging, setTagging] = useState(false);
  const limitId = useId();
  const tagButton = useRef<HTMLButtonElement>(null);
  // The form takes the place of the actions; closing it gives focus back to its button.
  const tagged = useRef(false);
  useEffect(() => {
    if (!tagging && tagged.current) {
      tagButton.current?.focus();
    }
    tagged.current = tagging;
  }, [tagging]);
  const tooManyToTrain = ids.length > WORD_LIMITS.filterIds;
  const tooManyToChange = ids.length > WORD_LIMITS.bulk;
  const disabled = (label: string): ReactNode => (
    <Button variant="secondary" disabled aria-describedby={limitId}>
      {label}
    </Button>
  );

  return (
    <div ref={ref} role="region" aria-label="Selection actions" className={styles.bar}>
      {tagging && !tooManyToChange ? (
        <TagWordsForm
          ids={ids}
          onDone={() => {
            setTagging(false);
          }}
          onCancel={() => {
            setTagging(false);
          }}
        />
      ) : (
        <div className={styles.barRow}>
          <strong>{ids.length} selected</strong>
          <div className={styles.actions}>
            {tooManyToChange ? (
              disabled('Tag')
            ) : (
              <Button
                ref={tagButton}
                variant="secondary"
                onClick={() => {
                  setTagging(true);
                }}
              >
                Tag
              </Button>
            )}
            {tooManyToTrain ? disabled('Train') : renderTrain?.(ids)}
            {tooManyToChange ? (
              disabled('Delete')
            ) : (
              <DeleteWordsButton ids={ids} onDeleted={onDeleted} />
            )}
            <Button variant="secondary" onClick={onClear}>
              Clear
            </Button>
          </div>
        </div>
      )}
      <LimitNote id={limitId} count={ids.length} />
    </div>
  );
}
