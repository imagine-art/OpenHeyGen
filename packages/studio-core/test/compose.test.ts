import type { Project, SceneElement } from '@openheygen/contracts';
import { describe, expect, test } from 'vitest';
import { splitAudio, encodeWav, padAudio, type DecodedAudio } from '../src/audio.ts';
import { assetKey, avatarBox, avatarCrop, avatarKey, captionLines, containRect, coverCrop, drawFrame, fitText, layerFrame, isVisible, LINE_HEIGHT, readingOrder, wrapText } from '../src/compose.ts';
import { createProject, createScene } from '../src/project.ts';
import { pickRecordingType } from '../src/render.ts';
import { buildTimeline, clipIndexAt, speechRanges } from '../src/timeline.ts';
import { addWebmDuration } from '../src/webm.ts';

const frame = { width: 1280, height: 720 };
const measureAt = (size: number) => (t: string) => t.length * size * 0.5;

describe('layout', () => {
  test('full covers the frame without stretching', () => {
    const box = avatarBox({ mode: 'full', radius: 0, x: 0.5, y: 0.5, scale: 1 }, frame);
    expect(box).toMatchObject({ x: 0, y: 0, ...frame, radius: 0 });
    const crop = avatarCrop({ mode: 'full', radius: 0, x: 0.5, y: 0.5, scale: 1 }, { width: 600, height: 900 }, box);
    expect(crop.width / crop.height).toBeCloseTo(16 / 9); expect(crop.width).toBe(600); expect(crop.y).toBeGreaterThanOrEqual(0); expect(crop.y + crop.height).toBeLessThanOrEqual(900);
  });
  test('circle is round and centred on x and y', () => {
    const b = avatarBox({ mode: 'circle', radius: 0, x: 0.25, y: 0.75, scale: 1 }, frame);
    expect(b.width).toBe(b.height); expect(b.radius).toBe(b.width / 2); expect(b.x + b.width / 2).toBe(320); expect(b.y + b.height / 2).toBe(540);
  });
  test('closeup shows less of the photo', () => {
    const layout = { radius: 0, x: 0.5, y: 0.5, scale: 1 }; const media = { width: 1000, height: 1000 };
    expect(avatarCrop({ ...layout, mode: 'closeup' }, media, frame).width).toBeLessThan(avatarCrop({ ...layout, mode: 'full' }, media, frame).width);
  });
  test('cover and contain', () => {
    expect(coverCrop({ width: 200, height: 100 }, { width: 50, height: 50 })).toEqual({ x: 50, y: 0, width: 100, height: 100 });
    expect(containRect({ width: 200, height: 100 }, { x: 10, y: 10, width: 100, height: 100 })).toEqual({ x: 10, y: 35, width: 100, height: 50 });
  });
  test('visibility', () => {
    const e = { from: 0.2, to: 0.8 } as SceneElement;
    expect([0.1, 0.2, 0.79, 0.8].map((f) => isVisible(e, f))).toEqual([false, true, true, false]);
    expect(isVisible({ ...e, to: 1 }, 1)).toBe(true); expect(isVisible({ ...e, hidden: true }, 0.5)).toBe(false);
  });
});

describe('text', () => {
  test('wraps words and keeps line breaks', () => { expect(wrapText('aa bb cc\ndd', 25, measureAt(10))).toEqual({ lines: ['aa bb', 'cc', 'dd'], broken: false }); });
  test.each(['short', 'a longer line of text that needs many rows to fit', 'x'.repeat(200), '今天天气很好我们去公园散步然后回家吃饭'])('never overflows: %s', (text) => {
    const box = { width: 120, height: 60 }; const { size, lines } = fitText(text, box, 40, measureAt);
    expect(lines.length * size * LINE_HEIGHT).toBeLessThanOrEqual(box.height + 0.1);
    for (const l of lines) expect(measureAt(size)(l)).toBeLessThanOrEqual(box.width);
  });
  test('caption lines use spaces only where the script does', () => {
    expect(captionLines(['ab', 'cd'], 100, measureAt(10))[0]!.width).toBe(25); expect(captionLines(['今天', '天气'], 100, measureAt(10))[0]!.width).toBe(20);
  });
});

/** Records canvas calls, so paint order can be checked without a browser. */
function recorder() {
  const log: string[] = [];
  const target: Record<string, unknown> = { canvas: { width: 640, height: 360 }, measureText: (t: string) => ({ width: t.length * 10 }) };
  const ctx = new Proxy(target, {
    get: (t, k: string) => t[k] ?? ((...a: unknown[]) => { log.push(k === 'drawImage' ? `image:${(a[0] as { name: string }).name}` : k === 'fillText' ? `text:${String(a[0])}` : k === 'setTransform' ? `scale:${String(a[0])}` : k); }),
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
}
test('the frame painter clears a manually timed caption at its exact end', () => {
  const scene = { ...createScene(), audioAssetId: 'voice', script: 'First. Second.',
    captionTiming: { durationSec: 5, ranges: [{ start: 0.5, end: 1 }, { start: 1.2, end: 3 }] } };
  const project = { ...createProject('9:16'), scenes: [scene], aiLabel: false };
  const wordsAt = (time: number) => {
    const { ctx, log } = recorder();
    drawFrame(ctx, project, 0, time, new Map());
    return log.filter((item) => item.startsWith('text:'));
  };
  expect(wordsAt(0.5)).toEqual(['text:First.']);
  expect(wordsAt(1)).toEqual([]);
  expect(wordsAt(1.2)).toEqual(['text:Second.']);
  expect(wordsAt(3)).toEqual([]);
});

/** The caption words of one frame from left to right, with the direction each was painted in. */
function captionOnScreen(script: string) {
  const painted: Array<{ word: string; x: number; direction: unknown }> = [];
  const target: Record<string, unknown> = { canvas: { width: 1280, height: 720 }, measureText: (t: string) => ({ width: t.length * 10 }) };
  const ctx = new Proxy(target, {
    get: (t, k: string) => t[k] ?? ((...a: unknown[]) => { if (k === 'fillText') painted.push({ word: String(a[0]), x: Number(a[1]), direction: t.direction }); }),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  drawFrame(ctx, { ...createProject('16:9'), aiLabel: false, scenes: [{ ...createScene(), script }] }, 0, 0.1, new Map());
  painted.sort((a, b) => a.x - b.x);
  return { words: painted.map((p) => p.word), direction: (word: string) => painted.find((p) => p.word === word)!.direction };
}
describe('captions that mix reading directions', () => {
  test('an English name inside Hebrew reads left to right', () => {
    const { words, direction } = captionOnScreen('אני אוהב New York מאוד');
    expect(words).toEqual(['מאוד', 'New', 'York', 'אוהב', 'אני']);
    expect([direction('New'), direction('אני')]).toEqual(['ltr', 'rtl']);
  });
  test('Arabic after an English first word reads right to left', () => {
    expect(captionOnScreen('Google يساعدنا في البحث').words).toEqual(['Google', 'البحث', 'في', 'يساعدنا']);
  });
  test('a number stays with the name before it', () => {
    expect(captionOnScreen('اشتريت iPhone 15 أمس').words).toEqual(['أمس', 'iPhone', '15', 'اشتريت']);
  });
  test('a number between Arabic words follows the line', () => {
    expect(captionOnScreen('عام 2024 جديد').words).toEqual(['جديد', '2024', 'عام']);
    expect(captionOnScreen('Hello مرحبا 15 عالم end').words).toEqual(['Hello', 'عالم', '15', 'مرحبا', 'end']);
  });
  test('a lone mark joins the words around it only when they agree', () => {
    expect(captionOnScreen('قال Tom & Jerry هنا').words).toEqual(['هنا', 'Tom', '&', 'Jerry', 'قال']);
    expect(captionOnScreen('قال Tom & هنا').words).toEqual(['هنا', '&', 'Tom', 'قال']);
  });
  test('a caption in one direction is placed as before', () => {
    expect(captionOnScreen('One two three').words).toEqual(['One', 'two', 'three']);
    expect(captionOnScreen('مرحبا بكم جميعا').words).toEqual(['جميعا', 'بكم', 'مرحبا']);
  });
  test('a run that reads against the line keeps the space it had', () => {
    const line = captionLines(['אני', 'New', 'York', 'מאוד'], 1000, measureAt(10))[0]!;
    const placed = readingOrder(line, ['אני', 'New', 'York', 'מאוד'], true);
    expect(placed.map((w) => w.x)).toEqual([0, 45, 20, 65]);
    expect(placed.map((w) => w.rtl)).toEqual([true, false, false, true]);
  });
});

test('drawFrame paints background, avatar, elements, captions, then the AI label', () => {
  const el = { x: 0.1, y: 0.1, w: 0.5, h: 0.3, from: 0, to: 1 };
  const project: Project = { ...createProject(), scenes: [{ ...createScene(), script: 'Hello', background: { kind: 'image', assetId: 'bg' }, elements: [
    { ...el, id: '1', name: 'i', type: 'image', assetId: 'logo' }, { ...el, id: '2', name: 't', type: 'text', text: 'Title', color: '#fff', size: 40, weight: 800, align: 'left' },
    { ...el, id: '3', name: 'late', type: 'image', assetId: 'late', from: 0.9 }] }] };
  const { ctx, log } = recorder();
  const picture = (name: string) => [name, { name, width: 100, height: 100 }] as const;
  const images = new Map([picture(assetKey('bg')), picture(assetKey('logo')), picture(assetKey('late')), picture(avatarKey(0))]);
  drawFrame(ctx, project, 0, 0.1, images as unknown as Map<string, CanvasImageSource>);
  expect(log.filter((l) => /^(image|text|scale):/.test(l))).toEqual(['scale:0.5', 'image:asset:bg', 'image:avatar:0', 'image:asset:logo', 'text:Title', 'text:Hello', 'text:AI-generated']);
  const off = recorder(); drawFrame(off.ctx, { ...project, aiLabel: false }, 0, 0.1, new Map()); expect(off.log).not.toContain('text:AI-generated');
  expect(log.filter((l) => l === 'save').length).toBe(log.filter((l) => l === 'restore').length);
  expect(() => drawFrame(ctx, project, 9, 0, new Map())).not.toThrow();
});

test.each([['this is it', 'THIS IS IT'], ['iki ağaç', 'İKİ AĞAÇ'], ['straße', 'STRASSE']])('capitals in captions follow the script, not the browser: %s', (script, shown) => {
  const usual = String.prototype.toLocaleUpperCase;
  // A browser set to Turkish
  String.prototype.toLocaleUpperCase = function (locale) { return usual.call(this, locale ?? 'tr'); };
  try {
    const project: Project = { ...createProject(), captions: { enabled: true, styleId: 'poster', y: 0.8 }, scenes: [{ ...createScene(), script }] };
    const { ctx, log } = recorder(); drawFrame(ctx, project, 0, 0.1, new Map());
    expect(log.filter((l) => l.startsWith('text:') && l !== 'text:AI-generated').map((l) => l.slice(5)).join(' ')).toBe(shown);
  } finally { String.prototype.toLocaleUpperCase = usual; }
});

test('timeline adds up and finds clips', () => {
  const segment = (durationSec: number) => ({ audioAssetId: 'a', videoAssetId: null, durationSec });
  const take = { inputHash: '', segments: [segment(2), segment(3)], words: [{ text: 'a', start: 0, end: 1 }, { text: 'b', start: 4, end: 5 }], durationSec: 5, createdAt: 1, talkingPhotoProviderId: null };
  const project = { ...createProject(), scenes: [{ ...createScene(), take }, createScene(), { ...createScene(), take }] };
  const t = buildTimeline(project);
  expect(t.duration).toBe(12); expect(t.sceneStarts).toEqual([0, 5, 7]); expect(t.clips.map((c) => c.start)).toEqual([0, 2, 5, 7, 9]);
  expect([0, 1.9, 2, 6, 99].map((s) => clipIndexAt(t, s))).toEqual([0, 0, 1, 2, 4]);
  expect(speechRanges(project)).toEqual([{ start: 0, end: 1 }, { start: 4, end: 5 }, { start: 7, end: 8 }, { start: 11, end: 12 }]);
});

describe('audio', () => {
  const audio = (seconds: number, quietAt: number[] = []): DecodedAudio => {
    const samples = new Float32Array(seconds * 1000).fill(0.5);
    for (const q of quietAt) samples.fill(0, q * 1000 - 100, q * 1000 + 100);
    return { samples, sampleRate: 1000, durationSec: seconds };
  };
  test('splits at quiet points and keeps every sample', () => {
    const parts = splitAudio(audio(25, [8, 16]), 10, 2);
    expect(parts.map((p) => Math.round(p.durationSec))).toEqual([8, 8, 9]); expect(parts.reduce((n, p) => n + p.samples.length, 0)).toBe(25_000);
  });
  test('never leaves a tail that is too short', () => { for (const s of [10.5, 11, 20.2, 31]) for (const p of splitAudio(audio(s), 10, 3)) { expect(p.durationSec).toBeLessThanOrEqual(10); expect(p.durationSec).toBeGreaterThanOrEqual(3); } });
  test('pads with silence and writes a valid WAV', async () => {
    const padded = padAudio(audio(1), 2); expect(padded.durationSec).toBe(2); expect(padded.samples[1500]).toBe(0);
    const view = new DataView(await encodeWav(padded).arrayBuffer());
    expect(view.byteLength).toBe(4044); expect(view.getUint32(24, true)).toBe(1000); expect(view.getUint32(40, true)).toBe(4000); expect(view.getInt16(44, true)).toBe(16383);
  });
});

test('prefers mp4, then webm', () => {
  expect(pickRecordingType(() => true)).toContain('mp4'); expect(pickRecordingType((t) => t.includes('webm'))).toContain('webm'); expect(pickRecordingType(() => false)).toBeNull();
});
test('adds a duration to an open WebM recording', async () => {
  const bytes = [0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255, 0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40, 0x1f, 0x43, 0xb6, 0x75, 0xff];
  const out = new DataView(await (await addWebmDuration(new Blob([new Uint8Array(bytes)], { type: 'video/webm' }), 12.5)).arrayBuffer());
  expect(out.byteLength).toBe(bytes.length + 11 + 3); expect(out.getUint32(21)).toBe(0x10000000 + 18);
  expect(out.getUint16(25)).toBe(0x4489); expect(out.getFloat64(28)).toBe(12_500); expect(out.getUint32(43)).toBe(0x1f43b675);
  const other = new Blob(['not webm']); expect(await addWebmDuration(other, 1)).toBe(other);
});

test('layer effects respect entrance, exit, opacity, short scenes and slow zoom', () => {
  const fx = { enter: 'rise', exit: 'slide', opacity: 0.7, zoom: true, transitionMs: 600 } as const;
  expect(layerFrame({}, 0, 3)).toEqual({ alpha: 1, x: 0, y: 0, scale: 1 });
  expect(layerFrame(fx, 0, 1)).toMatchObject({ alpha: 0, y: 0.1 });
  expect(layerFrame(fx, 0.5, 1)).toMatchObject({ alpha: 0.7, scale: 1.06 });
  expect(layerFrame(fx, 1, 1)).toMatchObject({ alpha: 0, x: 0.105 });
  expect(layerFrame({ enter: 'grow' }, 0, 1).scale).toBeLessThan(1);
});

test('an explicit export format never falls back to a differently named container',()=>{
  expect(pickRecordingType(()=>true,'mp4')).toMatch(/^video\/mp4/);
  expect(pickRecordingType(()=>true,'webm')).toMatch(/^video\/webm/);
  expect(pickRecordingType(type=>type.includes('mp4'),'webm')).toBeNull();
  expect(pickRecordingType(type=>type.includes('webm'),'mp4')).toBeNull();
});

test('the team watermark stays on the final frame even if AI labeling is disabled',()=>{
  const {ctx,log}=recorder();
  const project={...createProject(),brandWatermark:'Demo team',aiLabel:false};
  drawFrame(ctx,project,0,0.1,new Map());
  expect(log.filter(l=>l.startsWith('text:')).at(-1)).toBe('text:Demo team');
  expect(log).not.toContain('text:AI-generated');
});
