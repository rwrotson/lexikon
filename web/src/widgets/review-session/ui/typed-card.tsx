import { type ReactNode, type SubmitEvent, useEffect, useId, useRef, useState } from 'react';

import { type Exercise, type Grade, languageName, type Word } from '@/entities/word';
import { Button } from '@/shared/ui';

import { AnswerResult } from './answer-result';
import { Answer, CardFrame, Headword, SavedContext } from './card-parts';
import styles from './card.module.css';
import { PlayButton } from './play-button';
import { compareAnswer } from '../lib/answer';
import { clozeParts, createRevealTest, translationHint } from '../lib/cloze';
import { recordingUrl, type WordPlayer } from '../lib/speech';
import type { Attempt, SessionCard } from '../model/session';

type TypedExercise = Exclude<Exercise, 'flashcard'>;

function TypingPrompt({ word }: { readonly word: Word }): ReactNode {
  const reveals = createRevealTest(word);
  const hint = [word.entry?.lexemes[0]?.partOfSpeech, word.entry?.grammar?.gender]
    .filter((part) => typeof part === 'string' && part !== '' && !reveals(part))
    .join(', ');
  return (
    <div className={styles.prompt}>
      <h2 className={styles.question}>{translationHint(word)}</h2>
      {hint !== '' && <p className={styles.grammar}>{hint}</p>}
    </div>
  );
}

function ClozePrompt({ word }: { readonly word: Word }): ReactNode {
  return (
    <div className={styles.prompt}>
      <h2 className={styles.sentence} lang={word.language}>
        {clozeParts(word).map(({ kind, text, start }) =>
          kind === 'text' ? (
            <span key={start}>{text}</span>
          ) : (
            <span key={start} className={styles[kind]}>
              <span className={styles.spoken} lang="en">
                {kind === 'gap' ? 'blank' : 'hidden'}
              </span>
            </span>
          ),
        )}
      </h2>
      <p className={styles.clue}>{translationHint(word)}</p>
    </div>
  );
}

function ListeningPrompt({
  word,
  player,
  onGiveUp,
}: {
  readonly word: Word;
  readonly player: WordPlayer;
  readonly onGiveUp: () => void;
}): ReactNode {
  return (
    <div className={styles.prompt}>
      <h2 className={styles.spoken}>Type what you hear</h2>
      <PlayButton word={word} player={player} size="large" autoPlay onGiveUp={onGiveUp} />
    </div>
  );
}

function AnswerForm({
  word,
  onSubmit,
}: {
  readonly word: Word;
  readonly onSubmit: (typed: string) => void;
}): ReactNode {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');

  useEffect(() => {
    input.current?.focus();
  }, []);

  return (
    <form
      className={styles.form}
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        onSubmit(typed);
      }}
    >
      <label htmlFor={id} className={styles.inputLabel}>
        Type the word in {languageName(word.language)}
      </label>
      <input
        ref={input}
        id={id}
        className={styles.input}
        lang={word.language}
        value={typed}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        onChange={(event) => {
          setTyped(event.currentTarget.value);
        }}
      />
      <Button type="submit">
        {typed.trim() === '' ? 'I don’t know' : 'Check'} <kbd className={styles.key}>Enter</kbd>
      </Button>
    </form>
  );
}

const PROMPTS: Record<TypedExercise, (props: Parameters<typeof ListeningPrompt>[0]) => ReactNode> =
  {
    typing: TypingPrompt,
    cloze: ClozePrompt,
    listening: ListeningPrompt,
  };

/** Asks to type the word from its translation, its sentence, or its sound. */
export function TypedCard({
  card,
  exercise,
  attempt,
  player,
  isPending,
  onShowAnswer,
  onGrade,
  onTurnIntoFlashcard,
}: {
  readonly card: SessionCard;
  readonly exercise: TypedExercise;
  readonly attempt: Attempt | null;
  readonly player: WordPlayer;
  readonly isPending: boolean;
  readonly onShowAnswer: (attempt: Attempt) => void;
  readonly onGrade: (grade: Grade) => void;
  readonly onTurnIntoFlashcard: () => void;
}): ReactNode {
  const { word } = card;

  if (attempt === null) {
    const Prompt = PROMPTS[exercise];
    return (
      <CardFrame card={card}>
        <Prompt word={word} player={player} onGiveUp={onTurnIntoFlashcard} />
        <AnswerForm
          word={word}
          onSubmit={(typed) => {
            onShowAnswer({ typed, result: compareAnswer(word.text, typed) });
          }}
        />
      </CardFrame>
    );
  }
  return (
    <CardFrame card={card}>
      <AnswerResult word={word} attempt={attempt} />
      <Headword word={word} />
      {exercise === 'listening' && recordingUrl(word) === null && (
        <PlayButton word={word} player={player} size="small" />
      )}
      <SavedContext word={word} />
      <Answer card={card} attempt={attempt} isPending={isPending} onGrade={onGrade} />
    </CardFrame>
  );
}
