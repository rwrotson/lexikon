import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeEntry, makeWord } from '@/entities/word/testing';
import { FakeSpeech, stubAudio, voice } from '@/shared/testing';

import { canPlay, createWordPlayer, findVoice, loadVoices } from './speech';

const word = makeWord({ id: '1', text: 'Haus' });
const recorded = makeWord({
  id: '2',
  entry: makeEntry({
    headword: 'Haus',
    pronunciations: [{ ipa: null, region: null, audioUrl: 'https://example.com/haus.ogg' }],
  }),
});

afterEach(() => {
  vi.useRealTimers();
});

describe('findVoice', () => {
  it('prefers the same tag, then local voices of the language', () => {
    FakeSpeech.install([
      voice('en-US'),
      voice('pt-PT', { localService: true }),
      voice('pt_BR'),
      voice('de-AT'),
      voice('de-DE', { localService: true }),
    ]);

    expect(findVoice('pt-BR')?.lang).toBe('pt_BR');
    expect(findVoice('de')?.lang).toBe('de-DE');
    expect(findVoice('fr')).toBeUndefined();
  });

  it('works without speech synthesis', async () => {
    await expect(loadVoices()).resolves.toBeUndefined();
    expect(canPlay(word)).toBe(false);
    expect(canPlay(recorded)).toBe(true);
  });
});

describe('loadVoices', () => {
  it('waits for the voices, but not for long', async () => {
    const speech = FakeSpeech.install([]);
    const loading = loadVoices();
    speech.voices = [voice('de')];
    speech.dispatchEvent(new Event('voiceschanged'));
    await loading;
    expect(canPlay(word)).toBe(true);

    vi.useFakeTimers();
    speech.voices = [];
    const waiting = loadVoices(500);
    await vi.advanceTimersByTimeAsync(500);
    await expect(waiting).resolves.toBeUndefined();
  });
});

describe('createWordPlayer', () => {
  it('unlocks playback and speaks with a voice of the language', async () => {
    const audio = stubAudio();
    const speech = FakeSpeech.install([voice('de-DE')]);
    const player = createWordPlayer();

    player.unlock();
    await player.play(word);

    expect(audio.load).toHaveBeenCalledOnce();
    expect(speech.spoken).toEqual(['', 'Haus']);
    player.stop();
    expect(speech.cancel).toHaveBeenCalled();
  });

  it('plays the recording and falls back to a voice when it fails', async () => {
    const audio = stubAudio();
    const speech = FakeSpeech.install([voice('de-DE')]);
    const player = createWordPlayer();

    await player.play(recorded);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(speech.spoken).toEqual([]);

    audio.play.mockRejectedValueOnce(new Error('404'));
    await player.play(recorded);
    expect(speech.spoken).toEqual(['Haus']);
  });

  it('stays silent when stopped before the recording starts', async () => {
    const audio = stubAudio();
    const speech = FakeSpeech.install([voice('de-DE')]);
    const player = createWordPlayer();
    const starting = Promise.withResolvers<undefined>();
    audio.play.mockReturnValueOnce(starting.promise);

    const playing = player.play(recorded);
    player.stop();
    starting.reject(new Error('aborted'));

    await expect(playing).resolves.toBeUndefined();
    expect(audio.pause).toHaveBeenCalled();
    expect(speech.spoken).toEqual([]);
  });

  it('reports speech that fails, is missing, or never starts', async () => {
    const speech = FakeSpeech.install([voice('de-DE')]);
    const player = createWordPlayer();

    speech.outcome = 'network';
    await expect(player.play(word)).rejects.toThrow('network');
    speech.outcome = 'interrupted';
    await expect(player.play(word)).resolves.toBeUndefined();

    vi.useFakeTimers();
    speech.outcome = 'silence';
    const failure = player.play(word).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(failure).resolves.toMatchObject({ message: 'Speech did not start' });

    speech.voices = [];
    await expect(player.play(word)).rejects.toThrow('No voice');
  });
});
