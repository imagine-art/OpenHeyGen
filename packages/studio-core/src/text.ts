/** Text helpers that also work for scripts written without spaces. */

/** Scripts where words are not separated by spaces. Korean is not here because it uses spaces. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\u3000-\u303f\uff00-\uffef]/u;
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const LETTER = /\p{L}/u;

/** offset uses the same UTF-16 units as a textarea selection. */
export interface Token { text: string; spaceBefore: boolean; offset: number }

/** Characters as a reader sees them, so emoji and accents are never cut in half. */
export function graphemes(text: string): string[] { return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment); }

/** The start of the text, at most `max` UTF-16 units long and ending on a whole character. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text).containing(max)!.index);
}

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const { 0: piece, index } of text.matchAll(/\S+/gu)) {
    if (!UNSPACED.test(piece)) { out.push({ text: piece, spaceBefore: out.length > 0, offset: index }); continue; }
    let first = true;
    for (const s of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(piece)) {
      const last = out.at(-1);
      // Punctuation stays with the word before it, so a line never starts with a full stop.
      if (!s.isWordLike && !first && last) last.text += s.segment;
      else out.push({ text: s.segment, spaceBefore: first && out.length > 0, offset: index + s.index });
      first = false;
    }
  }
  return out;
}

/** Provider word lists carry no spacing, so decide it from the characters that meet. */
export function needsSpace(before: string, after: string): boolean {
  if (/\s$/u.test(before) || /^\s/u.test(after)) return false;
  return !(UNSPACED.test(Array.from(before).at(-1) ?? '') && UNSPACED.test(Array.from(after)[0] ?? ''));
}
export function joinWords(words: readonly string[]): string {
  return words.reduce((line, w) => (line && needsSpace(line, w) ? `${line} ${w}` : line + w), '');
}

/** Direction of the first letter, the same rule browsers use for dir="auto". */
export function isRtl(text: string): boolean {
  for (const ch of text) if (LETTER.test(ch)) return RTL.test(ch);
  return false;
}
