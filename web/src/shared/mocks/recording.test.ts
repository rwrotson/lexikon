import { describe, expect, it } from 'vitest';

import { createRecording } from './recording';

describe('createRecording', () => {
  it('builds a WAV file whose sizes match its data', () => {
    const buffer = createRecording();
    const view = new DataView(buffer);
    const text = (offset: number): string =>
      new TextDecoder().decode(new Uint8Array(buffer, offset, 4));

    expect([text(0), text(8), text(36)]).toEqual(['RIFF', 'WAVE', 'data']);
    expect(view.getUint32(4, true)).toBe(buffer.byteLength - 8);
    expect(view.getUint32(40, true)).toBe(buffer.byteLength - 44);
  });
});
