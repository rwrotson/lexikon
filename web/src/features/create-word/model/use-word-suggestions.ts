import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { sessionQueries, useSessionRepository } from '@/entities/session';
import { blankToNull, useWordRepository, wordFieldSchemas, wordQueries } from '@/entities/word';

const LOOKUP_DELAY_MS = 600;

function useSettledInput(input: string): boolean {
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timeout = setTimeout(() => {
      setSettled(input);
    }, LOOKUP_DELAY_MS);
    return () => {
      clearTimeout(timeout);
    };
  }, [input]);
  return settled === input;
}

function useDictionarySuggestion(
  userId: string,
  text: string,
  language: string,
  nativeLanguage: string,
  active: boolean,
) {
  const repository = useWordRepository();
  const settled = useSettledInput(JSON.stringify([text, language]));
  const valid = active && wordFieldSchemas.text.safeParse(text).success;
  const lookup = useQuery({
    ...wordQueries.dictionaryEntry(
      repository,
      userId,
      text,
      language,
      nativeLanguage === '' ? undefined : nativeLanguage,
    ),
    enabled: valid && settled,
  });
  return {
    entry: valid ? lookup.data : undefined,
    lookupPending: valid && (lookup.isPending || lookup.isFetching),
    lookupError: valid ? lookup.error : null,
    retryLookup: lookup.refetch,
  };
}

function useTranslationSuggestion(
  userId: string,
  text: string,
  language: string,
  targetLanguage: string,
  context: string,
  active: boolean,
) {
  const repository = useWordRepository();
  const settled = useSettledInput(JSON.stringify([text, language, context]));
  const query = useQuery({
    ...wordQueries.translation(repository, userId, {
      text,
      sourceLanguage: language,
      targetLanguage,
      context: blankToNull(context),
    }),
    enabled: active && settled,
  });
  return {
    suggestion: active ? query.data : undefined,
    translating: active && (query.isPending || query.isFetching),
    translationError: active ? query.error : null,
    retryTranslation: query.refetch,
  };
}

/** Looks up the typed form and translates the current word in its sentence. */
export function useWordSuggestions({
  lookupText,
  text,
  language,
  context,
  manualTranslation,
}: {
  readonly lookupText: string;
  readonly text: string;
  readonly language: string;
  readonly context: string;
  readonly manualTranslation: boolean;
}) {
  const { data: user } = useQuery(sessionQueries.current(useSessionRepository()));
  const { id = '', nativeLanguage = '' } = user ?? {};
  const active = Boolean(user) && wordFieldSchemas.language.safeParse(language).success;
  const validTranslation =
    !manualTranslation &&
    wordFieldSchemas.text.safeParse(text).success &&
    wordFieldSchemas.context.safeParse(context).success;

  return {
    ...useDictionarySuggestion(id, lookupText, language, nativeLanguage, active),
    ...useTranslationSuggestion(
      id,
      text,
      language,
      nativeLanguage,
      context,
      active && validTranslation,
    ),
  };
}
