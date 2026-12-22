import { type ReactNode, useCallback, useEffect, useState } from 'react';

import type { Word } from '@/entities/word';
import { Button } from '@/shared/ui';

import styles from './play-button.module.css';
import type { WordPlayer } from '../lib/speech';

/** Plays the word; playback stops when the button leaves the page. */
export function PlayButton({
  word,
  player,
  size,
  autoPlay = false,
  onGiveUp,
}: {
  readonly word: Word;
  readonly player: WordPlayer;
  readonly size: 'large' | 'small';
  readonly autoPlay?: boolean;
  /** Offers another way to answer when playback fails. */
  readonly onGiveUp?: () => void;
}): ReactNode {
  const [hasFailed, setHasFailed] = useState(false);
  const play = useCallback(() => {
    player.play(word).then(
      () => {
        setHasFailed(false);
      },
      () => {
        setHasFailed(true);
      },
    );
  }, [player, word]);

  useEffect(() => {
    if (autoPlay) {
      play();
    }
    return () => {
      player.stop();
    };
  }, [autoPlay, play, player]);

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={styles.play}
        data-size={size}
        aria-label="Play the word"
        onClick={play}
      >
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 5v14l11-7z" />
        </svg>
      </button>
      {hasFailed && (
        <div role="alert" className={styles.failure}>
          <p>The word did not play. Press play to try again.</p>
          {onGiveUp !== undefined && (
            <Button variant="secondary" onClick={onGiveUp}>
              Show as a flashcard
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
