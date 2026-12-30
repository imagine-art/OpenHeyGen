/** Reading, cutting and padding audio. Everything works on mono samples and is written back as 16-bit WAV. */
export interface DecodedAudio { samples: Float32Array; sampleRate: number; durationSec: number }
export type DecodeAudio = (blob: Blob) => Promise<DecodedAudio>;

/** An offline context needs no click from the user and plays nothing. */
export const decodeAudio: DecodeAudio = async (blob) => {
  const buffer = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(await blob.arrayBuffer());
  const samples = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < samples.length; i++) samples[i]! += data[i]! / buffer.numberOfChannels;
  }
  return { samples, sampleRate: buffer.sampleRate, durationSec: buffer.duration };
};

const fromSamples = (samples: Float32Array, sampleRate: number): DecodedAudio => ({ samples, sampleRate, durationSec: samples.length / sampleRate });

export function encodeWav({ samples, sampleRate }: DecodedAudio): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (at: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)); };
  tag(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); tag(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i]!)) * 32767, true);
  return new Blob([view.buffer], { type: 'audio/wav' });
}

/** Write a browser AudioBuffer as interleaved, little-endian, 16-bit PCM WAV. */
export function encodeAudioBufferWav(buffer: Pick<AudioBuffer, 'numberOfChannels' | 'length' | 'sampleRate' | 'getChannelData'>): Blob {
  const channels = buffer.numberOfChannels;
  const { length, sampleRate } = buffer;
  if (!Number.isInteger(channels) || channels < 1 || channels > 2 || !Number.isInteger(length) || length < 1
      || !Number.isInteger(sampleRate) || sampleRate < 1) {
    throw new Error('The browser returned an invalid audio buffer. Try exporting the soundtrack again.');
  }

  const dataBytes = length * channels * 2;
  if (!Number.isSafeInteger(dataBytes) || dataBytes > 0xffff_ffff - 36) {
    throw new Error('This soundtrack is too long for a standard WAV file. Split the project into shorter parts.');
  }

  const view = new DataView(new ArrayBuffer(44 + dataBytes));
  const tag = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, dataBytes, true);

  const channelData = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel));
  let offset = 44;
  for (let frame = 0; frame < length; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      const raw = channelData[channel]![frame]!;
      const sample = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
      view.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      offset += 2;
    }
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

export function padAudio(audio: DecodedAudio, minSeconds: number): DecodedAudio {
  const samples = new Float32Array(Math.max(audio.samples.length, Math.ceil(minSeconds * audio.sampleRate)));
  samples.set(audio.samples);
  return fromSamples(samples, audio.sampleRate);
}

/** Cuts long audio into the fewest provider clips, choosing quiet points within their duration limits. */
export function splitAudio(audio: DecodedAudio, maxSeconds: number, minSeconds = 0): DecodedAudio[] {
  const { samples, sampleRate } = audio;
  const max = Math.max(1, Math.floor(maxSeconds * sampleRate));
  const min = Math.min(max, Math.max(0, Math.ceil(minSeconds * sampleRate)));
  const parts: DecodedAudio[] = [];
  let start = 0;
  while (samples.length - start > max) {
    const remaining = samples.length - start;
    const count = Math.ceil(remaining / max);
    // Reserve enough duration for the remaining clips without creating an extra provider request.
    // If the minimum cannot be met, balance the clips so no unnecessary silence is added.
    const feasibleMin = Math.min(min, Math.floor(remaining / count));
    const latest = Math.min(max, remaining - (count - 1) * feasibleMin, remaining < count * min ? min : max);
    const earliest = Math.max(1, feasibleMin, remaining - (count - 1) * max, Math.floor(latest * 0.6));
    const cut = quietest(samples, start + earliest, start + latest, Math.max(1, Math.round(sampleRate * 0.06)));
    parts.push(fromSamples(samples.slice(start, cut), sampleRate));
    start = cut;
  }
  parts.push(fromSamples(samples.slice(start), sampleRate));
  return parts;
}

function quietest(samples: Float32Array, from: number, to: number, window: number): number {
  let best = to; let bestLevel = Infinity;
  for (let at = from; at + window <= to; at += Math.max(1, window >> 1)) {
    let level = 0;
    for (let i = at; i < at + window; i++) level += samples[i]! * samples[i]!;
    // On a tie the later spot wins, so fewer parts are needed.
    if (level <= bestLevel) { bestLevel = level; best = at + (window >> 1); }
  }
  return best;
}
