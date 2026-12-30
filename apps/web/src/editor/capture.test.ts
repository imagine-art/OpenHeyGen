import { afterEach, expect, test, vi } from 'vitest';
import { mixAudioTracks } from './capture.ts';

afterEach(() => vi.unstubAllGlobals());

function audioTrack() {
  return { kind: 'audio', readyState: 'live', stop: vi.fn() } as unknown as MediaStreamTrack;
}

class FakeMediaStream {
  constructor(private readonly tracks: MediaStreamTrack[]) {}
  getAudioTracks() { return this.tracks.filter(track => track.kind === 'audio'); }
  getTracks() { return this.tracks; }
}

test('mixes two audio sources into one track and releases the Web Audio graph', async () => {
  const output = audioTrack();
  const destination = { stream: new FakeMediaStream([output]) as unknown as MediaStream };
  const sources: Array<{ connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const contexts: FakeAudioContext[] = [];
  class FakeAudioContext {
    state: AudioContextState = 'running';
    resume = vi.fn(async () => {});
    createMediaStreamDestination = vi.fn(() => destination as unknown as MediaStreamAudioDestinationNode);
    createMediaStreamSource = vi.fn(() => {
      const source = { connect: vi.fn(), disconnect: vi.fn() };
      sources.push(source);
      return source as unknown as MediaStreamAudioSourceNode;
    });
    close = vi.fn(async () => { this.state = 'closed'; });
    constructor() { contexts.push(this); }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('MediaStream', FakeMediaStream);

  const first = audioTrack();
  const second = audioTrack();
  const mixed = await mixAudioTracks([first, second]);

  expect(mixed.track).toBe(output);
  expect(contexts).toHaveLength(1);
  expect(contexts[0]!.createMediaStreamSource).toHaveBeenCalledTimes(2);
  expect(sources.every(source => source.connect.mock.calls.length === 1)).toBe(true);

  mixed.dispose();
  expect(sources.every(source => source.disconnect.mock.calls.length === 1)).toBe(true);
  expect(output.stop).toHaveBeenCalledOnce();
  expect(contexts[0]!.close).toHaveBeenCalledOnce();
});

test('passes through a single audio source without creating an AudioContext', async () => {
  const source = audioTrack();
  const mixed = await mixAudioTracks([source]);
  expect(mixed.track).toBe(source);
  mixed.dispose();
  expect(source.stop).not.toHaveBeenCalled();
});

test('closes an already-created mixer context when recording is cancelled before mixing', async () => {
  const close = vi.fn(async () => {});
  const context = { state: 'running', close } as unknown as AudioContext;
  const controller = new AbortController();
  controller.abort();

  await expect(mixAudioTracks([audioTrack(), audioTrack()], controller.signal, context)).rejects.toBe(controller.signal.reason);
  expect(close).toHaveBeenCalledOnce();
});
