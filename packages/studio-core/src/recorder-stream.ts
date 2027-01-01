/**
 * Wires a MediaRecorder to a sink so the recording leaves memory as it is produced. The recorder
 * still decides the container and the bitrate; this only decides where the chunks land.
 */
import { MemoryChunkSink, extensionFor, type ChunkSink } from './chunk-sink.ts';
import { openDiskChunks } from './disk-chunks.ts';

export interface RecordingStream {
  readonly sink: ChunkSink;
  /** The file the export becomes; the container is taken from the type MediaRecorder reported. */
  finish(type: string): Promise<Blob>;
  discard(): Promise<void>;
  /** Detaches from the recorder so a stopped recorder cannot push into a closed file. */
  detach(): void;
}

/**
 * `expectedBytes` is only a hint: it decides whether private storage has room, and a browser that
 * cannot offer a file simply gets the in-memory sink instead.
 */
export async function streamRecording(
  recorder: MediaRecorder,
  expectedBytes: number,
  type: string,
): Promise<RecordingStream> {
  const extension = extensionFor(type);
  const sink = (await openDiskChunks(Math.max(1, Math.round(expectedBytes)), extension)) ?? new MemoryChunkSink();
  const onData = (event: BlobEvent) => { if (event.data?.size) sink.push(event.data); };
  recorder.addEventListener('dataavailable', onData);
  return {
    sink,
    async finish(reported: string) {
      if (!sink.byteLength) throw new Error('The browser returned an empty recording. Try again, or use another browser.');
      return sink.finish(reported.split(';')[0]!);
    },
    async discard() {
      await sink.discard();
    },
    detach() {
      recorder.removeEventListener('dataavailable', onData);
    },
  };
}

/** True when the chunks are going to a file rather than to memory, which is what the export note says. */
export const streamsToDisk = (stream: RecordingStream) => !(stream.sink instanceof MemoryChunkSink);
