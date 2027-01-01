import { expect, test } from 'vitest';
import { MemorySink, type ByteSink, type Bytes } from '../src/export-sink.ts';
import { readWebmElement } from '../src/webm.ts';
import { muxWebm } from '../src/webm-writer.ts';
import { WebmStreamWriter, type WebmVideo } from '../src/webm-stream.ts';

const head = new Uint8Array([...Buffer.from('OpusHead'), 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0]);
const frame = (ms: number, key: boolean) => ({ ms, key, data: new Uint8Array([1, 2, 3, ms & 255]) });
/** Thirty frames a second for two seconds, a keyframe every second. */
const video: WebmVideo[] = Array.from({ length: 60 }, (_, i) => frame(Math.round(i * 1000 / 30), i % 30 === 0));
const packets = Array.from({ length: 140 }, (_, i) => new Uint8Array([7, i & 255]));

/** A soundtrack that only hands packets over when the writer asks for them. */
function source(count = packets.length) {
  const asked: number[] = [];
  return {
    asked,
    packets: [] as Bytes[],
    async fill(wanted: number) {
      asked.push(wanted);
      while (this.packets.length < wanted && this.packets.length < count) this.packets.push(packets[this.packets.length]!);
    },
  };
}

/** Keeps every write so the test can see what reached the file, and when. */
class RecordingSink implements ByteSink {
  readonly writes: { position: number; length: number }[] = [];
  #bytes = new Uint8Array(1 << 16);
  #length = 0;
  async write(position: number, bytes: Uint8Array) {
    this.writes.push({ position, length: bytes.length });
    const end = position + bytes.length;
    if (end > this.#bytes.length) {
      const grown = new Uint8Array(Math.max(end, this.#bytes.length * 2));
      grown.set(this.#bytes.subarray(0, this.#length));
      this.#bytes = grown;
    }
    this.#bytes.set(bytes, position);
    if (end > this.#length) this.#length = end;
  }
  get byteLength() { return this.#length; }
  bytes() { return this.#bytes.slice(0, this.#length); }
}

function writer(sink: ByteSink, soundtrack = source(), durationSec = 2) {
  return new WebmStreamWriter(sink, { width: 720, height: 1280, durationSec, audio: head, source: soundtrack });
}

test('a cluster reaches the sink while the frames after it are still being drawn', async () => {
  const sink = new RecordingSink();
  const stream = writer(sink);
  await stream.start();
  const opening = sink.writes.length;
  expect(opening).toBe(1);
  expect(sink.writes[0]!.position).toBe(0);
  // The first second of frames cannot be muxed until the keyframe after them arrives.
  for (const f of video.slice(0, 30)) await stream.pushVideo(f);
  expect(sink.writes).toHaveLength(1);
  await stream.pushVideo(video[30]!);
  expect(sink.writes.length).toBe(2);
  const cluster = sink.writes[1]!;
  expect(cluster.position).toBe(sink.writes[0]!.length);
  // One second of 720p frames, not the whole file: the rest has not been drawn yet.
  expect(cluster.length).toBeLessThan(1024);
  const beforeEnd = sink.byteLength;
  for (const f of video.slice(31)) await stream.pushVideo(f);
  expect(sink.byteLength).toBe(beforeEnd);
  await stream.finish();
  expect(sink.byteLength).toBeGreaterThan(beforeEnd);
});

test('the streamed file is byte for byte the file the in-memory muxer returns', async () => {
  const sink = new RecordingSink();
  const stream = writer(sink);
  await stream.start();
  for (const f of video) await stream.pushVideo(f);
  const written = await stream.finish();
  const inMemory = new Uint8Array(await (await muxWebm({ width: 720, height: 1280, durationSec: 2, video, audio: { head, packets } })).arrayBuffer());
  expect(sink.bytes()).toEqual(inMemory);
  expect(written).toEqual({ bytes: inMemory.length, clusters: 2 });
});

test('every frame is written to the file exactly once', async () => {
  const sink = new RecordingSink();
  const stream = writer(sink);
  await stream.start();
  for (const f of video) await stream.pushVideo(f);
  await stream.finish();
  const bytes = sink.bytes();
  const ebml = readWebmElement(bytes, 0)!;
  const segment = readWebmElement(bytes, ebml.dataAt + ebml.size)!;
  const seen: number[] = [];
  for (let at = segment.dataAt; at < segment.dataAt + segment.size;) {
    const element = readWebmElement(bytes, at)!;
    if (element.id !== 0x1f43b675) { at = element.dataAt + element.size; continue; }
    for (let inner = element.dataAt; inner < element.dataAt + element.size;) {
      const child = readWebmElement(bytes, inner)!;
      // SimpleBlock (0xa3) or BlockGroup (0xa0) carry the track number in the first payload byte.
      const track = child.id === 0xa3 ? bytes[child.dataAt]! & 0x7f
        : child.id === 0xa0 ? bytes[readWebmElement(bytes, child.dataAt)!.dataAt]! & 0x7f : 0;
      if (track) seen.push(track);
      inner = child.dataAt + child.size;
    }
    at = element.dataAt + element.size;
  }
  expect(seen.filter((track) => track === 1)).toHaveLength(video.length);
  // 2 s of Opus at 20 ms a packet, rounded up, with the pre-skip the header declares.
  expect(seen.filter((track) => track === 2)).toHaveLength(101);
});

test('the segment size, the seek table and the cue offsets all point at what they claim', async () => {
  const sink = new RecordingSink();
  const stream = writer(sink);
  await stream.start();
  for (const f of video) await stream.pushVideo(f);
  await stream.finish();
  const bytes = sink.bytes();
  const ebml = readWebmElement(bytes, 0)!;
  expect(ebml.id).toBe(0x1a45dfa3);
  const segment = readWebmElement(bytes, ebml.dataAt + ebml.size)!;
  expect(segment.id).toBe(0x18538067);
  // The segment size is real, not the open-ended value a recorder writes.
  expect(segment.unknown).toBe(false);
  expect(segment.dataAt + segment.size).toBe(bytes.length);

  const seeks: { id: number; offset: number }[] = [];
  const index = readWebmElement(bytes, segment.dataAt)!;
  expect(index.id).toBe(0x114d9b74);
  for (let at = index.dataAt; at < index.dataAt + index.size;) {
    const seek = readWebmElement(bytes, at)!;
    let id = 0, offset = 0;
    for (let inner = seek.dataAt; inner < seek.dataAt + seek.size;) {
      const field = readWebmElement(bytes, inner)!;
      const value = bytes.slice(field.dataAt, field.dataAt + field.size).reduce((n, v) => n * 256 + v, 0);
      if (field.id === 0x53ab) id = value;
      if (field.id === 0x53ac) offset = value;
      inner = field.dataAt + field.size;
    }
    seeks.push({ id, offset });
    at = seek.dataAt + seek.size;
  }
  expect(seeks.map((s) => s.id)).toEqual([0x1549a966, 0x1654ae6b, 0x1c53bb6b]);
  const cuesAt = segment.dataAt + seeks[2]!.offset;
  expect(readWebmElement(bytes, cuesAt)!.id).toBe(0x1c53bb6b);

  const cueOffsets: number[] = [];
  const value = (at: number, size: number) => bytes.slice(at, at + size).reduce((n, v) => n * 256 + v, 0);
  const cues = readWebmElement(bytes, cuesAt)!;
  for (let at = cues.dataAt; at < cues.dataAt + cues.size;) {
    const entry = readWebmElement(bytes, at)!;
    for (let inner = entry.dataAt; inner < entry.dataAt + entry.size;) {
      const field = readWebmElement(bytes, inner)!;
      // The cluster position sits inside its CueTrackPositions element.
      if (field.id === 0xb7) {
        for (let pos = field.dataAt; pos < field.dataAt + field.size;) {
          const item = readWebmElement(bytes, pos)!;
          if (item.id === 0xf1) cueOffsets.push(value(item.dataAt, item.size));
          pos = item.dataAt + item.size;
        }
      }
      inner = field.dataAt + field.size;
    }
    at = entry.dataAt + entry.size;
  }
  expect(cueOffsets).toHaveLength(2);
  for (const offset of cueOffsets) expect(readWebmElement(bytes, segment.dataAt + offset)!.id).toBe(0x1f43b675);
});

test('the writer asks for exactly the soundtrack a cluster needs', async () => {
  const soundtrack = source();
  const sink = new RecordingSink();
  const stream = writer(sink, soundtrack);
  await stream.start();
  for (const f of video) await stream.pushVideo(f);
  await stream.finish();
  // Packets are pulled once per cluster, in time order, never for the whole video at once.
  expect(soundtrack.asked).toEqual([50, 101]);
});

test('an export that could not be completed is refused instead of written short', async () => {
  const short = source(40);
  const sink = new RecordingSink();
  const stream = writer(sink, short);
  await stream.start();
  await expect(async () => { for (const f of video) await stream.pushVideo(f); await stream.finish(); })
    .rejects.toThrow(/soundtrack/);
  expect(() => new WebmStreamWriter(new MemorySink(), { width: 720, height: 1280, durationSec: 2, audio: new Uint8Array(10), source: source() }))
    .toThrow(/Opus/);
  expect(() => new WebmStreamWriter(new MemorySink(), { width: 0, height: 1280, durationSec: 2, audio: head, source: source() }))
    .toThrow(/pixel/);
});

test('frames that do not start at zero or do not advance are refused', async () => {
  const stream = writer(new MemorySink());
  await stream.start();
  await expect(stream.pushVideo(frame(100, true))).rejects.toThrow(/keyframe/);
  const advanced = writer(new MemorySink());
  await advanced.start();
  await advanced.pushVideo(frame(0, true));
  await expect(advanced.pushVideo(frame(0, false))).rejects.toThrow(/timestamp/);
  const empty = writer(new MemorySink());
  await empty.start();
  await expect(empty.finish()).rejects.toThrow(/keyframe/);
});
