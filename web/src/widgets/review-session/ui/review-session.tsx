import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';

import {
  type ExerciseChoice,
  languageName,
  useWordRepository,
  type Word,
  type WordFilter,
} from '@/entities/word';
import { getErrorMessage } from '@/shared/api';

import { SessionView } from './session-view';
import { StartScreen } from './start-screen';
import { createWordPlayer, loadVoices } from '../lib/speech';
import type { SessionCard } from '../model/session';
import { useSetupStore } from '../model/setup-store';
import { prepareCards, type SessionSource } from '../model/start-session';

/** Choices of the start screen that belong in the URL. */
export interface ReviewSetup {
  readonly language?: string | undefined;
  readonly exercise?: ExerciseChoice | undefined;
}

export interface ReviewSessionProps extends ReviewSetup {
  /** Reviews these words instead of the queue. */
  readonly ids?: readonly string[] | undefined;
  /** Reviews the most difficult words instead of the queue. */
  readonly difficult?: boolean | undefined;
  readonly onSetupChange: (setup: ReviewSetup) => void;
  /** Renders a word as a link to its page. */
  readonly renderWordLink: (word: Word) => ReactNode;
  readonly showSources?: boolean | undefined;
  readonly showContextBeforeAnswer?: boolean | undefined;
}

interface StartedSession {
  readonly id: number;
  readonly language: string | undefined;
  readonly cards: readonly SessionCard[];
}

/** Filter of a session over chosen words, or `null` for the regular review queue. */
function selectionFilter({
  ids = [],
  difficult = false,
  language,
}: Pick<ReviewSessionProps, 'ids' | 'difficult' | 'language'>): WordFilter | null {
  if (ids.length === 0 && !difficult) {
    return null;
  }
  return {
    language,
    ...(ids.length > 0 ? { ids } : {}),
    ...(difficult ? { difficult, sort: 'difficulty' } : {}),
  };
}

/** Why the last attempt to start a session did not open one. */
function startProblem({
  error,
  data,
}: {
  readonly error: Error | null;
  readonly data: readonly SessionCard[] | undefined;
}): string | undefined {
  if (error !== null) {
    return getErrorMessage(error);
  }
  return data?.length === 0 ? 'No words were found for this session.' : undefined;
}

/** A review from choosing the words and the exercise to the results. */
export function ReviewSession({
  language,
  exercise,
  ids,
  difficult,
  onSetupChange,
  renderWordLink,
  showSources = true,
  showContextBeforeAnswer = true,
}: ReviewSessionProps): ReactNode {
  const repository = useWordRepository();
  const stored = useSetupStore();
  const choice = exercise ?? stored.exercise;
  const selection = selectionFilter({ ids, difficult, language });
  const [player] = useState(createWordPlayer);
  const [session, setSession] = useState<StartedSession | null>(null);
  const start = useMutation({
    mutationFn: (source: SessionSource) => prepareCards(repository, source, choice),
    onSuccess: (cards) => {
      if (cards.length > 0) {
        setSession((previous) => ({ id: (previous?.id ?? 0) + 1, language, cards }));
      }
    },
  });

  // Ready by the time the session starts.
  useEffect(() => {
    void loadVoices();
  }, []);

  const title = language === undefined ? 'Review' : `Review · ${languageName(language)}`;
  const problem = startProblem(start);
  const begin = (source: SessionSource): void => {
    player.unlock();
    start.mutate(source);
  };
  // Following a link to another language leaves the running session.
  if (session !== null && session.language === language) {
    return (
      <SessionView
        key={session.id}
        title={title}
        language={language}
        cards={session.cards}
        player={player}
        showSources={showSources}
        showContextBeforeAnswer={showContextBeforeAnswer}
        renderWordLink={renderWordLink}
        isStarting={start.isPending}
        problem={problem}
        onMoreNewWords={
          selection === null
            ? () => {
                begin({ kind: 'new', language });
              }
            : undefined
        }
        onLeave={() => {
          start.reset();
          setSession(null);
        }}
      />
    );
  }
  return (
    <StartScreen
      title={title}
      language={language}
      exercise={choice}
      size={stored.size}
      selection={selection}
      isStarting={start.isPending}
      problem={problem}
      onLanguageChange={(next) => {
        start.reset();
        onSetupChange({ language: next, exercise });
      }}
      onExerciseChange={(next) => {
        stored.setExercise(next);
        onSetupChange({ language, exercise: next });
      }}
      onSizeChange={stored.setSize}
      onStart={() => {
        stored.setExercise(choice);
        begin(
          selection === null
            ? { kind: 'queue', language, size: stored.size }
            : { kind: 'selection', filter: selection },
        );
      }}
    />
  );
}
