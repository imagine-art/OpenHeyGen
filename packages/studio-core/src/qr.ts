/** QR codes that viewers scan from the screen. The code is made here, so no link is sent anywhere. */
import type { QrElement } from '@openheygen/contracts';
import { encode } from 'uqr';

/** Longer links need more and smaller squares, which a phone cannot read from a video. */
export const QR_LINK_LIMIT = 300;
/** Empty squares that the QR standard asks for on every side. Scanners find the code by them. */
const QUIET = 4;
/** In pixels of the full-size frame. Video compression blurs smaller squares into each other. */
const MIN_SQUARE = 5;
const MIN_SECONDS = 5;

/** Completes what somebody types, such as example.com. Throws a sentence that says what to change. */
export function readLink(text: string): string {
  const typed = text.trim();
  if (!typed) throw new Error('Add the link that the code opens.');
  if (/\s/u.test(typed)) throw new Error('Remove the spaces from the link.');
  const complete = /^(?:https?|mailto|tel):/iu.test(typed) ? typed : /^[a-z][a-z\d+.-]*:(?!\d)/iu.test(typed) ? '' : /^[^@/?#]+@[^@/?#]+$/u.test(typed) ? `mailto:${typed}` : `https://${typed}`;
  const url = URL.canParse(complete) ? new URL(complete) : null;
  const contact = url?.protocol === 'mailto:' || url?.protocol === 'tel:';
  if (!url || (contact ? !url.pathname : !/^[^.]+(?:\.[^.]+)+\.?$/u.test(url.hostname) && !url.hostname.startsWith('['))) throw new Error('Use a web link, an email address or a phone number that starts with tel:.');
  if (url.username || url.password) throw new Error('Remove the name and password from the link. Everyone who scans the code can read them.');
  // "https://example.com" gets no extra slash, because a shorter link makes larger squares.
  const link = !contact && url.pathname === '/' && !url.search && !url.hash ? url.origin : url.href;
  if (link.length > QR_LINK_LIMIT) throw new Error(`Use a shorter link, up to ${QR_LINK_LIMIT} characters.`);
  return link;
}

const codes = new Map<string, boolean[][]>();
/** Rows of squares, true for dark, without the empty border. */
export function qrSquares(link: string): boolean[][] {
  let squares = codes.get(link);
  if (!squares) {
    // M repairs about 15% of the code, enough for compression and glare. A higher level would need smaller squares.
    squares = encode(link, { ecc: 'M', boostEcc: true, border: 0 }).data;
    if (codes.size > 50) codes.clear();
    codes.set(link, squares);
  }
  return squares;
}

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** What could stop a phone from reading this code. Size is the frame, seconds is how long the code shows. */
export function qrWarnings(layer: Pick<QrElement, 'link' | 'color' | 'background' | 'w' | 'h'>, frame: { width: number; height: number }, seconds: number): string[] {
  const warnings: string[] = []; const code = light(layer.color); const card = light(layer.background);
  if (code >= card) warnings.push('Use a dark code on a light card. Many phones cannot read it the other way round.');
  else if ((card + 0.05) / (code + 0.05) < 4) warnings.push('Choose a darker code or a lighter card, so phones can tell them apart.');
  const count = qrSquares(layer.link).length + QUIET * 2;
  if (Math.min(layer.w * frame.width, layer.h * frame.height) / count < MIN_SQUARE) warnings.push('Make the code larger, or use a shorter link.');
  // Half a frame of room, so a scene of exactly five seconds is fine.
  if (seconds < MIN_SECONDS - 0.02) warnings.push(`It shows for ${Math.max(0, seconds).toFixed(1)} seconds. Give viewers at least ${MIN_SECONDS} to take out their phone.`);
  return warnings;
}

export function drawQr(ctx: CanvasRenderingContext2D, layer: QrElement, box: { x: number; y: number; width: number; height: number }): void {
  const squares = qrSquares(layer.link); const count = squares.length + QUIET * 2; const room = Math.min(box.width, box.height);
  // Whole pixels keep every edge sharp. A very small code is drawn to fit instead.
  const size = room >= count ? Math.floor(room / count) : room / count; const side = size * count;
  const left = Math.round(box.x + (box.width - side) / 2); const top = Math.round(box.y + (box.height - side) / 2);
  ctx.fillStyle = layer.background; ctx.beginPath(); ctx.roundRect(left, top, side, side, size * 2); ctx.fill();
  // One shape for the whole code, so a scaled preview has no thin lines between the squares.
  ctx.fillStyle = layer.color; ctx.beginPath();
  squares.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const from = x; while (row[x + 1]) x++;
      ctx.rect(left + (from + QUIET) * size, top + (y + QUIET) * size, (x + 1 - from) * size, size);
    }
  });
  ctx.fill();
}
