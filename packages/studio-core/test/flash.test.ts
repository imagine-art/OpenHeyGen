import { describe, expect, test } from 'vitest';
import { flashDetector, luminance, redness } from '../src/flash.ts';

const FPS = 30;
/** Runs `seconds` of video whose cells are described by `cell`. */
function scan(seconds: number, cell: (time: number, index: number) => number) {
  const detector = flashDetector();
  for (let f = 0; f < seconds * FPS; f++) detector.frame(f / FPS, Float32Array.from({ length: 100 }, (_, i) => cell(f / FPS, i)));
  return detector.ranges();
}
/** Black and white, changing over `times` a second. */
const blink = (times: number) => (t: number) => Math.floor(t * times * 2) % 2;

describe('flash detector', () => {
  test('finds five flashes a second and says when', () => {
    const [range, ...others] = scan(3, (t) => (t >= 1 && t < 2 ? blink(5)(t) : 0));
    expect(others).toEqual([]);
    expect(range!.start).toBeGreaterThanOrEqual(1);
    expect(range!.start).toBeLessThan(1.2);
    expect(range!.end).toBeGreaterThan(1.8);
    expect(range!.end).toBeLessThanOrEqual(2.05);
  });
  test('allows two flashes a second', () => expect(scan(3, blink(2))).toEqual([]));
  test('ignores a small flashing area', () => expect(scan(3, (t, i) => (i < 10 ? blink(5)(t) : 0))).toEqual([]));
  test('ignores a fade', () => expect(scan(3, (t) => t / 3)).toEqual([]));
  test('ignores flicker too faint to count', () => expect(scan(3, (t) => 0.5 + blink(5)(t) * 0.05)).toEqual([]));
  test('sees red flashing against a grey of the same brightness', () => {
    const red = [255, 0, 0, 255]; const grey = [127, 127, 127, 255];
    const detector = flashDetector();
    for (let f = 0; f < 3 * FPS; f++) detector.frame(f / FPS, redness(new Uint8ClampedArray(blink(5)(f / FPS) ? red : grey)));
    expect(detector.ranges()).toHaveLength(1);
  });
  test('does not call white or skin tones red', () => expect([...redness(new Uint8ClampedArray([255, 255, 255, 255, 224, 172, 105, 255]))]).toEqual([0, 0]));
  test('turns black and white pixels into 0 and 1', () => {
    const out = luminance(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]));
    expect(out[0]).toBe(0); expect(out[1]).toBeCloseTo(1);
  });
});
