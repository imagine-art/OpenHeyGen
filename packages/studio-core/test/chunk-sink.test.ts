import { expect, test } from 'vitest';
import { MemoryChunkSink, extensionFor } from '../src/chunk-sink.ts';

const blob = (bytes: number[], type = 'video/webm') => new Blob([new Uint8Array(bytes)], { type });

test('chunks are kept in the order the recorder produced them', async () => {
  const sink = new MemoryChunkSink();
  sink.push(blob([1, 2]));
  sink.push(blob([3]));
  sink.push(blob([4, 5, 6]));
  expect(sink.byteLength).toBe(6);
  const file = await sink.finish('video/webm');
  expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 2, 3, 4, 5, 6]);
});

test('an empty chunk is not counted, because MediaRecorder sends them while paused', async () => {
  const sink = new MemoryChunkSink();
  sink.push(blob([]));
  sink.push(blob([7]));
  expect(sink.byteLength).toBe(1);
  const file = await sink.finish('video/mp4');
  expect(file.size).toBe(1);
});

test('finishing twice does not hand out the same bytes again', async () => {
  const sink = new MemoryChunkSink();
  sink.push(blob([1]));
  await sink.finish('video/webm');
  const second = await sink.finish('video/webm');
  expect(second.size).toBe(0);
});

test('discard throws the recording away', async () => {
  const sink = new MemoryChunkSink();
  sink.push(blob([1, 2, 3]));
  await sink.discard();
  expect(sink.byteLength).toBe(0);
  expect((await sink.finish('video/webm')).size).toBe(0);
});

test('the container decides the file extension', () => {
  expect(extensionFor('video/mp4;codecs=avc1.42E01F,mp4a.40.2')).toBe('mp4');
  expect(extensionFor('video/webm;codecs=vp9,opus')).toBe('webm');
});
