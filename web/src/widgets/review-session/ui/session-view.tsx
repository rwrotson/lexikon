import type { ReactNode } from 'react';

import { DictionaryEntryView, type Word } from '@/entities/word';
import { useShortcuts, isTextEntry } from '@/shared/lib/keyboard';
import { Button } from '@/shared/ui';

import { FinishScreen } from './finish-screen';
import { Flashcard } from './flashcard';
import styles from './session-view.module.css';
import { TypedCard } from './typed-card';
import type { WordPlayer } from '../lib/speech';
import { completedCount, type SessionCard } from '../model/session';
import { useSession } from '../model/use-session';

export interface SessionViewProps {
  readonly title: string;
  readonly language: string | undefined;
  readonly cards: readonly SessionCard[];
  readonly player: WordPlayer;
  readonly showSources: boolean;
  readonly showContextBeforeAnswer: boolean;
  readonly renderWordLink: (word: Word) => ReactNode;
  readonly isStarting: boolean;
  /** Why another session could not start. */
  readonly problem: string | undefined;
  /** Starts a session of new words; missing when the session is not from the queue. */
  readonly onMoreNewWords: (() => void) | undefined;
  readonly onLeave: () => void;
}

function CurrentCard({
  card,
  session: { state, isPending, ...session },
  player,
  showSources,
  showContextBeforeAnswer,
}: Pick<SessionViewProps, 'player' | 'showSources' | 'showContextBeforeAnswer'> & {
  readonly card: SessionCard;
  readonly session: ReturnType<typeof useSession>;
}): ReactNode {
  const entry = state.attempt === null ? null : card.word.entry;
  const shared = {
    card,
    attempt: state.attempt,
    isPending,
    onShowAnswer: session.showAnswer,
    onGrade: session.grade,
  };
  return (
    <div className={styles.layout} data-entry={entry !== null || undefined}>
      {card.exercise === 'flashcard' ? (
        <Flashcard
          {...shared}
          key={`${String(state.step)}-flashcard`}
          showContextBeforeAnswer={showContextBeforeAnswer}
        />
      ) : (
        <TypedCard
          {...shared}
          key={state.step}
          exercise={card.exercise}
          player={player}
          onTurnIntoFlashcard={session.turnIntoFlashcard}
        />
      )}
      {entry !== null && (
        <aside className={styles.entry} aria-label="Dictionary entry">
          <DictionaryEntryView entry={entry} showSources={showSources} />
        </aside>
      )}
    </div>
  );
}

/** A running session: progress, the current card, undo, and the results at the end. */
export function SessionView({
  title,
  language,
  cards,
  player,
  showSources,
  showContextBeforeAnswer,
  renderWordLink,
  isStarting,
  problem,
  onMoreNewWords,
  onLeave,
}: SessionViewProps): ReactNode {
  const session = useSession(cards);
  const { state, isPending } = session;
  const card = state.queue[0];
  const completed = completedCount(state);

  useShortcuts((event) => {
    // The physical key, so the shortcut also works in a Cyrillic layout.
    const isUndo = event.code === 'KeyU' || event.key.toLowerCase() === 'u';
    if (isUndo && !isStarting && !isTextEntry(event.target)) {
      session.undo();
    }
  });

  const undoButton = state.undoable !== null && (
    <Button
      variant="secondary"
      disabled={isPending || isStarting}
      aria-keyshortcuts="U"
      onClick={session.undo}
    >
      Undo <kbd className={styles.key}>U</kbd>
    </Button>
  );

  return (
    <section className={styles.session} aria-label="Review session">
      <p role="status" className={styles.announcement}>
        {session.announcement}
      </p>
      {card === undefined ? (
        <FinishScreen
          title={title}
          language={language}
          answers={state.answers}
          renderWordLink={renderWordLink}
          isStarting={isStarting}
          problem={problem}
          onMoreNewWords={onMoreNewWords}
          onLeave={onLeave}
          undoButton={undoButton}
        />
      ) : (
        <>
          <header className={styles.header}>
            <h1 className={styles.title}>{title}</h1>
            <div className={styles.progress}>
              <progress
                className={styles.bar}
                max={state.total}
                value={completed}
                aria-label="Session progress"
              />
              <p>
                {completed} of {state.total} done
              </p>
            </div>
            {undoButton}
          </header>
          <CurrentCard
            card={card}
            session={session}
            player={player}
            showSources={showSources}
            showContextBeforeAnswer={showContextBeforeAnswer}
          />
        </>
      )}
    </section>
  );
}
