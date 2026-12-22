import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface SelfCheckState {
  readonly hidden: boolean;
  readonly setHidden: (hidden: boolean) => void;
}

/** Whether the list hides translations, persisted in `localStorage`. */
export const useSelfCheckStore = create<SelfCheckState>()(
  persist(
    (set) => ({
      hidden: false,
      setHidden: (hidden) => {
        set({ hidden });
      },
    }),
    { name: 'lexikon-self-check', storage: createJSONStorage(() => localStorage) },
  ),
);
