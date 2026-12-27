import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { sceneInputHash } from '../src/hash.ts';
import { createProject } from '../src/project.ts';
import { createPreview } from '../src/render.ts';
import { openStore } from '../src/store.ts';
import { seed } from './helpers.ts';

interface Source { playbackRate: { value: number }; started: number[]; stopped: number[] }
let clock: { currentTime: number }; let sources: Source[]; let frame: () => void;

beforeEach(() => {
  sources = [];
  const param = () => ({ value: 1, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {} });
  const node = () => ({ connect() {}, disconnect() {} });
  vi.stubGlobal('AudioContext', class {
    state = 'running'; outputLatency = 0; destination = {}; private t = 0; private fixed: number | null = null;
    constructor() { clock = this; }
    // The clock moves a little on every read until a test sets it, so the player sees that sound has started.
    get currentTime() { return this.fixed ?? (this.t += 0.001); }
    set currentTime(v: number) { this.fixed = v; }
    resume = async () => {}; suspend = async () => {}; close = async () => {};
    decodeAudioData = async () => ({ duration: 6 });
    createGain() { return { ...node(), gain: param() }; }
    createBufferSource() {
      const s = { ...node(), buffer: null, loop: false, playbackRate: { value: 1 }, started: [] as number[], stopped: [] as number[],
        start(...a: number[]) { s.started = a; }, stop(...a: number[]) { s.stopped = a; } };
      sources.push(s); return s;
    }
  });
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frame = fn; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());

/** Draws nothing: every method does nothing and every measurement is zero. */
const paint = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => ({ width: 0, addColorStop() {} })), set: (t, k, v) => { t[k as string] = v; return true; } });
const canvas = { width: 0, height: 0, getContext: () => paint } as unknown as HTMLCanvasElement;

async function preview(onTime?: (sec: number) => void) {
  const store = await openStore(`speed-${Math.random()}`);
  const audio = await store.addAsset({ kind: 'audio', name: 'a', blob: new Blob(['a']) });
  const scene = await seed(store);
  scene.take = { segments: [{ audioAssetId: audio.id, videoAssetId: null, durationSec: 6 }], words: [], durationSec: 6, talkingPhotoProviderId: 'face-a', inputHash: await sceneInputHash(scene, '480p', 'face-a'), createdAt: 1 };
  return createPreview(canvas, { ...createProject(), scenes: [scene] }, store, onTime);
}

test('at 2x the voice and the playhead both move twice as fast', async () => {
  let time = 0;
  const handle = await preview((sec) => { time = sec; });
  await handle.setRate(2);
  await handle.play();
  const voice = sources.at(-1)!; const at = voice.started[0]!;
  expect(voice.playbackRate.value).toBe(2);
  clock.currentTime = at + 1; frame();
  expect(time).toBeCloseTo(2);
  handle.destroy();
});

test('changing speed while playing carries on from the same moment', async () => {
  let time = 0;
  const handle = await preview((sec) => { time = sec; });
  await handle.play();
  const first = sources.at(-1)!;
  clock.currentTime = first.started[0]! + 2; frame();
  const changing = handle.setRate(0.5);
  clock.currentTime += 0.001;
  // The new start waits for the clock to move, as play() does.
  const timer = setInterval(() => { clock.currentTime += 0.001; }, 5);
  await changing; clearInterval(timer);
  const next = sources.at(-1)!;
  expect(first.stopped).toEqual([]);
  expect(next).not.toBe(first);
  expect(next.playbackRate.value).toBe(0.5);
  expect(next.started[1]).toBeCloseTo(2);
  clock.currentTime = next.started[0]! + 2; frame();
  expect(time).toBeCloseTo(3);
  handle.destroy();
});

test('a speed that makes no sense is ignored', async () => {
  const handle = await preview();
  for (const bad of [0, -1, Number.NaN, Infinity]) await handle.setRate(bad);
  await handle.play();
  expect(sources.at(-1)!.playbackRate.value).toBe(1);
  handle.destroy();
});
