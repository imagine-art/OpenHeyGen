import { afterEach, expect, test, vi } from 'vitest';
import { DiskExport, MemorySink, diskExportsSupported, openDiskExport, type Bytes } from '../src/export-sink.ts';

interface Entry { name: string; bytes: Bytes; lastModified: number; shortfall?: number }
let clock = 1_000;

/** The parts of private storage the export uses: positioned writes, a commit, a listing and a delete. */
class FakeWritable {
  #closed = false;
  #bytes: Bytes;
  constructor(private readonly entry: Entry) { this.#bytes = entry.bytes.slice(); }
  async write(chunk: { type: 'write'; position: number; data: Bytes }) {
    if (this.#closed) throw new Error('The stream is closed.');
    const end = chunk.position + chunk.data.length;
    if (end > this.#bytes.length) {
      const grown = new Uint8Array(end);
      grown.set(this.#bytes);
      this.#bytes = grown;
    }
    this.#bytes.set(chunk.data, chunk.position);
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
      entry = { name, bytes: new Uint8Array(0), lastModified: ++clock };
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
    getDirectory: async () => ({ getDirectoryHandle: async (name: string) => directory }),
    estimate: async () => ({ quota, usage }),
  } });
  return directory;
}

afterEach(() => vi.unstubAllGlobals());

test('each cluster is written at its own offset and the finished file reads back from disk', async () => {
  const directory = storage(new FakeDirectory());
  const exportFile = await openDiskExport(1024);
  expect(exportFile).toBeInstanceOf(DiskExport);
  await exportFile!.sink.write(0, new Uint8Array([1, 2, 3, 4]));
  await exportFile!.sink.write(4, new Uint8Array([5, 6, 7, 8]));
  // A patch rewrites bytes that were already written, as the segment size needs.
  await exportFile!.sink.write(1, new Uint8Array([9]));
  expect(exportFile!.byteLength).toBe(8);
  const file = await exportFile!.finish();
  expect(file.type).toBe('video/webm');
  expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 9, 3, 4, 5, 6, 7, 8]);
  expect(directory.files.size).toBe(1);
});

test('an export that fails leaves no file behind', async () => {
  const directory = storage(new FakeDirectory());
  const exportFile = await openDiskExport(1024);
  await exportFile!.sink.write(0, new Uint8Array([1, 2]));
  await exportFile!.discard();
  expect(directory.files.size).toBe(0);
  await expect(exportFile!.sink.write(0, new Uint8Array([3]))).rejects.toThrow(/closed/);
});

test('the newest export stays readable and older ones are dropped', async () => {
  const directory = storage(new FakeDirectory());
  const seen: string[] = [];
  for (let i = 0; i < 4; i++) {
    const exportFile = await openDiskExport(1024);
    seen.push([...directory.files.keys()].find((name) => !seen.includes(name))!);
    await exportFile!.sink.write(0, new Uint8Array([i, i, i]));
    await exportFile!.finish();
  }
  // A download of the previous export can still be in flight, so two files are kept.
  expect(directory.files.size).toBe(2);
  expect([...directory.files.keys()]).toEqual(seen.slice(-2));
});

test('a filesystem that cannot hold the export falls back to memory instead of failing half way', async () => {
  const directory = storage(new FakeDirectory(), 10_000, 9_000);
  expect(await openDiskExport(100_000)).toBeNull();
  expect(directory.files.size).toBe(0);
  expect(diskExportsSupported()).toBe(true);
});

test('a browser without private storage reports that it has none', async () => {
  vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota: 1, usage: 0 }) } });
  expect(diskExportsSupported()).toBe(false);
  expect(await openDiskExport(1)).toBeNull();
});

test('a short file is refused rather than returned as a finished video', async () => {
  const directory = storage(new FakeDirectory());
  const exportFile = await openDiskExport(1024);
  await exportFile!.sink.write(0, new Uint8Array(4));
  const entry = [...directory.files.values()][0]!;
  entry.shortfall = 2; // The browser dropped two bytes before the file was read back.
  await expect(exportFile!.finish()).rejects.toThrow(/finish writing/);
});
