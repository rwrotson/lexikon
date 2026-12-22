import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { ExerciseChoice } from '@/entities/word';

import type { SessionSize } from './start-session';

interface SetupState {
  readonly exercise: ExerciseChoice;
  readonly size: SessionSize;
  readonly setExercise: (exercise: ExerciseChoice) => void;
  readonly setSize: (size: SessionSize) => void;
}

/** Last chosen exercise and session size, persisted in `localStorage`. */
export const useSetupStore = create<SetupState>()(
  persist(
    (set) => ({
      exercise: 'flashcard',
      size: 20,
      setExercise: (exercise) => {
        set({ exercise });
      },
      setSize: (size) => {
        set({ size });
      },
    }),
    { name: 'lexikon-review-setup', storage: createJSONStorage(() => localStorage) },
  ),
);
