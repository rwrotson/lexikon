import { type Mock, vi } from 'vitest';

/** Builds a speech synthesis voice. */
export const voice = (
  lang: string,
  fields: Partial<SpeechSynthesisVoice> = {},
): SpeechSynthesisVoice => ({
  lang,
  name: lang,
  voiceURI: lang,
  default: false,
  localService: false,
  ...fields,
});

class FakeUtterance extends EventTarget {
  readonly text: string;
  voice: SpeechSynthesisVoice | null = null;
  lang = '';
  rate = 1;

  constructor(text: string) {
    super();
    this.text = text;
  }
}

/** Speech synthesis that records what it was asked to say. */
export class FakeSpeech extends EventTarget {
  readonly spoken: string[] = [];
  readonly cancel: Mock<() => void> = vi.fn();
  voices: SpeechSynthesisVoice[];
  /** `start`, `silence`, or the error every utterance ends with. */
  outcome = 'start';

  constructor(voices: SpeechSynthesisVoice[]) {
    super();
    this.voices = voices;
  }

  /** Replaces the browser's speech synthesis until the end of the test. */
  static install(voices: SpeechSynthesisVoice[]): FakeSpeech {
    const speech = new FakeSpeech(voices);
    vi.stubGlobal('speechSynthesis', speech);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    return speech;
  }

  getVoices(): SpeechSynthesisVoice[] {
    return this.voices;
  }

  speak(utterance: FakeUtterance): void {
    this.spoken.push(utterance.text);
    if (this.outcome === 'start') {
      utterance.dispatchEvent(new Event('start'));
    } else if (this.outcome !== 'silence') {
      utterance.dispatchEvent(Object.assign(new Event('error'), { error: this.outcome }));
    }
  }
}

/** Methods of the element every `new Audio()` returns. */
export interface StubbedAudio {
  readonly load: Mock<() => void>;
  readonly pause: Mock<() => void>;
  readonly play: Mock<() => Promise<undefined>>;
}

/** Replaces `Audio` until the end of the test and returns its methods. */
export function stubAudio(): StubbedAudio {
  const element = {
    src: '',
    load: vi.fn(),
    pause: vi.fn(),
    play: vi.fn(() => Promise.resolve<undefined>(undefined)),
  };
  vi.stubGlobal(
    'Audio',
    vi.fn(function Audio() {
      return element;
    }),
  );
  return element;
}
