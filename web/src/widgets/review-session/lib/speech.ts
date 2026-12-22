import type { Word } from '@/entities/word';

/** Plays one word at a time from its recording or with a speech synthesis voice. */
export interface WordPlayer {
  /** Lets later cards play without a click; call it while handling one. */
  unlock(): void;
  /** Resolves once playback starts or is stopped, and rejects when it cannot start. */
  play(word: Word): Promise<void>;
  stop(): void;
}

/** How long a voice may stay silent before playback counts as failed. */
const SPEECH_START_TIMEOUT_MS = 4000;

const speechSupported = (): boolean => 'speechSynthesis' in globalThis;

const primarySubtag = (tag: string): string => tag.toLowerCase().split('-')[0] ?? '';

/** Best voice for a language: the same tag, then the same language, local voices first. */
export function findVoice(language: string): SpeechSynthesisVoice | undefined {
  if (!speechSupported()) {
    return undefined;
  }
  const tagged = speechSynthesis
    .getVoices()
    // Android reports tags such as "de_DE".
    .map((voice) => ({ voice, tag: voice.lang.replaceAll('_', '-').toLowerCase() }))
    .filter(({ tag }) => primarySubtag(tag) === primarySubtag(language))
    .map(({ voice, tag }) => ({
      voice,
      rank:
        (tag === language.toLowerCase() ? 4 : 0) +
        (voice.localService ? 2 : 0) +
        (voice.default ? 1 : 0),
    }));
  return tagged.sort((a, b) => b.rank - a.rank)[0]?.voice;
}

/** Waits for the browser's voice list, which most browsers load after the first request. */
export async function loadVoices(timeoutMs = 1000): Promise<void> {
  if (!speechSupported() || speechSynthesis.getVoices().length > 0) {
    return;
  }
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const done = (): void => {
    resolve(undefined);
  };
  const timer = setTimeout(done, timeoutMs);
  speechSynthesis.addEventListener('voiceschanged', done);
  await promise;
  clearTimeout(timer);
  speechSynthesis.removeEventListener('voiceschanged', done);
}

/** Recording from the word's dictionary entry. */
export const recordingUrl = (word: Word): string | null =>
  word.entry?.pronunciations.find(({ audioUrl }) => audioUrl !== null)?.audioUrl ?? null;

/** Whether the word can be heard at all. */
export const canPlay = (word: Word): boolean =>
  recordingUrl(word) !== null || findVoice(word.language) !== undefined;

function speak(word: Word): Promise<void> {
  const voice = findVoice(word.language);
  if (voice === undefined) {
    return Promise.reject(new Error(`No voice for ${word.language}`));
  }
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(word.text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.9;
    const timer = setTimeout(() => {
      reject(new Error('Speech did not start'));
    }, SPEECH_START_TIMEOUT_MS);
    const settle = (): void => {
      clearTimeout(timer);
      resolve();
    };
    utterance.addEventListener('start', settle);
    utterance.addEventListener('end', settle);
    utterance.addEventListener('error', ({ error }) => {
      if (error === 'canceled' || error === 'interrupted') {
        settle();
      } else {
        clearTimeout(timer);
        reject(new Error(`Speech failed: ${error}`));
      }
    });
    speechSynthesis.speak(utterance);
  });
}

/** Creates the player of a review session. */
export function createWordPlayer(): WordPlayer {
  // One element for every recording: browsers unlock each element separately.
  let audio: HTMLAudioElement | undefined;
  let latest = 0;

  const stop = (): void => {
    latest += 1;
    audio?.pause();
    if (speechSupported()) {
      speechSynthesis.cancel();
    }
  };

  return {
    unlock: () => {
      audio ??= new Audio();
      audio.load();
      if (speechSupported()) {
        speechSynthesis.speak(new SpeechSynthesisUtterance(''));
      }
    },
    play: async (word) => {
      stop();
      const current = latest;
      const url = recordingUrl(word);
      if (url !== null) {
        audio ??= new Audio();
        audio.src = url;
        try {
          await audio.play();
          return;
        } catch {
          // Stopped or replaced meanwhile; otherwise a voice may still work.
          if (current !== latest) {
            return;
          }
        }
      }
      await speak(word);
    },
    stop,
  };
}
