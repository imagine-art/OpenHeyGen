import type { CaptionTiming, Project, Scene, SceneTake, Word } from '@openheygen/contracts';
import type { CaptionStyle } from './api.ts';
import { estimateSpeechSeconds } from './speech.ts';
import { isSilentScene } from './project.ts';
import { joinWords, tokenize } from './text.ts';

export const CAPTION_STYLES: CaptionStyle[] = [
  { id: 'plain', name: 'Plain', color: '#ffffff', highlight: '#ffffff', background: 'rgba(12, 20, 16, 0.72)', uppercase: false, weight: 600, outline: false },
  { id: 'marker', name: 'Marker', color: '#1b231f', highlight: '#a63a00', background: '#fff3c4', uppercase: false, weight: 600, outline: false },
  { id: 'poster', name: 'Poster', color: '#ffffff', highlight: '#ffd23f', background: null, uppercase: true, weight: 800, outline: true },
  { id: 'fern', name: 'Fern', color: '#eafff3', highlight: '#7ef0b2', background: '#123b28', uppercase: false, weight: 600, outline: false },
  { id: 'coral', name: 'Coral', color: '#ffffff', highlight: '#ff9d85', background: null, uppercase: false, weight: 800, outline: true },
  { id: 'paper', name: 'Paper', color: '#5c6761', highlight: '#101814', background: '#ffffff', uppercase: false, weight: 800, outline: false },
  { id: 'signal', name: 'Signal', color: '#ffffff', highlight: '#8fe9ff', background: '#17255a', uppercase: true, weight: 800, outline: false },
];
export function captionStyle(id: string): CaptionStyle { return CAPTION_STYLES.find((s) => s.id === id) ?? CAPTION_STYLES[0]!; }

/** Spreads words over a duration by how long each takes to say. Used when a provider returns no timing. */
export function estimateWords(text: string, durationSec: number, offset = 0): Word[] {
  const tokens = tokenize(text).map((t) => ({ text: t.text, weight: Math.max(0.08, estimateSpeechSeconds(t.text)) }));
  const total = tokens.reduce((sum, t) => sum + t.weight, 0);
  let at = 0;
  return tokens.map(({ text: word, weight }) => {
    const start = offset + (at / total) * durationSec; at += weight;
    return { text: word, start, end: offset + (at / total) * durationSec };
  });
}

/** Keeps provider timing in order and inside the audio, then moves it to its place in the scene. */
export function placeWords(words: readonly Word[], durationSec: number, offset = 0): Word[] {
  let last = 0;
  return words.filter((w) => w.text.trim() && Number.isFinite(w.start) && Number.isFinite(w.end)).map((w) => {
    const start = Math.min(durationSec, Math.max(last, w.start)); last = start;
    return { text: w.text.trim(), start: offset + start, end: offset + Math.min(durationSec, Math.max(start, w.end)) };
  });
}

/** Seconds a scene lasts: the real take, or an estimate from the script before it is generated. */
export function sceneDuration(scene: Scene): number {
  if (isSilentScene(scene)) return scene.silentDurationSec;
  if (scene.take) return scene.take.durationSec;
  if (scene.audioAssetId && scene.captionTiming && validCaptionTiming(scene.captionTiming)) return scene.captionTiming.durationSec;
  return Math.max(2, estimateSpeechSeconds(scene.script, scene.voice?.speed));
}

export interface ScriptTrack {
  words: readonly Word[];
  source: NonNullable<SceneTake['wordTiming']> | 'saved';
  duration: number;
}

export const wordKey = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\p{P}/gu, '') || text;
const tracks = new WeakMap<Scene, { words: Word[]; source: ScriptTrack['source']; duration: number; script: string; take: Scene['take']; recording: Scene['audioAssetId']; timing: Scene['captionTiming'] }>();

/** Scenes are immutable editor snapshots. Resolve once, even when painting many layers per frame. */
function resolveTrack(scene: Scene) {
  const cached = tracks.get(scene);
  const duration = sceneDuration(scene);
  // Wrong captions are worse than a second look, so also check what they were made from.
  if (cached && cached.script === scene.script && cached.take === scene.take && cached.recording === scene.audioAssetId && cached.timing === scene.captionTiming && cached.duration === duration) return cached;
  const timed = timedCues(scene)?.flatMap((cue) => cue.words);
  let words = timed ?? (scene.take?.words.length && !scene.audioAssetId ? scene.take.words : estimateWords(scene.script, duration));
  let source: ScriptTrack['source'] = timed ? 'saved' : 'estimated';
  if (words === scene.take?.words) {
    // A service may omit punctuation, split words, expand numbers, or return part of the script.
    // Captions and the cue picker must show the script, including words respelled for the voice.
    const tokens = tokenize(scene.script);
    const matches = tokens.length === words.length && words.every((w, i) =>
      wordKey(w.text) === wordKey(tokens[i]!.text) && w.start >= (words[i - 1]?.start ?? 0)
      && w.start < w.end && w.end <= duration + 0.001);
    if (matches) {
      source = scene.take.wordTiming ?? 'saved';
      words = words.map((w, i) => ({ ...w, text: tokens[i]!.text, end: Math.min(duration, w.end) }));
    } else words = estimateWords(scene.script, duration);
  }
  const track = { duration, words, source, script: scene.script, take: scene.take, recording: scene.audioAssetId, timing: scene.captionTiming };
  tracks.set(scene, track);
  return track;
}

export function scriptTrack(scene: Scene): ScriptTrack { return resolveTrack(scene); }

/** Word timing from the start of the scene. A recording's captions follow the script as it is now, not as it was generated. */
export function sceneWords(scene: Scene): Word[] {
  // Older projects sometimes carry only the provider transcript.
  if (!scene.script.trim() && scene.take?.words.length && !scene.audioAssetId) return scene.take.words;
  return resolveTrack(scene).words;
}

const SENTENCE_END = /[.!?…。！？؟۔।]["'”’»)」』）]*$/u;
/** Titles that come before a name, and letters with dots such as "U.S." or "e.g.". Their dot rarely ends a sentence. */
const ABBREVIATION = /^["'“‘«(「『（]*(?:(?:Mr|Mrs|Ms|Dr|Prof|St|Mt|Gen|Col|Capt|Lt|Sgt|Sen|Rev|Hon|vs)\.|(?:\p{L}\.)+)$/u;
export const endsSentence = (word: string) => SENTENCE_END.test(word) && !ABBREVIATION.test(word);

export interface Cue { words: Word[]; start: number; end: number; /** Set by hand, so it ends exactly there. */ exact?: boolean }
export function buildCues(words: readonly Word[], maxChars = 42, maxSeconds = 5): Cue[] {
  const cues: Cue[] = [];
  let current: Word[] = [];
  const flush = () => { if (current.length) cues.push({ words: current, start: current[0]!.start, end: current.at(-1)!.end }); current = []; };
  for (const w of words) {
    const last = current.at(-1);
    if (last && (joinWords([...current, w].map((x) => x.text)).length > maxChars || w.end - current[0]!.start > maxSeconds
      || w.start - last.end > 0.7 || endsSentence(last.text))) flush();
    current.push(w);
  }
  flush();
  return cues;
}
/** Keep editable lines independent of aspect ratio, playback speed and export format. */
export function recordingCues(script: string, duration: number): Cue[] {
  return buildCues(estimateWords(script, duration), 30, Infinity);
}

export function cueText(cue: Cue): string {
  return joinWords(cue.words.map((word) => word.text));
}

const checked = new WeakMap<CaptionTiming, boolean>();
/** Lines in order, inside the recording. Asked for on every frame, so each saved timing is only read once. */
export function validCaptionTiming(timing: CaptionTiming): boolean {
  let ok = checked.get(timing);
  if (ok === undefined) checked.set(timing, ok = inOrder(timing));
  return ok;
}
function inOrder(timing: CaptionTiming): boolean {
  const { durationSec, ranges } = timing;
  if (!Number.isFinite(durationSec) || durationSec <= 0 || !ranges.length) return false;
  let end = 0;
  for (const range of ranges) {
    if (!Number.isFinite(range.start) || !Number.isFinite(range.end) ||
        range.start < end || range.end <= range.start || range.end > durationSec) return false;
    end = range.end;
  }
  return true;
}

export function timedCues(scene: Scene): Cue[] | null {
  const timing = scene.captionTiming;
  if (!scene.audioAssetId || !timing || !validCaptionTiming(timing)) return null;
  const duration = scene.take?.durationSec ?? timing.durationSec;
  if (duration <= 0) return null;
  const lines = recordingCues(scene.script, timing.durationSec);
  if (lines.length !== timing.ranges.length) return null;
  const scale = duration / timing.durationSec;
  return lines.map((line, index) => {
    const range = timing.ranges[index]!;
    const start = range.start * scale; const end = Math.min(duration, range.end * scale);
    const span = line.end - line.start;
    const words = line.words.map((word) => ({
      text: word.text,
      start: word.start === line.start ? start : start + (word.start - line.start) / span * (end - start),
      end: word.end === line.end ? end : start + (word.end - line.start) / span * (end - start),
    }));
    return { start, end, words, exact: true };
  });
}

export function sceneCues(scene: Scene, maxChars: number, maxSeconds = 5): Cue[] {
  return timedCues(scene) ?? buildCues(sceneWords(scene), maxChars, maxSeconds);
}

/** Estimated captions linger briefly. An edited end is a hard stop, even in a short pause. */
export function cueAt(cues: readonly Cue[], time: number): Cue | undefined {
  const cue = cues.findLast((c) => c.start <= time);
  return cue && time < cue.end + (cue.exact ? 0 : 0.35) ? cue : undefined;
}

const stamp = (ms: number) => {
  const pad = (n: number, size = 2) => String(n).padStart(size, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};
/** One formatter for project exports and standalone subtitle tools. */
export function subtitleText(cues: readonly { text:string; start:number; end:number }[], vtt=false): string {
  if (!cues.length) return '';
  const time = (ms:number) => vtt ? stamp(ms).replace(',', '.') : stamp(ms);
  let lastEnd=0;
  const blocks = cues.map((cue,i)=>{
    const start=Math.max(lastEnd,Math.round(cue.start*1000));
    lastEnd=Math.max(start+1,Math.round(cue.end*1000));
    const line=cue.text.trim().replace(/\s*[\r\n]+\s*/g, ' ');
    const text=vtt ? line.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;') : line.replaceAll('-->', '→');
    return `${i+1}\n${time(start)} --> ${time(lastEnd)}\n${text}\n`;
  });
  return (vtt ? 'WEBVTT\n\n' : '') + blocks.join('\n');
}
/** Scenes without a generated take use the same estimated clock as the preview. */
export function buildSrt(project: Project, vtt = false): string {
  const cues: Word[] = [];
  let offset = 0;
  for (const scene of project.scenes) {
    for (const cue of sceneCues(scene, 74, 6)) {
      cues.push({ start:offset+cue.start, end:offset+cue.end, text:cueText(cue) });
    }
    offset += sceneDuration(scene);
  }
  return subtitleText(cues,vtt);
}
