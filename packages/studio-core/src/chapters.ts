/** Chapters for a video page: where each scene starts and what to call it. */
import type { Project, Scene, SceneElement, TextElement } from '@openheygen/contracts';
import { endsSentence, subtitleText } from './captions.ts';
import { graphemes, tokenize } from './text.ts';
import { buildTimeline } from './timeline.ts';

export interface Chapter { title: string; start: number; end: number }
/** A video page shows no chapters at all when one is shorter than this or when there are too few. */
export const CHAPTER_RULES = { minSeconds: 10, minCount: 3 } as const;
const TITLE_CHARS = 60;

const oneLine = (text: string) => text.trim().replace(/\s+/gu, ' ');
/** The same test the frame uses to draw a layer in the title font. */
const isTitle = (e: SceneElement): e is TextElement => e.type === 'text' && !e.hidden && !!e.text.trim()
  && (e.font === 'Title' || (e.font !== 'Body' && e.font !== 'Label' && (e.weight === 800 || e.size >= 54)));

/** Cut after a whole word, and by characters as a reader sees them, so an emoji or accent is never cut in half. */
function shorten(line: string): string {
  if (graphemes(line).length <= TITLE_CHARS) return line;
  let cut = 0;
  for (const token of tokenize(line)) {
    const end = token.offset + token.text.length;
    if (graphemes(line.slice(0, end)).length > TITLE_CHARS) break;
    cut = end;
  }
  const kept = cut ? line.slice(0, cut) : graphemes(line).slice(0, TITLE_CHARS).join('');
  return kept.replace(/[\s\p{P}]+$/u, '') + '…';
}

function firstSentence(script: string): string {
  const line = oneLine(script);
  for (const token of tokenize(line)) {
    if (endsSentence(token.text)) return line.slice(0, token.offset + token.text.length).replace(/[.。｡۔।]+$/u, '');
  }
  return line;
}

/** The largest title on screen, or else how the narration begins. People rename these before they publish. */
export function sceneHeading(scene: Scene, index: number): string {
  const title = scene.elements.filter(isTitle).sort((a, b) => b.size - a.size)[0];
  return shorten(title ? oneLine(title.text) : firstSentence(scene.script)) || `Scene ${index + 1}`;
}

/**
 * One chapter per scene. A scene that would make a chapter shorter than the limit continues the chapter before it,
 * and the opening scenes are joined until they are long enough. Lengths are measured in the whole seconds a list shows.
 */
export function buildChapters(project: Project, minSeconds: number = CHAPTER_RULES.minSeconds): Chapter[] {
  const { sceneStarts, duration } = buildTimeline(project);
  const shown = (c: { start: number; end: number }) => Math.round(c.end) - Math.round(c.start);
  const chapters: Chapter[] = [];
  project.scenes.forEach((scene, index) => {
    const span = { start: sceneStarts[index]!, end: sceneStarts[index + 1] ?? duration };
    const last = chapters.at(-1);
    if (last && (shown(last) < minSeconds || shown(span) < minSeconds)) last.end = span.end;
    else chapters.push({ title: sceneHeading(scene, index), ...span });
  });
  return chapters;
}

/** Why a video page would ignore this list, or null when it will be shown. */
export function chapterProblem(chapters: readonly Chapter[]): string | null {
  const { minCount, minSeconds } = CHAPTER_RULES;
  if (chapters.length < minCount) return `Video pages show chapters only when there are at least ${minCount}, each ${minSeconds} seconds or longer. This video has ${chapters.length}.`;
  return null;
}

const two = (n: number) => String(n).padStart(2, '0');
function stamp(seconds: number, hours: boolean): string {
  const s = Math.max(0, Math.round(seconds));
  const rest = `${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  return hours ? `${Math.floor(s / 3600)}:${rest}` : rest.replace(/^0(?=\d)/, '');
}

/** Lines to paste into a video description, such as "0:00 Welcome". The first one always starts at 0:00. */
export function chapterList(chapters: readonly Chapter[]): string {
  const hours = chapters.some((c) => Math.round(c.start) >= 3600);
  // A description cannot hold angle brackets, and a line break would start a new chapter.
  return chapters.map((c, i) => `${stamp(i ? c.start : 0, hours)} ${oneLine(c.title.replace(/[<>]/g, '')) || `Chapter ${i + 1}`}`).join('\n');
}

/** A WebVTT chapter track for a player's chapter menu. */
export function chaptersVtt(chapters: readonly Chapter[]): string {
  return subtitleText(chapters.map((c, i) => ({ start: c.start, end: c.end, text: oneLine(c.title) || `Chapter ${i + 1}` })), true);
}
