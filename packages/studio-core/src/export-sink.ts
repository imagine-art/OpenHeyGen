/**
 * Where a finished WebM export goes. A browser with private storage can write each cluster to a file
 * as it is muxed, so a long export never has to fit in memory. Everything else keeps the bytes in RAM.
 */
export type Bytes = Uint8Array<ArrayBuffer>;

/** Absolute-offset writes. A later write may overwrite bytes written earlier. */
export interface ByteSink {
  write(position: number, bytes: Bytes): Promise<void>;
}

export class MemorySink implements ByteSink {
  #buffer = new Uint8Array(1 << 16);
  #length = 0;
  get byteLength() { return this.#length; }
  async write(position: number, bytes: Bytes) {
    if (!(position >= 0 && Number.isSafeInteger(position))) throw new Error('A write needs a whole non-negative offset.');
    const end = position + bytes.length;
    if (end > this.#buffer.length) {
      let size = this.#buffer.length;
      while (size < end) size *= 2;
      const grown = new Uint8Array(size);
      grown.set(this.#buffer.subarray(0, this.#length));
      this.#buffer = grown;
    }
    this.#buffer.set(bytes, position);
    if (end > this.#length) this.#length = end;
  }
  blob(type = 'video/webm') {
    return new Blob([this.#buffer.slice(0, this.#length)], { type });
  }
}

/** Private storage is origin-scoped and needs a secure context, which the studio and the runner both have. */
const DIRECTORY = 'openheygen-exports';
/** The newest export is kept readable for its download; older ones are dropped on the next export. */
const KEEP = 2;

export const diskExportsSupported = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.storage?.getDirectory === 'function' &&
  typeof FileSystemFileHandle !== 'undefined';

/** An export file in the origin's private storage, written cluster by cluster. */
export class DiskExport {
  #bytes = 0;
  #closed = false;
  constructor(
    private readonly name: string,
    private readonly directory: FileSystemDirectoryHandle,
    private readonly writable: FileSystemWritableFileStream,
  ) {}
  get byteLength() { return this.#bytes; }
  /** Positioned so the muxer can patch the segment size and the cue offset once the file is complete. */
  readonly sink: ByteSink = {
    write: async (position, bytes) => {
      if (this.#closed) throw new Error('This export file is already closed.');
      await this.writable.write({ type: 'write', position, data: bytes });
      if (position + bytes.length > this.#bytes) this.#bytes = position + bytes.length;
    },
  };
  /** Commits the file and hands back a Blob that reads straight from the disk. */
  async finish(): Promise<File> {
    await this.writable.close();
    this.#closed = true;
    const stored = await (await this.directory.getFileHandle(this.name)).getFile();
    // A short file would mean the browser dropped writes. Fail here rather than save a broken video.
    if (stored.size !== this.#bytes) throw new Error('The browser did not finish writing the export file.');
    return new File([stored], this.name, { type: 'video/webm' });
  }
  async discard(): Promise<void> {
    if (!this.#closed) {
      this.#closed = true;
      await this.writable.abort().catch(() => undefined);
    }
    await this.directory.removeEntry(this.name).catch(() => undefined);
  }
}

async function entries(directory: FileSystemDirectoryHandle) {
  const found: { handle: FileSystemFileHandle; lastModified: number }[] = [];
  for await (const handle of directory.values()) {
    if (handle.kind !== 'file') continue;
    const file = await handle.getFile().catch(() => null);
    found.push({ handle, lastModified: file?.lastModified ?? 0 });
  }
  return found;
}

/**
 * Opens a private-storage file for one export, or null when the browser cannot offer one or the
 * remaining quota is too small to be worth trying. expectedBytes keeps a nearly full disk from
 * failing half way through; the caller then falls back to memory.
 */
export async function openDiskExport(expectedBytes: number): Promise<DiskExport | null> {
  if (!diskExportsSupported()) return null;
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
    const name = `export-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.webm`;
    const handle = await directory.getFileHandle(name, { create: true });
    return new DiskExport(name, directory, await handle.createWritable());
  } catch {
    // No private storage, a refused quota or an interrupted write: the caller keeps the bytes in memory.
    return null;
  }
}
