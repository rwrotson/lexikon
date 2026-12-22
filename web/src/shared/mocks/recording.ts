const SAMPLE_RATE = 8000;
const SAMPLES = 2000;
const HEADER_BYTES = 44;

/** Builds a quarter-second tone as a WAV file, standing in for a pronunciation recording. */
export function createRecording(): ArrayBuffer {
  const buffer = new ArrayBuffer(HEADER_BYTES + SAMPLES);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string): void => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };
  writeText(0, 'RIFF');
  view.setUint32(4, HEADER_BYTES - 8 + SAMPLES, true);
  writeText(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  // PCM, one channel.
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  writeText(36, 'data');
  view.setUint32(40, SAMPLES, true);
  for (let index = 0; index < SAMPLES; index += 1) {
    const fade = 1 - index / SAMPLES;
    const wave = Math.sin((2 * Math.PI * 440 * index) / SAMPLE_RATE);
    view.setUint8(HEADER_BYTES + index, 128 + Math.round(40 * fade * wave));
  }
  return buffer;
}
