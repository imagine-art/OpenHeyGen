import { joinWords } from '@openheygen/studio-core';

/** The parts of a pdf.js text item that say where the text stands. */
export interface PdfText { str: string; hasEOL: boolean; height: number; transform: number[] }
interface Line { text: string; y: number; height: number }

/** pdf.js starts a new piece at every change of font, also inside a word. It gives a space between words as a piece of its own. */
function lines(items: readonly PdfText[]): Line[] {
  const out: Line[] = [];
  let line: Line | undefined;
  for (const { str, hasEOL, height, transform } of items) {
    if (str.trim()) {
      line ??= { text: '', y: transform[5] ?? 0, height: 0 };
      // The largest letters set the size and the position, not a small raised or lowered figure.
      if (height > line.height) { line.height = height; line.y = transform[5] ?? 0; }
    }
    if (line) line.text += str;
    if (hasEOL && line) { out.push(line); line = undefined; }
  }
  if (line) out.push(line);
  return out.map((l) => ({ ...l, text: l.text.replace(/\s+/gu, ' ').trim() }));
}

/** The words of a page as they are read: a paragraph runs on over its lines, and a new paragraph or heading starts a new line. */
export function pdfText(items: readonly PdfText[]): string {
  const all = lines(items);
  const gaps = all.slice(1).map((l, i) => all[i]!.y - l.y);
  // The page itself shows how far apart its lines are, so double spacing does not cut every line.
  // The closer gaps are the ones inside paragraphs, also on a page of short paragraphs.
  const usual = gaps.filter((gap) => gap > 0).sort((a, b) => a - b);
  const spacing = usual[Math.floor((usual.length - 1) / 4)] ?? 0;
  return all.reduce((text, line, i) => {
    const last = all[i - 1];
    if (!last) return line.text;
    const resized = Math.max(last.height, line.height) > Math.min(last.height, line.height) * 1.2;
    if (resized || gaps[i - 1]! > spacing * 1.3) return `${text}\n${line.text}`;
    // A soft hyphen only marks the cut. A typed one may belong to the word, as in "well-known".
    if (text.endsWith('\u00ad')) return text.slice(0, -1) + line.text;
    const joined = /\p{L}[-‐]$/u.test(text) && /^\p{L}/u.test(line.text);
    return joined ? text + line.text : joinWords([text, line.text]);
  }, '');
}
