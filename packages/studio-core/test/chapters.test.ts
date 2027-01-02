import type { Project, Scene, TextElement } from '@openheygen/contracts';
import { describe, expect, test } from 'vitest';
import { buildChapters, chapterList, chapterProblem, chaptersVtt, sceneHeading } from '../src/chapters.ts';
import { createProject, createScene } from '../src/project.ts';

const scene = (seconds: number, script = '', patch: Partial<Scene> = {}): Scene => ({
  ...createScene(), script,
  take: { inputHash: '', segments: [], words: [], durationSec: seconds, createdAt: 0, talkingPhotoProviderId: null }, ...patch,
});
const project = (...scenes: Scene[]): Project => ({ ...createProject(), scenes });
const text = (words: string, patch: Partial<TextElement> = {}): TextElement => ({
  id: words, name: words, type: 'text', text: words, x: 0, y: 0, w: 1, h: 0.2, from: 0, to: 1, color: '#000', size: 40, weight: 600, align: 'left', ...patch,
});
const tenths = (n: number) => Math.round(n * 10) / 10;
const starts = (p: Project, min?: number) => buildChapters(p, min).map((c) => [tenths(c.start), tenths(c.end)]);

describe('scene headings', () => {
  test('use the first sentence of the narration without its full stop', () => {
    expect(sceneHeading(scene(5, 'Welcome to the tour. Today we look at three rooms.'), 0)).toBe('Welcome to the tour');
    expect(sceneHeading(scene(5, '  Ready to start?\nLet us go.'), 0)).toBe('Ready to start?');
    expect(sceneHeading(scene(5, '你好。今天我们看三个房间。'), 0)).toBe('你好');
  });
  test('do not stop at a title or at initials', () => {
    expect(sceneHeading(scene(5, 'Dr. Khan explains the U.S. launch. Then questions.'), 0)).toBe('Dr. Khan explains the U.S. launch');
  });
  test('prefer the largest title on screen over the narration', () => {
    const layers = [text('small print', { size: 20 }), text('Pricing', { weight: 800 }), text('Our\n  2027 plan', { size: 64 }), text('Hidden', { size: 90, hidden: true })];
    expect(sceneHeading(scene(5, 'This part is about money.', { elements: layers }), 0)).toBe('Our 2027 plan');
    expect(sceneHeading(scene(5, 'This part is about money.', { elements: [text('a caption', { font: 'Label', weight: 800 })] }), 0)).toBe('This part is about money');
  });
  test('stay short and end on a whole word', () => {
    const long = 'This opening line keeps going for a very long time without ever reaching a full stop or a pause';
    const heading = sceneHeading(scene(5, long), 0);
    expect(heading).toBe('This opening line keeps going for a very long time without…');
    expect(sceneHeading(scene(5, 'a'.repeat(200)), 0)).toBe('a'.repeat(60) + '…');
    expect(sceneHeading(scene(5, '👨‍👩‍👧‍👦'.repeat(70)), 0)).toBe('👨‍👩‍👧‍👦'.repeat(60) + '…');
  });
  test('number a scene that says and shows nothing', () => {
    expect(sceneHeading(scene(5), 2)).toBe('Scene 3');
  });
});

describe('buildChapters', () => {
  test('starts one chapter at every scene that is long enough', () => {
    const chapters = buildChapters(project(scene(12, 'Welcome.'), scene(20.4, 'The plan.'), scene(15, 'Goodbye.')));
    expect(chapters).toEqual([
      { title: 'Welcome', start: 0, end: 12 }, { title: 'The plan', start: 12, end: 32.4 }, { title: 'Goodbye', start: 32.4, end: 47.4 },
    ]);
  });
  test('lets a short scene continue the chapter before it', () => {
    expect(starts(project(scene(12), scene(4), scene(3), scene(30), scene(5)))).toEqual([[0, 19], [19, 54]]);
  });
  test('joins the opening scenes until the first chapter is long enough', () => {
    const chapters = buildChapters(project(scene(3, 'Hook.'), scene(4, 'Logo.'), scene(6, 'Hello.'), scene(14, 'Part one.')));
    expect(chapters.map((c) => [c.title, c.start, c.end])).toEqual([['Hook', 0, 13], ['Part one', 13, 27]]);
  });
  test('measures a chapter in the whole seconds the list shows', () => {
    // 9.6 seconds from the start reads as 0:00 to 0:10.
    expect(starts(project(scene(9.6), scene(10.4), scene(10)))).toEqual([[0, 9.6], [9.6, 20], [20, 30]]);
    // The same 9.6 seconds from 0:10.6 reads as 0:11 to 0:20, which is only nine.
    expect(starts(project(scene(10.6), scene(9.6), scene(12)))).toEqual([[0, 20.2], [20.2, 32.2]]);
  });
  test('keeps every second of the video in exactly one chapter', () => {
    const lengths = [2.5, 11, 0.4, 7.7, 19, 3, 3, 3, 3, 40, 1];
    const chapters = buildChapters(project(...lengths.map((s) => scene(s))));
    expect(chapters[0]!.start).toBe(0);
    expect(chapters.at(-1)!.end).toBeCloseTo(lengths.reduce((a, b) => a + b));
    chapters.forEach((c, i) => {
      if (i) expect(c.start).toBe(chapters[i - 1]!.end);
      expect(Math.round(c.end) - Math.round(c.start)).toBeGreaterThanOrEqual(10);
    });
  });
  test('takes another limit, and one chapter when nothing is long enough', () => {
    expect(starts(project(scene(4), scene(4), scene(4)), 4)).toEqual([[0, 4], [4, 8], [8, 12]]);
    expect(starts(project(scene(2), scene(2)))).toEqual([[0, 4]]);
    expect(buildChapters(project())).toEqual([]);
  });
});

describe('chapter files', () => {
  const chapters = [{ title: 'Welcome', start: 0, end: 12 }, { title: 'Tips & <b>tricks</b>', start: 12, end: 71.6 }, { title: ' Two\nlines ', start: 71.6, end: 125 }];
  test('list for a description starts at 0:00 and has no angle brackets', () => {
    expect(chapterList(chapters)).toBe('0:00 Welcome\n0:12 Tips & btricks/b\n1:12 Two lines');
    expect(chapterList([{ title: 'Late start', start: 0.6, end: 30 }])).toBe('0:00 Late start');
  });
  test('list shows hours on every line once a chapter starts after the first hour', () => {
    const long = [{ title: 'A', start: 0, end: 754 }, { title: 'B', start: 754, end: 3725 }, { title: '', start: 3725, end: 4000 }];
    expect(chapterList(long)).toBe('0:00:00 A\n0:12:34 B\n1:02:05 Chapter 3');
  });
  test('WebVTT chapter track', () => {
    expect(chaptersVtt(chapters)).toBe([
      'WEBVTT', '', '1', '00:00:00.000 --> 00:00:12.000', 'Welcome', '',
      '2', '00:00:12.000 --> 00:01:11.600', 'Tips &amp; &lt;b&gt;tricks&lt;/b&gt;', '',
      '3', '00:01:11.600 --> 00:02:05.000', 'Two lines', '',
    ].join('\n'));
    expect(chaptersVtt([])).toBe('');
  });
  test('says when a video page would ignore the list', () => {
    expect(chapterProblem(chapters)).toBeNull();
    expect(chapterProblem(chapters.slice(0, 2))).toMatch(/at least 3.*This video has 2\./);
  });
});
