/**
 * A screening check for rapid flashing, after the "three flashes or below" rule of WCAG 2.3.
 * It is a simplification: it looks for changes of brightness and of saturated red over the whole frame,
 * not over the part of the eye's view the standard describes, so finding nothing does not certify a video as safe.
 */
export interface FlashRange { start: number; end: number }

const CHANGE = 0.1;
/** A change between two very bright states does not count. */
const DARK = 0.8;
/** Share of the frame that has to change together. */
const AREA = 0.25;
/** More than three flashes, each a change and its reverse, within a second. */
const CHANGES_PER_SECOND = 7;

/** sRGB bytes of an image to the relative luminance of each pixel. */
export function luminance(rgba: Uint8ClampedArray): Float32Array {
  const linear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const out = new Float32Array(rgba.length >> 2);
  for (let i = 0; i < out.length; i++) out[i] = 0.2126 * linear(rgba[i * 4]!) + 0.7152 * linear(rgba[i * 4 + 1]!) + 0.0722 * linear(rgba[i * 4 + 2]!);
  return out;
}

/** How strongly each pixel is a saturated red, from 0 to 1. Red flashing is a hazard even at equal brightness. */
export function redness(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(rgba.length >> 2);
  for (let i = 0; i < out.length; i++) {
    const r = rgba[i * 4]!; const sum = r + rgba[i * 4 + 1]! + rgba[i * 4 + 2]!;
    out[i] = sum && r / sum >= 0.8 ? r / 255 : 0;
  }
  return out;
}

/** Give it frames in order, then ask which stretches flash. Brightness and redness each need their own detector. */
export function flashDetector() {
  /** Per cell: the last turning point, and which way it has been moving since. */
  let marks: Float32Array | null = null; let ways: Int8Array;
  let last = 0; const changes: number[] = []; const ranges: FlashRange[] = [];
  return {
    frame(time: number, cells: Float32Array): void {
      if (!marks) { marks = cells.slice(); ways = new Int8Array(cells.length); return; }
      let up = 0; let down = 0;
      for (let i = 0; i < cells.length; i++) {
        const now = cells[i]!; const mark = marks[i]!; const way = now > mark ? 1 : -1;
        if (way === ways[i]) { marks[i] = now; continue; }
        if (Math.abs(now - mark) >= CHANGE && Math.min(now, mark) < DARK) { ways[i] = way; marks[i] = now; if (way > 0) up++; else down++; }
      }
      const way = up >= cells.length * AREA && up >= down ? 1 : down >= cells.length * AREA ? -1 : 0;
      if (!way || way === last) return;
      last = way; changes.push(time);
      while (changes[0]! <= time - 1) changes.shift();
      if (changes.length < CHANGES_PER_SECOND) return;
      const previous = ranges.at(-1);
      if (previous && changes[0]! <= previous.end) previous.end = time;
      else ranges.push({ start: changes[0]!, end: time });
    },
    ranges: (): FlashRange[] => ranges.map((r) => ({ ...r })),
  };
}
