/** Brings the speech of different scenes to a similar loudness. Recordings and generated voices often differ. */
export interface SpeechLevel { /** RMS of the parts where somebody is speaking. */ level: number; peak: number; /** How much speech was measured. */ blocks: number }

const BLOCK_SEC = 0.4;
/** Blocks quieter than this are room noise or a pause. */
const FLOOR = 0.003;
const MIN_GAIN = 0.5; const MAX_GAIN = 2; const CEILING = 0.98;

/** Pauses are left out, so a slow speaker does not count as a quiet one. */
export function speechLevel(channels: readonly Float32Array[], sampleRate: number): SpeechLevel {
  const length = channels[0]?.length ?? 0; const size = Math.max(1, Math.round(sampleRate * BLOCK_SEC));
  const means: number[] = []; let peak = 0;
  for (let from = 0; from < length; from += size) {
    const to = Math.min(length, from + size); let sum = 0;
    for (const data of channels) for (let i = from; i < to; i++) { const v = data[i]!; sum += v * v; peak = Math.max(peak, Math.abs(v)); }
    means.push(sum / ((to - from) * channels.length));
  }
  const loudest = means.reduce((a, b) => Math.max(a, b), 0);
  // A block counts when it is within 20 dB of the loudest one and above the noise floor.
  const speaking = means.filter((m) => m >= FLOOR ** 2 && m >= loudest / 100);
  const level = speaking.length ? Math.sqrt(speaking.reduce((a, b) => a + b, 0) / speaking.length) : 0;
  return { level, peak, blocks: speaking.length };
}

/** Several recordings of one scene count as one, weighted by how much speech each holds. */
export function joinLevels(parts: readonly SpeechLevel[]): SpeechLevel {
  const blocks = parts.reduce((n, p) => n + p.blocks, 0);
  const level = blocks ? Math.sqrt(parts.reduce((sum, p) => sum + p.level ** 2 * p.blocks, 0) / blocks) : 0;
  return { level, peak: parts.reduce((a, p) => Math.max(a, p.peak), 0), blocks };
}

/**
 * The volume to play each scene at. `volume` is what the user chose and stays in force: matching
 * evens out the recordings, then the chosen volume applies. A boost never pushes a peak into clipping.
 */
export function matchedVolumes(scenes: readonly { speech: SpeechLevel; volume: number }[]): number[] {
  const heard = scenes.map((s) => s.speech.level).filter((level) => level > 0).sort((a, b) => a - b);
  const middle = heard.length >> 1;
  const target = heard.length % 2 ? heard[middle]! : heard.length ? Math.sqrt(heard[middle - 1]! * heard[middle]!) : 0;
  return scenes.map(({ speech, volume }) => {
    if (!speech.level || !target) return volume;
    let gain = Math.max(MIN_GAIN, Math.min(MAX_GAIN, target / speech.level));
    if (gain > 1 && volume > 0) gain = Math.max(1, Math.min(gain, CEILING / (speech.peak * volume)));
    return volume * gain;
  });
}
