import { afterEach, expect, test, vi } from 'vitest';
import { streamRecording, streamsToDisk } from '../src/recorder-stream.ts';

/** Only the parts of MediaRecorder the stream touches: listeners, and a way to emit a chunk. */
class FakeRecorder extends EventTarget {
  mimeType = 'video/mp4';
  emit(bytes: number[], type = 'video/mp4') {
    const event = new Event('dataavailable') as BlobEvent;
    Object.defineProperty(event, 'data', { value: new Blob([new Uint8Array(bytes)], { type }) });
    this.dispatchEvent(event);
  }
}

interface Entry { name: string; bytes: Uint8Array<ArrayBuffer>; lastModified: number; shortfall?: number }
let clock = 1_000;

class FakeWritable {
  #closed = false;
  #bytes: Uint8Array<ArrayBuffer>;
  writes: number[] = [];
  constructor(private readonly entry: Entry) { this.#bytes = entry.bytes.slice(); }
  async write(chunk: { type: 'write'; position: number; data: Blob }) {
    if (this.#closed) throw new Error('The stream is closed.');
    const bytes = new Uint8Array(await chunk.data.arrayBuffer());
    this.writes.push(chunk.position);
    const end = chunk.position + bytes.length;
    if (end > this.#bytes.length) {
      const grown = new Uint8Array(end);
      grown.set(this.#bytes);
      this.#bytes = grown;
    }
    this.#bytes.set(bytes, chunk.position);
  }
  async close() {
    if (this.#closed) throw new Error('The stream is closed.');
    this.#closed = true;
    this.entry.bytes = this.#bytes;
    this.entry.lastModified = ++clock;
  }
  async abort() { this.#closed = true; }
}

class FakeDirectory {
  readonly files = new Map<string, Entry>();
  async getFileHandle(name: string, options?: { create?: boolean }) {
    let entry = this.files.get(name);
    if (!entry) {
      if (!options?.create) throw new Error('NotFound');
      entry = { name, bytes: new Uint8Array(0) as Uint8Array<ArrayBuffer>, lastModified: ++clock };
      this.files.set(name, entry);
    }
    const file = entry;
    return {
      kind: 'file' as const,
      name,
      getFile: async () => new File([file.bytes.slice(0, file.bytes.length - (file.shortfall ?? 0))], file.name, { lastModified: file.lastModified }),
      createWritable: async () => new FakeWritable(file),
    };
  }
  async removeEntry(name: string) { if (!this.files.delete(name)) throw new Error('NotFound'); }
  async *values() {
    for (const entry of this.files.values()) {
      yield { kind: 'file' as const, name: entry.name, getFile: async () => new File([entry.bytes], entry.name, { lastModified: entry.lastModified }) };
    }
  }
}

function storage(directory: FakeDirectory, quota = 10_000_000_000, usage = 0) {
  vi.stubGlobal('FileSystemFileHandle', class {});
  vi.stubGlobal('navigator', { storage: {
    getDirectory: async () => ({ getDirectoryHandle: async () => directory }),
    estimate: async () => ({ quota, usage }),
  } });
  return directory;
}

afterEach(() => vi.unstubAllGlobals());

test('each chunk is appended at the length so far, and the file reads back in order', async () => {
  const directory = storage(new FakeDirectory());
  const recorder = new FakeRecorder();
  const stream = await streamRecording(recorder as unknown as MediaRecorder, 1024, 'video/mp4');
  recorder.emit([1, 2, 3]);
  recorder.emit([4, 5]);
  expect(stream.sink.byteLength).toBe(5);
  const file = await stream.finish('video/mp4');
  expect(file.type).toBe('video/mp4');
  expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 2, 3, 4, 5]);
  expect(streamsToDisk(stream)).toBe(true);
  expect([...directory.files.keys()][0]!.endsWith('.mp4')).toBe(true);
});

test('without private storage the chunks stay in memory and nothing breaks', async () => {
  vi.stubGlobal('navigator', {});
  const recorder = new FakeRecorder();
  const stream = await streamRecording(recorder as unknown as MediaRecorder, 1024, 'video/webm');
  expect(streamsToDisk(stream)).toBe(false);
  recorder.emit([9, 9]);
  const file = await stream.finish('video/webm');
  expect(file.size).toBe(2);
});

test('a recording that produced nothing is an error, not an empty file to save', async () => {
  vi.stubGlobal('navigator', {});
  const stream = await streamRecording(new FakeRecorder() as unknown as MediaRecorder, 1024, 'video/mp4');
  await expect(stream.finish('video/mp4')).rejects.toThrow(/empty recording/);
});

test('after detaching, a late chunk cannot land in a closed file', async () => {
  const directory = storage(new FakeDirectory());
  const recorder = new FakeRecorder();
  const stream = await streamRecording(recorder as unknown as MediaRecorder, 1024, 'video/mp4');
  recorder.emit([1]);
  await stream.finish('video/mp4');
  stream.detach();
  recorder.emit([2, 2, 2]);
  const stored = [...directory.files.values()][0]!;
  expect(stored.bytes.length).toBe(1);
});

test('a browser that writes fewer bytes than promised fails loudly instead of saving a short video', async () => {
  const directory = storage(new FakeDirectory());
  const recorder = new FakeRecorder();
  const stream = await streamRecording(recorder as unknown as MediaRecorder, 1024, 'video/mp4');
  recorder.emit([1, 2, 3, 4]);
  const entry = [...directory.files.values()][0]!;
  entry.shortfall = 2;
  await expect(stream.finish('video/mp4')).rejects.toThrow(/did not finish writing/);
});

test('discard leaves no file behind', async () => {
  const directory = storage(new FakeDirectory());
  const recorder = new FakeRecorder();
  const stream = await streamRecording(recorder as unknown as MediaRecorder, 1024, 'video/webm');
  recorder.emit([1, 2, 3]);
  await stream.discard();
  expect(directory.files.size).toBe(0);
});

test('private storage without writable files falls back to memory instead of failing halfway', async () => {
  vi.stubGlobal('FileSystemFileHandle', class {});
  vi.stubGlobal('navigator', { storage: {
    getDirectory: async () => ({ getDirectoryHandle: async () => ({
      getFileHandle: async (name: string) => ({ kind: 'file', name, getFile: async () => new File([], name) }),
      removeEntry: async () => undefined,
      values: async function* () {},
    }) }),
    estimate: async () => ({ quota: 10_000_000_000, usage: 0 }),
  } });
  const stream = await streamRecording(new FakeRecorder() as unknown as MediaRecorder, 1024, 'video/mp4');
  expect(streamsToDisk(stream)).toBe(false);
});

test('a quota too small to be worth trying falls back to memory', async () => {
  storage(new FakeDirectory(), 10_000, 9_500);
  const stream = await streamRecording(new FakeRecorder() as unknown as MediaRecorder, 100_000, 'video/mp4');
  expect(streamsToDisk(stream)).toBe(false);
});
