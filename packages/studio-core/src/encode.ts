/** Clocked WebM export. Drawing a slow frame must never move the following cue. */
import { OpusFeed } from './encode-audio.ts';
import { cancellable, throwIfCancelled } from './errors.ts';
import { MemorySink, openDiskExport } from './export-sink.ts';
import { FPS, SAMPLE_RATE, WebmStreamWriter, type Bytes } from './webm-stream.ts';

const AUDIO: AudioEncoderConfig = { codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 128_000 };
type VideoMode = VideoEncoderConfig | 'webp';

export function* frameTimes(durationSec: number) {
  const end = Math.round(durationSec * 1e6);
  if (!Number.isSafeInteger(end) || end <= 0) throw new Error('The video needs a positive duration.');
  for (let i = 0; ; i++) {
    const timestamp = Math.round(i * 1e6 / FPS);
    if (timestamp >= end) return;
    yield { timestamp, duration: Math.min(end, Math.round((i + 1) * 1e6 / FPS)) - timestamp };
  }
}

// Lossy WebP contains a VP8 keyframe. Some browsers can encode it only through canvas.
// Extended RIFF files may put colour profiles and other padded chunks before it.
export function webpFrame(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (bytes.length >= 12 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) {
    const end = Math.min(bytes.length, 8 + view.getUint32(4, true));
    for (let at = 12; at + 8 <= end;) {
      const length = view.getUint32(at + 4, true);
      if (at + 8 + length > end) break;
      if (view.getUint32(at) === 0x56503820 && length) return bytes.subarray(at + 8, at + 8 + length);
      at += 8 + length + length % 2;
    }
  }
  throw new Error('This browser cannot encode a VP8 video frame.');
}

async function keyframe(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86));
  if (!blob || blob.type !== 'image/webp') throw new Error('This browser cannot export WebP frames.');
  return webpFrame(new Uint8Array(await blob.arrayBuffer()));
}

export async function webmMode(width: number, height: number): Promise<VideoMode | null> {
  if (!(await AudioEncoder.isConfigSupported(AUDIO).catch(() => null))?.supported) return null;
  const config: VideoEncoderConfig = { codec: 'vp8', width, height, bitrate: 6_000_000, framerate: FPS, latencyMode: 'quality' };
  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
    && (await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return config;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  canvas.getContext('2d')?.fillRect(0, 0, 2, 2);
  return keyframe(canvas).then(() => 'webp' as const, () => null);
}

function copy(chunk: EncodedVideoChunk): Bytes {
  const data = new Uint8Array(chunk.byteLength);
  chunk.copyTo(data);
  return data;
}

interface ExportFrames {
  canvas: HTMLCanvasElement;
  mode: VideoMode;
  durationSec: number;
  signal: AbortSignal;
  mix: (context: OfflineAudioContext) => Promise<AudioBuffer>;
  draw: (sec: number) => Promise<boolean>;
  onProgress?: (fraction: number) => void;
}

/** A generous guess at the finished size, so an export refuses private storage that is nearly full. */
const BYTES_PER_SECOND = 800_000;
/** Frames the sink may still be writing while the encoder moves on. */
const PENDING_WRITES = 8;

/**
 * Encodes the project clock into WebM. A browser with private storage receives each cluster on disk
 * while the next frame is drawn, so a long export no longer has to fit in memory; without it the
 * whole file stays in memory, as it always did.
 */
export async function encodeWebm({ canvas, mode, durationSec, signal, mix, draw, onProgress }: ExportFrames): Promise<{ blob: Blob; streamed: boolean }> {
  const { width, height } = canvas;
  const context = new OfflineAudioContext(2, Math.ceil(durationSec * SAMPLE_RATE), SAMPLE_RATE);
  const feed = new OpusFeed(await cancellable(signal, mix(context)), signal);
  const disk = await openDiskExport(Math.ceil(durationSec * BYTES_PER_SECOND));
  const sink = disk?.sink ?? new MemorySink();
  let failure: unknown;
  let encoder: VideoEncoder | undefined;
  try {
    const head = await feed.start();
    throwIfCancelled(signal);
    const writer = new WebmStreamWriter(sink, { width, height, durationSec, audio: head, source: feed });
    await writer.start();
    // The encoder hands frames over synchronously, so writes are chained; the loop drains the chain.
    let writes = Promise.resolve();
    let pending = 0, encoded = 0;
    const fail = (error: unknown) => { failure ??= error; };
    const push = (frame: { ms: number; key: boolean; data: Bytes }) => {
      pending++;
      writes = writes.then(() => writer.pushVideo(frame)).then(
        () => { pending--; },
        (error: unknown) => { pending--; fail(error); },
      );
    };
    encoder = mode === 'webp' ? undefined : new VideoEncoder({
      error: (error) => fail(error),
      output: (chunk) => { encoded++; push({ ms: Math.round(chunk.timestamp / 1000), key: chunk.type === 'key', data: copy(chunk) }); },
    });
    if (encoder) encoder.configure(mode as VideoEncoderConfig);
    let index = 0;
    let still: Bytes | undefined;
    for (const frame of frameTimes(durationSec)) {
      throwIfCancelled(signal);
      if (failure) throw failure;
      // Draw at the exact tick. Rounding down to microseconds can shift a boundary by a frame.
      const changed = await cancellable(signal, draw(index / FPS));
      if (encoder) {
        const image = new VideoFrame(canvas, frame);
        try { encoder.encode(image, { keyFrame: index % FPS === 0 }); } finally { image.close(); }
        if (encoder.encodeQueueSize >= 8) await cancellable(signal, encoder.flush());
      } else if (changed || index % FPS === 0) {
        still = changed || !still ? await cancellable(signal, keyframe(canvas)) : still;
        push({ ms: Math.round(frame.timestamp / 1000), key: true, data: still });
      }
      // Keep memory flat even when the sink is slower than the codec.
      while (pending > PENDING_WRITES) await new Promise((resolve) => setTimeout(resolve, 4));
      if (++index % 3 === 0) onProgress?.(frame.timestamp / (durationSec * 1e6));
    }
    if (encoder) await cancellable(signal, encoder.flush());
    await writes;
    if (failure) throw failure;
    if (encoder && encoded !== index) throw new Error('The browser skipped video frames. Close other tabs and try again.');
    throwIfCancelled(signal);
    const written = await writer.finish();
    await feed.finish();
    if (disk) {
      const file = await disk.finish();
      if (file.size !== written.bytes) throw new Error('The browser did not finish writing the export file.');
      return { blob: file, streamed: true };
    }
    if ((sink as MemorySink).byteLength !== written.bytes) throw new Error('The export file did not match the muxer output.');
    return { blob: (sink as MemorySink).blob('video/webm'), streamed: false };
  } catch (error) {
    await disk?.discard();
    throw error;
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close();
    feed.close();
  }
}
