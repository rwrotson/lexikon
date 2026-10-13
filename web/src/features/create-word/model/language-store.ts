import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface LanguageState {
  readonly language: string;
  readonly setLanguage: (language: string) => void;
}

/** Language of the last word added by hand, persisted in `localStorage`. */
export const useLastLanguageStore = create<LanguageState>()(
  persist(
    (set) => ({
      language: '',
      setLanguage: (language) => {
        set({ language });
      },
    }),
    { name: 'lexikon-last-language', storage: createJSONStorage(() => localStorage) },
  ),
);
