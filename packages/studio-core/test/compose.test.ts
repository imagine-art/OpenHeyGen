import type { LayerMotion, Project, SceneElement } from '@openheygen/contracts';
import { describe, expect, test } from 'vitest';
import { splitAudio, encodeWav, padAudio, type DecodedAudio } from '../src/audio.ts';
import { assetKey, avatarBox, avatarCrop, avatarKey, captionLines, containRect, coverCrop, drawFrame, fitText, LINE_HEIGHT, wrapText } from '../src/compose.ts';
import { isVisible, rebaseCues, scriptTrack } from '../src/layer-timing.ts';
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

test('a moving layer is painted out of place, and still puts it back for thumbnails', () => {
  const el = { x: 0.25, y: 0.25, w: 0.5, h: 0.5, from: 0, to: 1, id: 'm', name: 'm', type: 'image' as const, assetId: 'logo' };
  const images = new Map([[assetKey('logo'), { name: 'logo', width: 100, height: 100 }]]) as unknown as Map<string, CanvasImageSource>;
  const paint = (motion: LayerMotion | undefined, time: number, still = false) => {
    const { ctx, log } = recorder(); const alphas: number[] = []; const moves: number[][] = [];
    const draw = ctx.drawImage; Object.assign(ctx, { translate: (...a: number[]) => { moves.push(a); }, drawImage: (...a: unknown[]) => { alphas.push(ctx.globalAlpha); (draw as (...x: unknown[]) => void)(...a); } });
    drawFrame(ctx, { ...createProject(), scenes: [{ ...createScene(), elements: [{ ...el, ...(motion ? { motion } : {}) }] }] }, 0, time, images, { still });
    expect(log.filter((l) => l === 'save').length).toBe(log.filter((l) => l === 'restore').length);
    return { alphas, moves };
  };
  const fade: LayerMotion = { in: { effect: 'fade', seconds: 1 } };
  expect(paint(fade, 0).alphas).toEqual([]); expect(paint(fade, 0.5).alphas[0]).toBeCloseTo(0.875); expect(paint(fade, 1.2).alphas).toEqual([1]);
  expect(paint(fade, 0, true)).toEqual({ alphas: [1], moves: [] }); expect(paint(undefined, 0)).toEqual({ alphas: [1], moves: [] });
  const [to] = paint({ in: { effect: 'slide', side: 'left', seconds: 1 } }, 0).moves; expect(to![0]).toBeCloseTo((0.5 - 0.75) * 1280); expect(to![1]).toBeCloseTo(360);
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

test('photo cues paint on the same spoken word before and after a script insertion', () => {
  const s = createScene();
  s.script = 'The bird flew home.';
  s.elements.push({ id: 'bird', name: 'bird', type: 'image', assetId: 'pic', x: 0.2, y: 0.2, w: 0.3, h: 0.4, from: 0, to: 1, cue: { start: 1, end: 1 } });
  const picture = { name: 'bird', width: 128, height: 128 } as unknown as CanvasImageSource;
  for (const scene of [s, rebaseCues(s, { ...s, script: 'The sun rose. Winter ended. ' + s.script })]) {
    const project = { ...createProject(), scenes: [scene] };
    for (const word of scriptTrack(scene).words) {
      const { ctx, log } = recorder();
      drawFrame(ctx, project, 0, (word.start + word.end) / 2, { get: (key) => key === assetKey('pic') ? picture : undefined });
      expect(log.includes('image:bird')).toBe(word.text === 'bird');
    }
  }
});
