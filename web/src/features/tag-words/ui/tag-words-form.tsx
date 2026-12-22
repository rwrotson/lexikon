import { useForm } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef } from 'react';

import { formatCount, splitTags, useWordRepository, wordQueries } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, ComboboxField, useToast } from '@/shared/ui';

import styles from './tag-words-form.module.css';
import { tagWordsSchema } from '../model/schema';
import { suggestTags } from '../model/suggest';
import { useTagWords } from '../model/use-tag-words';

const toOption = (value: string) => ({ value, label: value });

/** Form that adds comma-separated tags to the chosen words, suggesting the existing ones. */
export function TagWordsForm({
  ids,
  onDone,
  onCancel,
}: {
  readonly ids: readonly string[];
  readonly onDone: () => void;
  readonly onCancel: () => void;
}): ReactNode {
  const overview = useQuery(wordQueries.overview(useWordRepository()));
  const tags = overview.data?.tags.map(({ tag }) => tag) ?? [];
  const tagWords = useTagWords();
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  useEffect(() => {
    root.current?.querySelector('input')?.focus();
  }, []);

  const form = useForm({
    defaultValues: { tags: '' },
    validators: { onSubmit: tagWordsSchema },
    onSubmit: async ({ value }) => {
      try {
        await tagWords.mutateAsync({ ids, tags: splitTags(value.tags) });
      } catch (error) {
        toast.show({
          title: 'Could not add the tags',
          description: getErrorMessage(error),
          type: 'error',
        });
        return;
      }
      toast.show({ title: `Tagged ${formatCount(ids.length, 'word')}`, type: 'success' });
      onDone();
    },
  });

  return (
    <form
      ref={root}
      aria-label="Add tags"
      noValidate
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="tags">
        {(field) => (
          <ComboboxField
            label="Tags"
            name={field.name}
            value={field.state.value}
            options={tags.map(toOption)}
            search={(query) => suggestTags(tags, query).map(toOption)}
            resolve={(text) => text}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
            placeholder="travel, verbs"
            // The form sits at the bottom of the screen with its buttons under the field.
            side="top"
          />
        )}
      </form.Field>
      <div className={styles.actions}>
        <Button type="submit" disabled={tagWords.isPending}>
          {tagWords.isPending ? 'Adding…' : 'Add tags'}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
