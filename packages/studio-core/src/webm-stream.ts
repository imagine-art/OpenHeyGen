/**
 * Indexed WebM for the two tracks the studio produces, written while it is encoded.
 * https://www.webmproject.org/docs/container/ and https://www.matroska.org/technical/codec_specs.html#a_opus
 *
 * Each cluster goes to the sink as soon as the next keyframe arrives, so a long export holds about a
 * second of frames instead of the whole file. The segment size and the cue offset are only known at
 * the end, so those two fixed-width fields are written again when the file is complete.
 */
import type { ByteSink, Bytes } from './export-sink.ts';

export type { Bytes } from './export-sink.ts';

export interface WebmVideo { ms: number; key: boolean; data: Bytes }
export interface OpusAudio { head: Bytes; packets: Bytes[] }
/** Packets encoded so far plus a way to wait for more, so the writer never pulls ahead of the codec. */
export interface AudioSource { readonly packets: Bytes[]; fill(count: number): Promise<void> }

export const FPS = 30;
export const SAMPLE_RATE = 48_000;
export const PACKET_MS = 20;

// EBML elements are an ID, a variable-length size, then the payload.
function uint(value: number, width = 1): Bytes {
  while (value >= 256 ** width) width++;
  const bytes = new Uint8Array(width);
  for (let i = width - 1; i >= 0; i--) { bytes[i] = value % 256; value = Math.floor(value / 256); }
  return bytes;
}
function size(length: number, width = 0): Bytes {
  let w = Math.max(1, width);
  if (!width) while (length >= 2 ** (7 * w) - 1) w++;
  const bytes = uint(length, w);
  bytes[0] = bytes[0]! | (0x80 >> (w - 1));
  return bytes;
}
function join(parts: Bytes[]): Bytes {
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}
function tag(id: number, ...parts: Bytes[]): Bytes {
  return join([uint(id), size(parts.reduce((n, part) => n + part.length, 0)), ...parts]);
}
const integer = (id: number, value: number) => tag(id, uint(value));
const text = (id: number, value: string) => tag(id, new TextEncoder().encode(value));
function float(id: number, value: number): Bytes {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return tag(id, bytes);
}

const SEGMENT = 0x18538067, INFO = 0x1549a966, TRACKS = 0x1654ae6b, CUES = 0x1c53bb6b, CLUSTER = 0x1f43b675;
const HEADER = tag(0x1a45dfa3,
  integer(0x4286, 1), integer(0x42f7, 1), integer(0x42f2, 4), integer(0x42f3, 8),
  text(0x4282, 'webm'), integer(0x4287, 4), integer(0x4285, 2));

// Fixed-width offsets let us compute the index size before we know the cluster locations.
const SEEK = 0x4dbb, SEEK_OFFSET = 0x53ac;
const seek = (id: number, offset: number) => tag(SEEK, tag(0x53ab, uint(id)), tag(SEEK_OFFSET, uint(offset, 8)));
const index = (info: number, tracks: number, cues: number) => tag(0x114d9b74, seek(INFO, info), seek(TRACKS, tracks), seek(CUES, cues));
const cue = (ms: number, offset: number) => tag(0xbb, integer(0xb3, ms), tag(0xb7, integer(0xf7, 1), integer(0xf1, offset)));

function block(track: 1 | 2, ms: number, key: boolean, bytes: Bytes, extra?: Bytes): Bytes {
  // SimpleBlock carries its keyframe flag. A BlockGroup without references is a keyframe.
  const prefix = Uint8Array.of(0x80 | track, ms >> 8, ms, key && !extra ? 0x80 : 0);
  return extra ? tag(0xa0, tag(0xa1, prefix, bytes), extra) : tag(0xa3, prefix, bytes);
}

/** The seek table is the last element of the index, so the cue offset is its last eight bytes. */
const OFFSET_WIDTH = 8;
const INDEX_LENGTH = index(0, 0, 0).length;
/** Where the segment ID, and after it its size field, sit in the file. */
const SEGMENT_SIZE_AT = HEADER.length + 4;

export interface WebmStreamOptions { width: number; height: number; durationSec: number; audio: Bytes; source: AudioSource }

export class WebmStreamWriter {
  readonly #sink: ByteSink;
  readonly #options: WebmStreamOptions;
  #frames: WebmVideo[] = [];
  readonly #cues: { ms: number; offset: number }[] = [];
  #packets = 0;
  /** Bytes written inside the segment, which is what cue offsets count. */
  #offset = 0;
  /** Where the segment data starts in the file. */
  #base = 0;
  readonly #durationMs: number;
  readonly #count: number;
  readonly #padding?: Bytes;
  #started = false;
  #finished = false;

  constructor(sink: ByteSink, options: WebmStreamOptions) {
    if (!Number.isFinite(options.durationSec) || options.durationSec <= 0) throw new Error('The video needs a positive duration.');
    const { width, height, durationSec, audio, source } = options;
    if (!(width > 0 && height > 0) || !Number.isInteger(width) || !Number.isInteger(height)) throw new Error('The video needs a whole pixel size.');
    if (audio.length < 19 || new TextDecoder().decode(audio.subarray(0, 8)) !== 'OpusHead' || audio[9] !== 2) {
      throw new Error('The browser returned an invalid stereo Opus header.');
    }
    if (!source) throw new Error('A soundtrack source is needed for every export.');
    this.#sink = sink;
    this.#options = options;
    this.#durationMs = Math.round(durationSec * 1000);
    const delay = (audio[10]! + 256 * audio[11]!) / SAMPLE_RATE;
    const audioMs = (durationSec + delay) * 1000;
    this.#count = Math.ceil(audioMs / PACKET_MS);
    const trimNs = Math.round((this.#count * PACKET_MS - audioMs) * 1e6);
    // DiscardPadding is signed, in nanoseconds. Trim only the last packet.
    if (trimNs > 0) this.#padding = tag(0x75a2, uint(trimNs, 4));
  }

  #tracks() {
    const { width, height, audio } = this.#options;
    const delay = (audio[10]! + 256 * audio[11]!) / SAMPLE_RATE;
    const info = tag(INFO, integer(0x2ad7b1, 1_000_000), float(0x4489, this.#options.durationSec * 1000),
      text(0x4d80, 'OpenHeyGen'), text(0x5741, 'OpenHeyGen'));
    const tracks = tag(TRACKS,
      tag(0xae, integer(0xd7, 1), integer(0x73c5, 1), integer(0x83, 1), text(0x86, 'V_VP8'),
        integer(0x23e383, Math.round(1e9 / FPS)), tag(0xe0, integer(0xb0, width), integer(0xba, height))),
      tag(0xae, integer(0xd7, 2), integer(0x73c5, 2), integer(0x83, 2), text(0x86, 'A_OPUS'), tag(0x63a2, audio),
        integer(0x56aa, Math.round(delay * 1e9)), integer(0x56bb, 80_000_000),
        tag(0xe1, float(0xb5, SAMPLE_RATE), integer(0x9f, 2))));
    return { info, tracks };
  }

  /** Writes everything that comes before the first cluster. */
  async start(): Promise<void> {
    if (this.#started) throw new Error('This export has already started.');
    this.#started = true;
    const { info, tracks } = this.#tracks();
    const infoAt = INDEX_LENGTH, tracksAt = infoAt + info.length;
    // An eight-byte size field keeps every offset below it where the index expects it.
    const opening = join([HEADER, uint(SEGMENT), size(0, OFFSET_WIDTH), index(infoAt, tracksAt, 0), info, tracks]);
    // Offsets inside the segment start after the EBML header, the segment id and its size field.
    this.#base = HEADER.length + 4 + OFFSET_WIDTH;
    this.#offset = tracksAt + tracks.length;
    await this.#sink.write(0, opening);
  }

  /** Buffers one encoded frame. A cluster is written as soon as the next keyframe makes its length known. */
  async pushVideo(frame: WebmVideo): Promise<void> {
    if (!this.#started || this.#finished) throw new Error('This export is not open for frames.');
    if (!frame.data.length) throw new Error('An encoded frame has no bytes.');
    const last = this.#frames.at(-1);
    if (!last) {
      if (!frame.key || frame.ms !== 0) throw new Error('The video has no initial keyframe.');
    } else if (frame.ms <= last.ms) throw new Error('Invalid video timestamp.');
    this.#frames.push(frame);
    // This keyframe belongs to the next cluster, so the frames before it are complete.
    if (this.#frames.length > 1 && frame.key) {
      this.#frames.pop();
      const closed = this.#frames;
      this.#frames = [];
      await this.#flush(closed, frame.ms);
      this.#frames.push(frame);
    }
  }

  async #flush(frames: WebmVideo[], boundary: number) {
    const start = frames[0]!.ms;
    const needed = boundary === Infinity ? this.#count : Math.min(this.#count, Math.ceil(boundary / PACKET_MS));
    if (this.#options.source.packets.length < needed) await this.#options.source.fill(needed);
    const blocks = [integer(0xe7, start)];
    // Interleave by presentation time. Each cluster begins with a seekable keyframe.
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i]!;
      const next = frames[i + 1]?.ms ?? boundary;
      if (next <= frame.ms || frame.ms - start > 32767) throw new Error('Invalid video timestamp.');
      // Canvas-only encoders can hold an unchanged still for several ticks with BlockDuration.
      const length = Math.min(next, this.#durationMs) - frame.ms;
      const hold = frame.key && length > Math.ceil(1000 / FPS) ? integer(0x9b, length) : undefined;
      blocks.push(block(1, frame.ms - start, frame.key, frame.data, hold));
      while (this.#packets < this.#count && this.#packets * PACKET_MS < next) {
        const packet = this.#options.source.packets[this.#packets];
        if (!packet) throw new Error('The browser did not encode the full soundtrack.');
        blocks.push(block(2, this.#packets * PACKET_MS - start, true, packet, this.#packets === this.#count - 1 ? this.#padding : undefined));
        this.#packets++;
      }
    }
    const cluster = tag(CLUSTER, ...blocks);
    this.#cues.push({ ms: start, offset: this.#offset });
    await this.#sink.write(this.#base + this.#offset, cluster);
    this.#offset += cluster.length;
  }

  /** Writes the last cluster and the cue table, then fills in the two fields that needed the total length. */
  async finish(): Promise<{ bytes: number; clusters: number }> {
    if (!this.#started) throw new Error('This export has not started.');
    if (this.#finished) throw new Error('This export has already finished.');
    this.#finished = true;
    const pending = this.#frames;
    this.#frames = [];
    if (pending.length) await this.#flush(pending, Infinity);
    if (!this.#cues.length) throw new Error('The video has no initial keyframe.');
    if (this.#packets < this.#count) throw new Error('The browser did not encode the full soundtrack.');
    const table = tag(CUES, join(this.#cues.map((entry) => cue(entry.ms, entry.offset))));
    const cuesAt = this.#offset;
    await this.#sink.write(this.#base + cuesAt, table);
    const total = cuesAt + table.length;
    await this.#sink.write(SEGMENT_SIZE_AT, size(total, OFFSET_WIDTH));
    await this.#sink.write(this.#base + INDEX_LENGTH - OFFSET_WIDTH, uint(cuesAt, OFFSET_WIDTH));
    return { bytes: this.#base + total, clusters: this.#cues.length };
  }
}
