import { expect, test } from 'vitest';
import { sceneDuration } from '../src/captions.ts';
import { stillFrameKey } from '../src/compose.ts';
import { createProject } from '../src/project.ts';
import { frameTimes, webpFrame } from '../src/encode.ts';
import { muxWebm } from '../src/webm-writer.ts';

test('the export clock includes the last partial frame and never rounds a cue down to the previous frame', () => {
  const frames = [...frameTimes(1.01)];
  expect(frames).toHaveLength(31);
  expect(frames[0]).toEqual({ timestamp: 0, duration: 33333 });
  expect(frames[1]).toEqual({ timestamp: 33333, duration: 33334 });
  expect(frames.at(-1)).toEqual({ timestamp: 1000000, duration: 10000 });
  expect([...frameTimes(4)]).toHaveLength(120);
  expect([...frameTimes(4)].filter((f) => f.timestamp >= 3000347 && f.timestamp < 3270711).map((f) => f.timestamp))
    .toEqual([3033333, 3066667, 3100000, 3133333, 3166667, 3200000, 3233333, 3266667]);
});

test('extended WebP frames omit container metadata and padding', () => {
  const bytes = new Uint8Array([
    ...Buffer.from('RIFF'), 28, 0, 0, 0, ...Buffer.from('WEBP'),
    ...Buffer.from('JUNK'), 1, 0, 0, 0, 7, 0,
    ...Buffer.from('VP8 '), 5, 0, 0, 0, 10, 20, 30, 40, 50, 0,
  ]);
  expect(webpFrame(bytes)).toEqual(new Uint8Array([10, 20, 30, 40, 50]));
  expect(() => webpFrame(bytes.subarray(0, 32))).toThrow();
  expect(() => webpFrame(new Uint8Array([1, 2, 3]))).toThrow();
});

test('the WebM seek index points to the beginning of each keyframe cluster', async () => {
  const data = new Uint8Array(123);
  const head = new Uint8Array([...Buffer.from('OpusHead'), 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0]);
  const blob = await muxWebm({
    width: 1280, height: 720, durationSec: 1.1, audio: { head, packets: Array(56).fill(new Uint8Array([1, 2])) },
    video: [{ ms: 0, key: true, data }, { ms: 500, key: false, data }, { ms: 1000, key: true, data }],
  });
  const bytes = Buffer.from(await blob.arrayBuffer());
  expect(blob.type).toBe('video/webm');
  const segment = bytes.indexOf(Buffer.from('18538067', 'hex')) + 4;
  const payload = segment + Math.clz32(bytes[segment]!) - 23;
  const cues = bytes.lastIndexOf(Buffer.from('1c53bb6b', 'hex'));
  const clusterId = Buffer.from('1f43b675', 'hex');
  const first = bytes.indexOf(clusterId, payload);
  const second = bytes.indexOf(clusterId, first + 4);
  expect(first).toBeGreaterThan(payload);
  expect(second).toBeGreaterThan(first);
  expect(cues).toBeGreaterThan(second);
  const offsets: number[] = [];
  for (let i = bytes.indexOf(0xf1, cues); i !== -1; i = bytes.indexOf(0xf1, i + 2)) {
    const size = bytes[i + 1]! & 127;
    offsets.push(payload + bytes.readUIntBE(i + 2, size));
    i += size;
  }
  expect(offsets).toEqual([first, second]);
});

test('still frames are reusable only until a layer, caption, spoken word or scene changes', () => {
  const project = createProject();
  project.captions.styleId = 'marker';
  const scene = project.scenes[0]!;
  scene.script = 'Hello world';
  scene.elements.push({ id: 'dot', type: 'shape', name: 'point', shape: 'circle', color: '#fff',
    x: 0, y: 0, w: 0.1, h: 0.1, from: 0.1, to: 0.2 });
  project.scenes.push({ ...scene, id: 'second' });
  const key = (position: number) => stillFrameKey(project, 0, position * sceneDuration(scene));
  expect(key(0.1)).toEqual(key(0.15));
  expect(key(0.05)).not.toEqual(key(0.15));
  expect(key(0.21)).not.toEqual(key(0.15));
  expect(key(0.25)).not.toEqual(key(0.75));
  expect(key(0)).not.toEqual(stillFrameKey(project, 1, 0));
  project.captions.styleId = 'plain';
  expect(key(0.25)).toEqual(key(0.75));
  project.captions.enabled = false;
  expect(key(0.25)).toEqual(key(0.75));
  // A layer that follows motion keys moves on every frame.
  scene.elements[0]!.from = 0; scene.elements[0]!.to = 1;
  expect(key(0.25)).toEqual(key(0.75));
  scene.elements[0]!.keyframes = [{ at: 0, dx: 0, dy: 0, scale: 1, opacity: 1, curve: 'linear' }, { at: 1, dx: 0.2, dy: 0, scale: 1, opacity: 1, curve: 'linear' }];
  expect(key(0.25)).not.toEqual(key(0.75));
});

const opts = {
  width: 720, height: 1280, durationSec: 0.3,
  audio: {
    head: new Uint8Array([...Buffer.from('OpusHead'), 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0]),
    packets: Array.from({ length: 16 }, () => new Uint8Array([1, 2])),
  },
  video: [{ ms: 0, key: true, data: new Uint8Array([10, 20]) }],
};

test('a still frame is held until its next cue, with Opus pre-skip and trailing padding accounted for', async () => {
  const file = Buffer.from(await (await muxWebm(opts)).arrayBuffer());
  expect(file.includes(Buffer.from([0x9b, 0x82, 0x01, 0x2c]))).toBe(true); // BlockDuration 300 ms
  const delay = file.indexOf(Buffer.from([0x56, 0xaa, 0x83]));
  expect(delay).toBeGreaterThan(0);
  expect(file.readUIntBE(delay + 3, 3)).toBe(6_500_000);
  const trim = file.indexOf(Buffer.from([0x75, 0xa2, 0x84]));
  expect(trim).toBeGreaterThan(0);
  expect(file.readInt32BE(trim + 3)).toBe(13_500_000);
});

test('incomplete tracks and invalid timestamps cannot produce an apparently successful export', async () => {
  await expect(muxWebm({ ...opts, video: [] })).rejects.toThrow(/keyframe/);
  await expect(muxWebm({ ...opts, video: [...opts.video, ...opts.video] })).rejects.toThrow(/timestamp/);
  await expect(muxWebm({ ...opts, audio: { ...opts.audio, head: new Uint8Array(10) } })).rejects.toThrow(/Opus/);
  await expect(muxWebm({ ...opts, audio: { ...opts.audio, packets: opts.audio.packets.slice(1) } })).rejects.toThrow(/soundtrack/);
  expect(() => [...frameTimes(Infinity)]).toThrow();
});
