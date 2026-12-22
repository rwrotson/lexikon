import type { Page } from '@playwright/test';

/** Gives the page a voice for each language, which records its words in `window.spoken`. */
export async function installVoices(page: Page, languages: readonly string[]): Promise<void> {
  await page.addInitScript((tags) => {
    const spoken: string[] = [];
    class Utterance extends EventTarget {
      readonly text: string;
      constructor(text: string) {
        super();
        this.text = text;
      }
    }
    const speech = Object.assign(new EventTarget(), {
      getVoices: () => tags.map((lang) => ({ lang, name: lang, localService: true })),
      cancel: () => undefined,
      speak: (utterance: Utterance) => {
        spoken.push(utterance.text);
        utterance.dispatchEvent(new Event('start'));
      },
    });
    Object.defineProperty(window, 'speechSynthesis', { value: speech });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance });
    Object.defineProperty(window, 'spoken', { value: spoken });
  }, languages);
}

/** Words the page has spoken. */
export const spokenWords = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.filter(Boolean));
