/**
 * Opus packets on demand. The writer asks for as many as the next cluster holds, so the soundtrack
 * of a long export is never held in memory as a whole.
 */
import { cancellable, throwIfCancelled } from './errors.ts';
import { PACKET_MS, SAMPLE_RATE, type AudioSource, type Bytes } from './webm-stream.ts';

const AUDIO: AudioEncoderConfig = { codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 128_000 };
/** The browser keeps at most this many seconds of encoded audio queued ahead of us. */
const QUEUE = 50;

function copy(chunk: EncodedAudioChunk): Bytes {
  const data = new Uint8Array(chunk.byteLength);
  chunk.copyTo(data);
  return data;
}

export class OpusFeed implements AudioSource {
  readonly packets: Bytes[] = [];
  #head?: Bytes;
  #failure?: DOMException;
  #encoder?: AudioEncoder;
  #at = 0;
  #waiters: (() => void)[] = [];
  /** A final packet of silence covers the Opus lookahead even if flush() doesn't pad it. */
  readonly #end: number;
  readonly #frames = SAMPLE_RATE * PACKET_MS / 1000;

  constructor(private readonly buffer: AudioBuffer, private readonly signal: AbortSignal) {
    this.#end = buffer.length + this.#frames;
  }

  get head(): Bytes {
    if (!this.#head) throw new Error('The browser returned no Opus audio header.');
    return this.#head;
  }

  #wake() {
    const waiting = this.#waiters;
    this.#waiters = [];
    for (const resume of waiting) resume();
  }

  /** Starts the encoder and returns the Opus header, which the container needs before its first byte. */
  async start(): Promise<Bytes> {
    throwIfCancelled(this.signal);
    this.#encoder = new AudioEncoder({
      error: (error) => { this.#failure = error; this.#wake(); },
      output: (chunk, meta) => {
        const description = meta?.decoderConfig?.description;
        if (description) {
          this.#head = ArrayBuffer.isView(description)
            ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength).slice()
            : new Uint8Array(description).slice();
        }
        this.packets.push(copy(chunk));
        this.#wake();
      },
    });
    this.#encoder.configure(AUDIO);
    await this.fill(1);
    return this.head;
  }

  /** Encodes until at least `count` packets exist, waiting for the codec instead of busy-looping. */
  async fill(count: number): Promise<void> {
    while (this.packets.length < count) {
      throwIfCancelled(this.signal);
      if (this.#failure) throw this.#failure;
      if (!this.#encoder) throw new Error('The soundtrack encoder has not started.');
      if (this.#at < this.#end) {
        this.#encodeNext();
        if (this.#encoder.encodeQueueSize >= QUEUE) await new Promise((resolve) => setTimeout(resolve, 4));
        else await this.#wait();
      } else {
        await this.#wait();
      }
    }
  }

  /** Waits for the next packet, but never forever: a codec that stops answering must not freeze the export. */
  #wait() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('The browser did not encode the full soundtrack.')), 5_000);
    });
    const packet = new Promise<void>((resolve) => this.#waiters.push(resolve));
    return Promise.race([packet, timeout]).finally(() => clearTimeout(timer));
  }

  #encodeNext() {
    const encoder = this.#encoder!;
    const left = this.buffer.getChannelData(0), right = this.buffer.getChannelData(1);
    const i = this.#at;
    const data = new Float32Array(this.#frames * 2);
    for (let j = 0; j < this.#frames && i + j < this.buffer.length; j++) {
      data[2 * j] = left[i + j]!;
      data[2 * j + 1] = right[i + j]!;
    }
    this.#at += this.#frames;
    const packet = new AudioData({ data, format: 'f32', timestamp: (i / this.#frames) * PACKET_MS * 1000,
      numberOfFrames: this.#frames, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
    try { encoder.encode(packet); } finally { packet.close(); }
  }

  /** Flushes the codec and closes it. The header must exist by now. */
  async finish(): Promise<void> {
    const encoder = this.#encoder;
    if (!encoder) throw new Error('The soundtrack encoder has not started.');
    try {
      if (encoder.state !== 'closed') await cancellable(this.signal, encoder.flush());
      throwIfCancelled(this.signal);
      if (!this.#head) throw new Error('The browser returned no Opus audio header.');
    } finally { this.close(); }
  }

  close() {
    if (this.#encoder && this.#encoder.state !== 'closed') this.#encoder.close();
    this.#encoder = undefined;
    this.#wake();
  }
}
