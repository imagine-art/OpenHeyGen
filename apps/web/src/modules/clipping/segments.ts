import MiniSearch from 'minisearch';
import { wrapText } from '@openheygen/studio-core';

export interface Cue {
  start: number;
  end: number;
  text: string;
}
const seconds = (t: string) =>
  t
    .replace(',', '.')
    .split(':')
    .reduce((n, part) => 60 * n + Number(part), 0);
// One pass, so an escaped code such as &amp;lt; stays as written.
const CHARACTERS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '\u200e', rlm: '\u200f' };
function character(all: string, name: string) {
  if (name[0] !== '#') return CHARACTERS[name] ?? all;
  const code = Number(name[1]?.toLowerCase() === 'x' ? '0' + name.slice(1) : name.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
}
export function captions(text: string): Cue[] {
  return text
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .flatMap((block) => {
      const m = block.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)/);
      if (!m) return [];
      const start = seconds(m[1]!),
        end = seconds(m[2]!);
      return start >= 0 && end > start
        ? [
            {
              start,
              end,
              text: m[3]!
                // Tags, and the {\an8} style codes many SubRip files carry.
                .replace(/<[^>]+>|\{\\[^}]*\}/g, '')
                .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, character)
                .replace(/\s+/g, ' ')
                .trim(),
            },
          ]
        : [];
    });
}
export function highlights(cues: Cue[], notes: string, total: number, max: number, minimum = 0) {
  const index = new MiniSearch({fields:['text']});
  index.addAll(cues.map((cue,id) => ({...cue, id})));
  const rank = new Map(index.search(notes,{prefix:true, fuzzy:.15}).map(hit => [cues[hit.id],hit.score]));
  const points = (c: Cue) =>
    (rank.get(c) ?? 0) * 10 +
    Number(/[?!]/.test(c.text)) * 3 +
    Math.min(2, c.text.length / 60);
  const best = [...cues].sort((a, b) => points(b) - points(a));
  const picks: Cue[] = [];
  for (const cue of best) {
    const duration = Math.min(total, Math.max(minimum, cue.end - cue.start), max);
    // Exact-length clips leave room for the beat before the matching phrase.
    const lead = minimum === max ? Math.min(1, Math.max(0,duration - (cue.end - cue.start))) : 0;
    const start = Math.max(0, Math.min(total - duration, cue.start - lead)), end = start + duration;
    if (end <= start) continue;
    if (!picks.some((p) => p.start < end && p.end > start)) picks.push({ start, end, text: cue.text });
    if (picks.length === 5) break;
  }
  return picks;
}
export const captionColors = ['#eeeeee', '#7dffc4', '#6feaff', '#ffffff', '#ffd84d'];
export function paintCaptions(cues: Cue[], style: number, start: number, position = 0.84,
  options?: { font: string; color: string; scale: number }) {
  return (ctx: CanvasRenderingContext2D, time: number) => {
    if (style < 1) return;
    // Different speakers can have simultaneous WebVTT cues. The preview and
    // export must both show every active line, even when one starts earlier.
    const text = cues.filter(c=>c.start <= start + time && c.end > start + time).map(c=>c.text).join('\n');
    if (!text) return;
    const w = ctx.canvas.width, h = ctx.canvas.height;
    ctx.save();
    let sz = Math.max(1,Math.round(Math.min(w, h) * 0.055 * (options?.scale ?? 1)));
    let lines: string[];
    do {
      ctx.font = `800 ${sz}px ${options?.font ?? 'system-ui'}`;
      lines = wrapText(text,w * .84,text=>ctx.measureText(text).width).lines;
      if (lines.length * sz * 1.25 < h * .86 || sz <= 1) break;
      sz = Math.max(1,sz * .8);
    } while (true);
    const baseline = Math.min(h * .92,Math.max(h*.06 + lines.length*sz*1.25, h*position));
    ctx.textAlign = 'center';
    ctx.fillStyle = options?.color ?? captionColors[style - 1]!;
    ctx.strokeStyle = style === 4 ? '#bb1420' : '#111';
    ctx.lineWidth = sz * 0.18;
    ctx.lineJoin = 'round';
    if (style === 2) {
      ctx.shadowColor = 'rgba(0,0,0,.8)';
      ctx.shadowBlur = sz * .24;
      ctx.shadowOffsetY = sz * .12;
    }
    lines.forEach((l, i) => {
      const y = baseline - (lines.length - i - 1) * sz * 1.25;
      ctx.strokeText(l, w / 2, y, w * 0.88);
      ctx.fillText(l, w / 2, y, w * 0.88);
    });
    ctx.restore();
  };
}
