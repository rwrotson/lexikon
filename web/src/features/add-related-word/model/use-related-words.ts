import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import {
  DuplicateWordError,
  useWordRepository,
  wordKeys,
  wordQueries,
  WordNotFoundError,
  type WordRepository,
} from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { useToast } from '@/shared/ui';

/** The related terms of one word: which are saved, and how to add the others. */
export interface RelatedWords {
  /** Id of the saved word for a term. */
  readonly idOf: (text: string) => string | undefined;
  readonly isAdding: (text: string) => boolean;
  /** Saves a term with its dictionary entry and a translation; offers to undo. */
  readonly add: (text: string) => void;
}

/** The entry of a term and the form to save; a failed lookup leaves the term without one. */
async function lookUp(
  repository: WordRepository,
  term: string,
  language: string,
  nativeLanguage: string,
) {
  const entry = await repository
    .lookupEntry(term, language, undefined, nativeLanguage === '' ? undefined : nativeLanguage)
    .catch(() => null);
  const lemma = entry?.lemma?.trim() ?? '';
  return { entry, text: lemma === '' ? term : lemma };
}

/**
 * Saves a term as a word, or finds the saved one. Like the add form, it saves the dictionary form
 * of an inflected term with the looked-up entry.
 */
async function saveTerm(
  repository: WordRepository,
  term: string,
  language: string,
  nativeLanguage: string,
) {
  const { entry, text } = await lookUp(repository, term, language, nativeLanguage);
  const translation = await repository.suggestTranslation({
    text,
    sourceLanguage: language,
    targetLanguage: nativeLanguage,
    context: null,
  });
  try {
    const word = await repository.create({
      text,
      language,
      translation,
      context: null,
      sourceUrl: null,
      entry,
    });
    return { id: word.id, text: word.text, created: true };
  } catch (error) {
    if (error instanceof DuplicateWordError) {
      const id = (await repository.match(language, [text])).get(text);
      if (id !== undefined) {
        return { id, text, created: false };
      }
    }
    throw error;
  }
}

/** Matches the terms against the dictionary and adds missing ones in the language of the word. */
export function useRelatedWords({
  language,
  nativeLanguage,
  texts,
}: {
  readonly language: string;
  readonly nativeLanguage: string;
  readonly texts: readonly string[];
}): RelatedWords {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  const toast = useToast();
  const matches = useQuery({
    ...wordQueries.match(repository, language, texts),
    enabled: texts.length > 0,
  });
  // Saved here: a term may be stored under its dictionary form, which matching cannot find.
  const [added, setAdded] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [adding, setAdding] = useState<ReadonlySet<string>>(() => new Set());
  const running = useRef(new Set<string>());

  const remember = (text: string, id: string): void => {
    setAdded((current) => new Map(current).set(text, id));
    queryClient.setQueryData(wordQueries.match(repository, language, texts).queryKey, (current) =>
      new Map(current).set(text, id),
    );
  };

  const forget = (text: string): void => {
    setAdded((current) => {
      const next = new Map(current);
      next.delete(text);
      return next;
    });
    queryClient.setQueryData(wordQueries.match(repository, language, texts).queryKey, (current) => {
      const next = new Map(current);
      next.delete(text);
      return next;
    });
  };

  const undo = async (text: string, id: string): Promise<void> => {
    try {
      await repository.remove(id);
    } catch (error) {
      if (!(error instanceof WordNotFoundError)) {
        toast.show({
          title: 'Could not undo',
          description: getErrorMessage(error),
          type: 'error',
        });
        return;
      }
    }
    forget(text);
    queryClient.removeQueries({ queryKey: wordKeys.detail(id) });
    await queryClient.invalidateQueries({ queryKey: wordKeys.all });
  };

  const save = useMutation({
    mutationFn: (term: string) => saveTerm(repository, term, language, nativeLanguage),
    onSuccess: ({ id, text, created }, term) => {
      remember(term, id);
      toast.show(
        created
          ? {
              title: `Added “${text}”`,
              type: 'success',
              action: { label: 'Undo', onClick: () => void undo(term, id) },
            }
          : { title: `“${text}” is already in your words`, type: 'success' },
      );
      return queryClient.invalidateQueries({ queryKey: wordKeys.all });
    },
    onError: (error, term) => {
      toast.show({
        title: `Could not add “${term}”`,
        description: getErrorMessage(error),
        type: 'error',
      });
    },
    onSettled: (_result, _error, term) => {
      running.current.delete(term);
      setAdding(new Set(running.current));
    },
  });

  return {
    idOf: (text) => added.get(text) ?? matches.data?.get(text),
    isAdding: (text) => adding.has(text),
    add: (text) => {
      if (!running.current.has(text)) {
        running.current.add(text);
        setAdding(new Set(running.current));
        save.mutate(text);
      }
    },
  };
}
