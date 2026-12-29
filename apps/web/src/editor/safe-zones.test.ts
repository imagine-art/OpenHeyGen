import { describe, expect, test } from 'vitest';
import { captionCovered, coveredBy, SAFE_ZONES } from './safe-zones.ts';

const zone = SAFE_ZONES[0]!;
describe('safe zones', () => {
  test('names the layers that reach under the app controls', () => {
    expect(coveredBy(zone, [
      { name: 'Middle', x: 0.2, y: 0.3, w: 0.4, h: 0.2 },
      { name: 'Low', x: 0.2, y: 0.8, w: 0.4, h: 0.15 },
      { name: 'Right', x: 0.7, y: 0.4, w: 0.28, h: 0.1 },
    ])).toEqual(['Low', 'Right']);
  });
  test('leaves out hidden layers and full-frame pictures', () => {
    expect(coveredBy(zone, [{ name: 'Hidden', x: 0, y: 0, w: 0.2, h: 0.2, hidden: true }, { name: 'Backdrop', x: 0, y: 0, w: 1, h: 1 }])).toEqual([]);
  });
  test('catches a caption whose lower half is covered, though its middle is not', () => {
    expect(captionCovered(zone, { top: 0.73, bottom: 0.83 })).toBe(true);
    expect(captionCovered(zone, { top: 0.62, bottom: 0.74 })).toBe(false);
  });
});
