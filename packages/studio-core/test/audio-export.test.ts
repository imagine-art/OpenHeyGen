import { afterEach, expect, test, vi } from 'vitest';
import { createProject } from '../src/project.ts';
import { encodeAudioBufferWav } from '../src/audio.ts';
import { renderAudioProject } from '../src/render.ts';
import type { StudioStore } from '../src/api.ts';

vi.mock('../src/brand-fonts.ts', () => ({ loadBrand: async () => undefined }));
vi.mock('../src/compose.ts', () => ({
  assetKey: () => '', avatarKey: () => '', drawFrame: () => undefined,
  loadFrameFonts: async () => undefined, projectText: () => '', stillFrameKey: () => '',
}));
vi.mock('../src/permissions.ts', () => ({
  checkReferences: async () => undefined, references: () => [], permitted: () => true,
}));

const pcm = {
  numberOfChannels: 2,
  length: 2,
  sampleRate: 48_000,
  getChannelData(channel: number) {
    return channel === 0 ? Float32Array.from([-1, 0.5]) : Float32Array.from([1, -0.5]);
  },
} as AudioBuffer;

afterEach(() => vi.unstubAllGlobals());

test('writes a stereo PCM WAV with interleaved, clipped 16-bit samples', async () => {
  const blob = encodeAudioBufferWav(pcm);
  const bytes = new DataView(await blob.arrayBuffer());

  expect(blob.type).toBe('audio/wav');
  expect(bytes.byteLength).toBe(52);
  expect(new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()).slice(0, 4))).toBe('RIFF');
  expect(new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()).slice(8, 12))).toBe('WAVE');
  expect(bytes.getUint16(22, true)).toBe(2);
  expect(bytes.getUint32(24, true)).toBe(48_000);
  expect(bytes.getUint16(34, true)).toBe(16);
  expect(bytes.getInt16(44, true)).toBe(-32_768);
  expect(bytes.getInt16(46, true)).toBe(32_767);
  expect(bytes.getInt16(48, true)).toBe(16_384);
  expect(bytes.getInt16(50, true)).toBe(-16_384);
});

test('rejects WAV buffers that exceed the RIFF size limit', () => {
  const tooLarge = {
    numberOfChannels: 2, length: 0x4000_0000, sampleRate: 48_000,
    getChannelData: () => new Float32Array(0),
  } as unknown as AudioBuffer;
  expect(() => encodeAudioBufferWav(tooLarge)).toThrow(/too long/i);
});

test('renders a silent scene through the audio-only export path without touching visual assets', async () => {
  const project = createProject('16:9', 'Audio only');
  project.scenes[0]!.silentDurationSec = 1;
  project.scenes[0]!.avatarId = 'visual-only-presenter';
  const store = {
    avatars: { list: async () => [] },
    assets: { get: async () => undefined },
  } as unknown as StudioStore;
  const canvas = { width: 0, height: 0, getContext: () => ({}) };

  class FakeAudioContext {
    state = 'running';
    destination = {};
    async close() { this.state = 'closed'; }
  }
  class FakeOfflineAudioContext {
    destination = {};
    constructor(readonly channels: number, readonly length: number, readonly sampleRate: number) {}
    async startRendering() { return pcm; }
  }

  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('OfflineAudioContext', FakeOfflineAudioContext);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('document', { createElement: () => canvas });

  const result = await renderAudioProject({ store, project, signal: new AbortController().signal });
  expect(result.mimeType).toBe('audio/wav');
  expect(result.durationSec).toBe(1);
  expect(result.blob.size).toBe(52);
});
