import { describe, expect, test } from 'vitest';
import { joinLevels, matchedVolumes, speechLevel } from '../src/levels.ts';

const RATE = 1000;
/** A square wave, so its RMS equals its height. */
const tone = (height: number, seconds: number) => Float32Array.from({ length: seconds * RATE }, (_, i) => (i % 2 ? height : -height));
const quiet = speechLevel([tone(0.1, 2)], RATE);
const loud = speechLevel([tone(0.4, 2)], RATE);

describe('speech level', () => {
  test('leaves out pauses, so a slow speaker is not a quiet one', () => {
    const withPause = new Float32Array(4 * RATE); withPause.set(tone(0.1, 2));
    expect(speechLevel([withPause], RATE).level).toBeCloseTo(quiet.level);
  });
  test('is nothing for silence or no sound', () => {
    expect(speechLevel([new Float32Array(RATE)], RATE).level).toBe(0);
    expect(speechLevel([], RATE).level).toBe(0);
  });
  test('joins the parts of a scene by how much speech each has', () => {
    expect(joinLevels([quiet, quiet]).level).toBeCloseTo(0.1);
    expect(joinLevels([]).level).toBe(0);
  });
});

describe('matched volumes', () => {
  test('brings a quiet and a loud scene to the same loudness', () => {
    const [a, b] = matchedVolumes([{ speech: quiet, volume: 1 }, { speech: loud, volume: 1 }]);
    expect(a! * quiet.level).toBeCloseTo(b! * loud.level);
  });
  test('keeps the volume the user chose', () => {
    const [a, b] = matchedVolumes([{ speech: loud, volume: 1 }, { speech: loud, volume: 0.5 }]);
    expect([a, b]).toEqual([1, 0.5]);
  });
  test('does not boost a scene into clipping', () => {
    const spiky = tone(0.1, 2); spiky[0] = 0.9;
    const speech = speechLevel([spiky], RATE);
    const [a] = matchedVolumes([{ speech, volume: 1 }, { speech: loud, volume: 1 }, { speech: loud, volume: 1 }]);
    expect(a! * speech.peak).toBeLessThanOrEqual(0.981);
  });
  test('leaves a silent scene alone', () => {
    const speech = speechLevel([new Float32Array(RATE)], RATE);
    expect(matchedVolumes([{ speech, volume: 0.7 }, { speech: loud, volume: 1 }])[0]).toBe(0.7);
  });
});
