import { useReducer, useRef, useState } from 'react';

import {
  type Grade,
  type RecordedReview,
  ReviewUndoError,
  WordNotFoundError,
} from '@/entities/word';
import { useGradeWord, useUndoGrade } from '@/features/grade-word';
import { getErrorMessage } from '@/shared/api';
import { useToast } from '@/shared/ui';

import { type Attempt, createSession, type SessionCard, sessionReducer } from './session';

/** Runs a session: grading and undo wait for the server, one request at a time. */
export function useSession(cards: readonly SessionCard[]) {
  const [state, dispatch] = useReducer(sessionReducer, cards, createSession);
  const [announcement, setAnnouncement] = useState('');
  const gradeWord = useGradeWord();
  const undoGrade = useUndoGrade();
  const toast = useToast();
  // Two key presses can arrive before the pending state is rendered.
  const busy = useRef(false);
  const [isPending, setIsPending] = useState(false);

  const exclusively = async (request: () => Promise<void>): Promise<void> => {
    busy.current = true;
    setIsPending(true);
    await request();
    busy.current = false;
    setIsPending(false);
  };

  const finishGrade = (grade: Grade, review: RecordedReview | null): void => {
    dispatch({ type: 'graded', grade, review });
    setAnnouncement(grade === 'again' ? 'This word comes back later in the session.' : '');
  };

  const record = async ({ word, exercise }: SessionCard, grade: Grade): Promise<void> => {
    try {
      const review = await gradeWord.mutateAsync({ id: word.id, grade, exercise });
      finishGrade(grade, review);
    } catch (error) {
      const missing = error instanceof WordNotFoundError;
      toast.show({
        title: missing ? 'This word was deleted' : 'Could not save the answer',
        description: missing ? 'The session goes on without it.' : getErrorMessage(error),
        type: 'error',
      });
      if (missing) {
        dispatch({ type: 'wordMissing' });
      }
    }
  };

  return {
    state,
    isPending,
    /** Message for screen readers about the last action. */
    announcement,
    showAnswer: (attempt: Attempt): void => {
      dispatch({ type: 'answerShown', attempt });
    },
    turnIntoFlashcard: (): void => {
      dispatch({ type: 'turnedIntoFlashcard' });
    },
    grade: (grade: Grade): void => {
      const card = state.queue[0];
      if (busy.current || card === undefined || state.attempt === null) {
        return;
      }
      if (card.recorded) {
        void exclusively(() => record(card, grade));
      } else {
        finishGrade(grade, null);
      }
    },
    undo: (): void => {
      const { undoable } = state;
      if (busy.current || undoable === null) {
        return;
      }
      const { wordId, reviewId } = undoable;
      const finish = (): void => {
        dispatch({ type: 'undone' });
        setAnnouncement('Answer undone.');
      };
      if (reviewId === null) {
        finish();
        return;
      }
      void exclusively(async () => {
        try {
          await undoGrade.mutateAsync({ id: wordId, reviewId });
          finish();
        } catch (error) {
          const expired = error instanceof ReviewUndoError || error instanceof WordNotFoundError;
          toast.show({
            title: 'Could not undo the answer',
            description: expired ? error.message : getErrorMessage(error),
            type: 'error',
          });
          if (expired) {
            dispatch({ type: 'undoExpired' });
          }
        }
      });
    },
  };
}
