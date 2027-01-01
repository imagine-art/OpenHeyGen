/**
 * Where a recorded export goes. MediaRecorder hands the file over in chunks, in order, so a sink
 * only has to keep them in the same order: memory keeps them in a list, private storage appends
 * each one to a file and the finished export never has to fit in memory.
 */
export interface ChunkSink {
  push(chunk: Blob): void;
  /** How many bytes have been accepted so far. */
  readonly byteLength: number;
  finish(type: string): Promise<Blob>;
  discard(): Promise<void>;
}

export class MemoryChunkSink implements ChunkSink {
  #chunks: Blob[] = [];
  #bytes = 0;
  get byteLength() { return this.#bytes; }
  push(chunk: Blob) {
    if (!chunk.size) return;
    this.#chunks.push(chunk);
    this.#bytes += chunk.size;
  }
  async finish(type: string) {
    const chunks = this.#chunks;
    this.#chunks = [];
    return new Blob(chunks, { type });
  }
  async discard() {
    this.#chunks = [];
    this.#bytes = 0;
  }
}

/** The file name keeps the real container, so a downloaded MP4 is an MP4. */
export const extensionFor = (type: string) => (type.startsWith('video/mp4') ? 'mp4' : 'webm');

export const recordingTypesFor = (extension: string) =>
  extension === 'mp4' ? 'video/mp4' : 'video/webm';
