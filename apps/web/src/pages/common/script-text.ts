/** Turns pasted text and script files into one script per scene. */
import { tokenize } from '@openheygen/studio-core';

const WORDS_PER_SCENE = 70;
/** A full stop ends a sentence only before a space, so "3.5" and "example.com" stay whole. Full-width marks need none. */
const SENTENCE = /[^]*?(?:[.!?]+["'”’)]*(?=\s|$)|[。！？]+["'”’)」』）]*|$)\s*/g;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '' };
const decodeEntities = (text: string) => text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
  if (name[0] !== '#') return ENTITIES[name] ?? all;
  const code = Number(name[1]?.toLowerCase() === 'x' ? `0${name.slice(1)}` : name.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

export function paragraphs(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
/** Groups sentences, for text that has no paragraph breaks of its own. */
export function chunkSentences(text: string, maxWords = WORDS_PER_SCENE): string[] {
  const out: string[] = []; let current = ''; let count = 0;
  for (const sentence of text.match(SENTENCE) ?? []) {
    const words = tokenize(sentence).length;
    if (count && count + words > maxWords) { out.push(current.trim()); current = ''; count = 0; }
    current += sentence; count += words;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}
/** Settings that some editors keep above the text. A blank line inside means it is part of the script. */
const FRONT_MATTER = /^---[ \t]*\n(?=[\w-]+:(?:\s))(?:(?!---|\.\.\.)[^\n]*\S[^\n]*\n)+(?:---|\.\.\.)[ \t]*(?:\n|$)/;
/** Emphasis stays inside one paragraph. A star beside a number is a sum, and an underscore inside a word is part of a name. */
const STARS = /(?<![\p{N}*\\])\*(?=[^\s*])((?:[^*\n]|\n(?!\s*\n))*?[^\s*\\])\*(?![\p{N}*])/gu;
const UNDERSCORES = /(?<![\p{L}\p{M}\p{N}_\\])_(?=[^\s_])((?:[^_\n]|\n(?!\s*\n)|(?<=[\p{L}\p{N}])_(?=[\p{L}\p{N}]))*?[^\s_\\])_(?![\p{L}\p{M}\p{N}_])/gu;
/** Only what is meant to be read aloud: no headings, private comments, crossed-out text or formatting marks. */
function markdownWords(text: string): string {
  return text.replace(FRONT_MATTER, '')
    .replace(/(?<![ \t])[ \t]*<!--[^]*?-->/g, '')
    .replace(/!\[[^\]]*\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '')
    .replace(/\[([^\]]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
    .replace(/^#{1,6}\s.*$/gm, '\n')
    // A heading can also be one line with a row of equals signs below it.
    .replace(/(?:(?<!\S[^\n]*\n)^(?=[^\n]*\S)[^\n]*\n|^)[ \t]*={2,}[ \t]*$/gm, '\n')
    .replace(/^[ \t]*([-*_])([ \t]*\1){2,}[ \t]*$/gm, '\n')
    .replace(/^[ \t]*[-*+>][ \t]+/gm, '')
    .replace(/(?<![ \t])[ \t]*(?<!~)~~(?=[^\s~])(?:[^~\n]|\n(?!\s*\n))*?(?<!\s)~~(?!~)/g, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(STARS, '$1').replace(UNDERSCORES, '$1');
}
export function parseScript(text: string, name = ''): string[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/\.(srt|vtt)$/i.test(name) || /^\s*(\d+\n)?[\d:.,]+ --> [\d:.,]+/m.test(clean)) {
    const spoken = clean.split(/\n\s*\n/).flatMap((block) => {
      const lines = block.split('\n'); const at = lines.findIndex((l) => l.includes('-->'));
      return at < 0 ? [] : lines.slice(at + 1);
    });
    return chunkSentences(decodeEntities(spoken.join(' ').replace(/<[^>]*>|\{\\[^}]*\}/g, '')).replace(/\s+/g, ' '));
  }
  if (/\.(md|markdown)$/i.test(name)) return paragraphs(markdownWords(clean));
  return paragraphs(clean);
}
export function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0] ?? '';
  const words = line.split(/\s+/).filter(Boolean);
  const title = words.slice(0, 8).join(' ').slice(0, 60).replace(/[.,;:!?]+$/, '');
  return title || 'Untitled Video';
}
