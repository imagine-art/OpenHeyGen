/**
 * A recording written straight to the origin's private storage, one MediaRecorder chunk at a time.
 * The chunks arrive in order and nothing is ever rewritten, so each one is appended at the current
 * length instead of being held in a buffer that grows with the export.
 */
import type { ChunkSink } from './chunk-sink.ts';

const DIRECTORY = 'openheygen-exports';
/** The newest export stays readable for its download; older ones are dropped on the next export. */
const KEEP = 2;

const supported = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.storage?.getDirectory === 'function' &&
  typeof FileSystemFileHandle !== 'undefined';

async function entries(directory: FileSystemDirectoryHandle) {
  const found: { handle: FileSystemFileHandle; lastModified: number }[] = [];
  for await (const handle of directory.values()) {
    if (handle.kind !== 'file') continue;
    const file = await handle.getFile().catch(() => null);
    found.push({ handle, lastModified: file?.lastModified ?? 0 });
  }
  return found;
}

export class DiskChunkFile implements ChunkSink {
  #bytes = 0;
  #closed = false;
  constructor(
    private readonly name: string,
    private readonly type: string,
    private readonly directory: FileSystemDirectoryHandle,
    private readonly writable: FileSystemWritableFileStream,
  ) {}

  get byteLength() { return this.#bytes; }

  push(chunk: Blob) {
    if (!chunk.size || this.#closed) return;
    // The write is queued here and awaited by whatever calls finish(), so no chunk is dropped if the
    // browser is slower than the recorder.
    const at = this.#bytes;
    this.#bytes += chunk.size;
    this.#queue = this.#queue.then(() => this.writable.write({ type: 'write', position: at, data: chunk }));
  }

  #queue: Promise<void> = Promise.resolve();

  /** Commits the file and hands back a Blob that reads straight from the disk. */
  async finish(type = this.type): Promise<File> {
    await this.#queue;
    await this.writable.close();
    this.#closed = true;
    const stored = await (await this.directory.getFileHandle(this.name)).getFile();
    // A short file would mean the browser dropped writes. Fail here rather than save a broken video.
    if (stored.size !== this.#bytes) throw new Error('The browser did not finish writing the recording.');
    return new File([stored], this.name, { type });
  }

  async discard(): Promise<void> {
    await this.#queue.catch(() => undefined);
    if (!this.#closed) {
      this.#closed = true;
      await this.writable.abort().catch(() => undefined);
    }
    await this.directory.removeEntry(this.name).catch(() => undefined);
  }
}

/**
 * Opens a private-storage file for one recording, or null when the browser cannot offer one or the
 * remaining quota is too small to be worth trying. The caller then keeps the chunks in memory.
 */
export async function openDiskChunks(expectedBytes: number, extension: string): Promise<DiskChunkFile | null> {
  if (!supported()) return null;
  try {
    const estimate = await navigator.storage.estimate();
    if (Number.isFinite(estimate.quota) && Number.isFinite(estimate.usage)
      && (estimate.quota! - estimate.usage!) < expectedBytes * 2) return null;
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle(DIRECTORY, { create: true });
    const previous = (await entries(directory))
      .sort((a, b) => b.lastModified - a.lastModified)
      .slice(KEEP - 1);
    for (const entry of previous) await directory.removeEntry(entry.handle.name).catch(() => undefined);
    const name = `recording-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
    const handle = await directory.getFileHandle(name, { create: true });
    // Safari shipped private storage before it shipped writable files; without this the export would
    // fail halfway instead of falling back to memory.
    if (typeof (handle as FileSystemFileHandle).createWritable !== 'function') return null;
    const type = extension === 'mp4' ? 'video/mp4' : 'video/webm';
    return new DiskChunkFile(name, type, directory, await handle.createWritable());
  } catch {
    // No private storage, a refused quota or an interrupted write: the caller keeps the chunks in memory.
    return null;
  }
}
