import { inputTracks } from '../../modules/common/media-input.ts';
import type { Cue } from '../../modules/clipping/segments.ts';
import type { Media } from '../../modules/common/files.tsx';

export interface SpeechPart {
  text: string;
  timestamp: [number | null, number | null];
}
export type SpeechReply = { error: string } | { progress: string } | { parts: SpeechPart[]; language:string };

export function toCues(parts: SpeechPart[], duration: number) {
  const rows: Cue[] = [];
  let group: Cue | undefined;
  const flush = () => {
    if (group && group.text && group.end > group.start) rows.push(group);
    group = undefined;
  };
  for (const [index, word] of parts.entries()) {
    const value = word.text.trim();
    if (!value) continue;
    const from = Math.max(0, word.timestamp[0] ?? group?.end ?? rows.at(-1)?.end ?? 0);
    const finish = word.timestamp[1] ?? parts[index + 1]?.timestamp[0] ?? Math.min(duration, from + 2);
    if (!Number.isFinite(finish) || !Number.isFinite(from) || from >= duration) continue;
    const to = Math.min(duration, Math.max(from + 0.04, finish));
    if (group && (from - group.end > 0.65 || to - group.start > 4 || group.text.length + value.length > 58)) flush();
    if (!group) group = { start: Math.max(from, rows.at(-1)?.end ?? 0), end: to, text: value };
    else {
      group.end = Math.max(to, group.end);
      group.text += /^\s/.test(word.text) ? ' ' + value : value;
    }
    if (/\p{Sentence_Terminal}$/u.test(value)) flush();
  }
  flush();
  return rows;
}

/** Preserve any leading gap between the first video frame and the start of the audio track. */
export function speechSamples(audio: AudioBuffer, seconds: number, audioStart = 0) {
  const samples = new Float32Array(Math.ceil(seconds*audio.sampleRate));
  const offset = Math.round(audioStart*audio.sampleRate);
  const channels = Array.from({length:audio.numberOfChannels},(_,c)=>audio.getChannelData(c));
  let peak=0;
  for (let i=Math.max(0,-offset); i<Math.min(audio.length,samples.length-offset); i++) {
    let sum=0;
    for (const data of channels) sum+=data[i]!;
    const sample=sum/channels.length;
    if (!Number.isFinite(sample)) throw Error('The soundtrack contains unreadable audio. Choose another file.');
    samples[i+offset]=sample;
    peak=Math.max(peak,Math.abs(sample));
  }
  if (peak<.0001) throw Error('The audio track is silent. Choose a clip with speech.');
  return samples;
}

export async function extractSpeech(media: Media, signal: AbortSignal, sampleRate = 16000) {
  if (media.seconds > 3600) throw Error('Use a clip up to 60 minutes or load timed subtitles.');
  const {audio,audioStart} = await inputTracks(media,signal,true,sampleRate);
  if (!audio) throw Error('No decodable audio track. Import a transcript or try another video.');
  return speechSamples(audio,media.seconds,audioStart);
}

export async function transcribeWords(media: Media, signal: AbortSignal, onProgress: (label: string) => void,
  language = '', onLanguage?: (label:string)=>void) {
  onProgress('Reading the audio track…');
  const audio = await extractSpeech(media, signal);
  signal.throwIfAborted();
  return new Promise<SpeechPart[]>((resolve, reject) => {
    const worker = new Worker(new URL('./transcribe-worker.ts', import.meta.url), { type: 'module' });
    const cancel = () => {
      worker.terminate();
      reject(signal.reason);
    };
    const close = () => {
      signal.removeEventListener('abort', cancel);
      worker.terminate();
    };
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = (e) => {
      close();
      reject(Error(e.message || 'Could not start the local speech worker.'));
    };
    worker.onmessage = ({ data }: MessageEvent<SpeechReply>) => {
      if ('progress' in data) {
        onProgress(data.progress);
        return;
      }
      close();
      if ('error' in data) {
        reject(Error(data.error));
        return;
      }
      if (data.parts.length) { onLanguage?.(data.language); resolve(data.parts); }
      else reject(Error('No speech detected. Try importing timed subtitles.'));
    };
    onProgress('Loading the local speech model…');
    worker.postMessage({audio,language}, [audio.buffer]);
  });
}

export async function transcribe(media: Media, signal: AbortSignal, onProgress: (label: string) => void) {
  const cues = toCues(await transcribeWords(media, signal, onProgress), media.seconds);
  if (!cues.length) throw Error('No speech detected. Try importing timed subtitles.');
  return cues;
}
