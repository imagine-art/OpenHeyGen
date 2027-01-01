import type { QrElement } from '@openheygen/contracts';
import jsQR from 'jsqr';
import { describe, expect, test } from 'vitest';
import { drawQr, qrWarnings, readLink } from '../src/qr.ts';

const layer = (patch: Partial<QrElement> = {}): QrElement => ({ id: 'q', type: 'qr', name: 'QR code', link: 'https://example.com/menu', color: '#191919', background: '#ffffff', x: 0, y: 0, w: 0.3, h: 0.3, from: 0, to: 1, ...patch });

/** Paints into plain pixels, over a dark frame, and reads the code back like a phone does. */
function scan(e: QrElement, side: number) {
  const size = side + 40; const pixels = new Uint8ClampedArray(size * size * 4).fill(40); let rects: number[][] = []; let color = '';
  const ctx = {
    set fillStyle(v: string) { color = v; }, beginPath() { rects = []; }, rect: (...r: number[]) => rects.push(r), roundRect: (...r: number[]) => rects.push(r),
    fill() {
      const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
      for (const [x, y, w, h] of rects as Array<[number, number, number, number]>) for (let py = Math.round(y); py < Math.round(y + h); py++) for (let px = Math.round(x); px < Math.round(x + w); px++) pixels.set([...rgb, 255], (py * size + px) * 4);
    },
  };
  drawQr(ctx as unknown as CanvasRenderingContext2D, e, { x: 20.4, y: 19.7, width: side, height: side });
  return jsQR(pixels, size, size, { inversionAttempts: 'dontInvert' })?.data;
}

describe('links', () => {
  test.each([
    ['example.com', 'https://example.com'], [' https://Example.com/ ', 'https://example.com'], ['http://example.com/a?b=c#d', 'http://example.com/a?b=c#d'], ['example.com:8080/x', 'https://example.com:8080/x'],
    ['hello@example.com', 'mailto:hello@example.com'], ['tel:+4930123456', 'tel:+4930123456'], ['bücher.example', 'https://xn--bcher-kva.example'], ['example.com/a@b', 'https://example.com/a@b'],
  ])('%s', (typed, link) => { expect(readLink(typed)).toBe(link); expect(readLink(link)).toBe(link); });
  test.each([['', 'Add the link'], ['two words', 'spaces'], ['example', 'Use a web link'], ['javascript:alert(1)', 'Use a web link'], ['data:text/html,x', 'Use a web link'], ['file:///etc', 'Use a web link'], ['https://', 'Use a web link'],
    ['https://me:secret@example.com', 'password'], [`example.com/${'a'.repeat(300)}`, 'shorter link']])('refuses %s', (typed, why) => { expect(() => readLink(typed)).toThrow(why); });
});

describe('a phone reads', () => {
  test.each([['https://example.com', 120], ['https://example.com/menu', 389], [`https://example.com/${'a1B2'.repeat(70)}`, 700], ['mailto:hello@example.com', 250]])('%s at %i pixels', (link, side) => { expect(scan(layer({ link }), side)).toBe(link); });
  test('a colored code on a tinted card', () => { expect(scan(layer({ color: '#1b4f9c', background: '#fff3c4' }), 300)).toBe('https://example.com/menu'); });
});

test('warns about what a phone cannot read', () => {
  const frame = { width: 1920, height: 1080 }; const warn = (patch: Partial<QrElement> = {}, seconds = 10) => qrWarnings(layer(patch), frame, seconds).join(' ');
  expect(warn()).toBe(''); expect(warn({}, 5)).toBe('');
  expect(warn({ color: '#ffffff', background: '#000000' })).toMatch('dark code'); expect(warn({ color: '#ff8800' })).toMatch('darker code');
  expect(warn({ h: 0.1 })).toMatch('larger'); expect(warn({ link: `https://example.com/${'a'.repeat(270)}`, h: 0.25 })).toMatch('larger');
  expect(warn({}, 2)).toMatch('2.0 seconds');
});
