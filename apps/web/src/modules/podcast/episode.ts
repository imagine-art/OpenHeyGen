import type { Asset, Avatar, Scene, SceneTake, VoiceChoice } from '@openheygen/contracts';
import { checkPermission, estimateScene, estimateSpeechSeconds, hasConsent, references, spokenText, takeResolution, type BoundProvider, type StudioStore } from '@openheygen/studio-core';
import { describeCost, photoSource, totalCost } from '../../editor/generate.ts';
import { captions } from '../clipping/segments.ts';
import type { PicName } from '../common/parts.tsx';
import { draftProject } from '../../pages/common/projects.ts';
import { brandRule, checkPresenters } from '../../pages/brand/policy.ts';
import { currentTeam } from '../../pages/team/client.ts';
import { parseScript } from '../../pages/common/script-text.ts';
import { namedDialogue, podcastfyDialogue, reviewDialogue, turns } from './script.ts';

export interface Speaker {
  name: string;
  voice?: VoiceChoice | null;
  id?: string;
  language: string;
  pic: PicName;
  at: string;
}
export interface Episode {
  title?: string;
  archiveId?: string;
  writer?: 'document' | 'studio';
  shots?: string;
  takes?: Record<number, SceneTake>;
  /** A saved mix belongs to these lines and voices. Visual changes do not alter the mix. */
  audioAssetId?: string;
  cast: [Speaker, Speaker];
  own: boolean;
  topic: string;
  script: string;
  quality: '480p' | '720p';
  layout: string;
  length: string;
  scene: string;
  photo?: File;
}
export const trial='Host: How do you find a quiet place to record?\nGuest: Listen for a room with a soft rug and heavy curtains.\nHost: What should I check before we start?\nGuest: Record ten seconds and play it back in headphones.';

export const exampleScript = [
  'Host: Why do we remember a street better after walking it?',
  'Guest: On foot, you have time to notice small things. A blue gate, a steep step, the smell of bread.',
  'Host: So the trick is to slow down?',
  'Guest: Try drawing your route when you get home. See which details return first.',
].join('\n');

/** readDocument folds line breaks. Here a line break can change the speaker. */
export async function readDialogue(file: File) {
  if (!/\.(md|markdown|txt|srt|vtt)$/i.test(file.name) || file.size > 1024 ** 2)
    throw Error('Choose a text, Markdown or subtitle file up to 1 MB.');
  const text = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  // The shared subtitle reader strips tags and joins lines within a cue. Keep
  // speaker boundaries even when both people speak in the same subtitle.
  const script = /\.(srt|vtt)$/i.test(file.name)
    ? captions(text.replace(/<v(?:\.[^\s>]+)*\s+(host|guest)>[ \t]*/gi, '\u001e$1: ')
        .replace(/^[ \t]*-?[ \t]*(host|guest)\s*:/gim, '\u001e$1:'))
        .map(cue => cue.text.replace(/ *\u001e/g, '\n').trim()).join('\n')
    : /\.(md|markdown)$/i.test(file.name)
      ? text.split('\n').flatMap(line => parseScript(line, file.name)).join('\n')
      : podcastfyDialogue(text.trim());
  turns(script);
  return script;
}

/** Some script sources supply unlabeled spoken sentences. Alternate only those drafts. */
export function writerDialogue(scenes: string[]) {
  let draft = podcastfyDialogue(scenes.join('\n'));
  // Some writers name the speakers. A draft with more names is labelled below, for the person to review.
  try { draft = namedDialogue(draft).text; } catch { /* more than two names */ }
  const lines = draft.split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) throw Error('No script came back. Try a more specific topic.');
  if (lines.some(line => /^(?:\*\*)?(?:host|guest)(?:\*\*)?\s*:/i.test(line))) return lines.join('\n');
  const parts = lines.length === 1 && typeof Intl.Segmenter !== 'undefined'
    ? Array.from(new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(lines[0]!), part => part.segment.trim())
    : lines;
  return reviewDialogue(parts);
}

export function episodeScenes(episode: Episode, picture?: string) {
  const lines = turns(episode.script);
  const names = namedDialogue(episode.script).names.map(name => /^(host|guest)$/i.test(name) ? '' : name);
  const long = lines.findIndex(line => line.text.length > 200_000);
  if (long !== -1) throw Error('Split turn ' + (long + 1) + ' into shorter turns of up to 200,000 characters.');
  if (episode.scene.length > 10_000) throw Error('Shorten the presenter movement to 10,000 characters.');
  const project = draftProject({
    title: episode.title?.trim() || 'Podcast · ' + lines[0]!.text.slice(0, 55),
    aspect: episode.layout.startsWith('9') ? '9:16' : '16:9',
    scripts: lines.map(line => line.text),
  });
  for (const [i, line] of lines.entries()) {
    const who = episode.cast[line.speaker], scene = project.scenes[i]!;
    scene.avatarId = who.id ?? null;
    // Studio can accept a recording for this turn instead of an English-only voice.
    scene.voice = who.voice?.providerId === 'browser-voice' && who.language !== 'English' ? null : who.voice ?? null;
    scene.motionPrompt = episode.scene;
    scene.language = who.language;
    scene.take = episode.takes?.[i] ?? null;
    scene.background = picture ? { kind: 'image', assetId: picture }
      : { kind: 'color', color: line.speaker ? '#17334c' : '#392a52' };
    scene.layout = episode.shots === 'Alternating sides'
      ? { mode: 'circle', scale: .73, x: line.speaker ? .67 : .33, y: .5, radius: 0, speechMotion: 'lively' }
      : episode.shots === 'Close-ups'
        ? { mode: 'closeup', radius: 0, scale: 1, x: .5, y: .5, speechMotion: 'lively' }
        : { mode: 'circle', radius: 0, scale: .85, x: .5, y: .43, speechMotion: 'lively' };
    scene.elements.push({ type: 'text', id: crypto.randomUUID(), name: 'Speaker',
      text: (names[line.speaker] || (who.id ? who.name : line.speaker ? 'Guest' : 'Host')).slice(0, 70),
      x: .05, y: .05, w: .9, h: .1, size: 30, weight: 600, from: 0, to: 1, color: '#ffffff', background: '#172031',
      align: 'center' });
  }
  return {lines, project, names};
}

export function buildEpisode(episode: Episode, picture?: string) {
  return episodeScenes(episode, picture).project;
}

/** Use the same speech splitting, voice binding and animation quote as Studio. */
export function episodeReview(episode: Episode, voice: BoundProvider | null, face: BoundProvider | null) {
  const {lines, project, names} = episodeScenes(episode);
  const samples: [Scene?, Scene?] = [];
  let seconds = 0;
  const estimates = project.scenes.map((scene, i) => {
    samples[lines[i]!.speaker] ??= scene;
    seconds += estimateSpeechSeconds(spokenText(scene), scene.voice?.speed);
    const animation = photoSource(scene, face);
    if (!animation || !voice || voice.adapter.manifest.id !== scene.voice?.providerId ||
        voice.adapter.voice?.lab?.isRevoked?.(scene.voice.voiceId)) return null;
    return estimateScene(scene, voice, animation, episode.quality);
  });
  const count = lines.length;
  return {lines, samples, names, count, seconds, cost: describeCost(totalCost(estimates), count)};
}

export async function episodeProject(store: StudioStore, episode: Episode, signal: AbortSignal) {
  signal.throwIfAborted();
  const project = buildEpisode(episode);
  const presenters: Avatar[] = [];
  const portraits = new Map<string, Asset>();
  for (const id of references(project).avatars) {
    const who = episode.cast.find(s => s.id === id)!;
    const avatar = await store.avatars.get(id);
    signal.throwIfAborted();
    const portrait = avatar && hasConsent(avatar) ? await store.assets.get(avatar.photoAssetId) : undefined;
    if (!avatar || portrait?.kind !== 'image')
      throw Error('Choose a new presenter for ' + who.name + '. The portrait is missing or permission was withdrawn.');
    await checkPermission(store, avatar);
    presenters.push(avatar);
    portraits.set(avatar.photoAssetId, portrait);
    signal.throwIfAborted();
  }
  await checkPresenters(project, brandRule(currentTeam(), project.id), presenters, portraits);
  for (const scene of project.scenes) {
    signal.throwIfAborted();
    if (!scene.take) continue;
    if (await takeResolution(scene) !== episode.quality) {
      scene.take = null;
      continue;
    }
    for (const part of scene.take.segments) {
      signal.throwIfAborted();
      if ((await store.assets.get(part.audioAssetId))?.kind !== 'audio' ||
          (part.videoAssetId && (await store.assets.get(part.videoAssetId))?.kind !== 'video')) {
        scene.take = null;
        break;
      }
    }
  }
  return project;
}

type Turn = { speaker: 0 | 1; text: string };

/** Keep generated takes aligned across turn insertions, deletions, and reorderings. */
function preserveTakes(
  before: Turn[],
  after: Turn[],
  previous: Record<number, SceneTake>,
  beforeCast: [Speaker, Speaker],
  afterCast: [Speaker, Speaker],
): Record<number, SceneTake> {
  const m = before.length, n = after.length;
  const cols = n + 1;
  const dp = new Uint16Array((m + 1) * cols);
  const same = (a: Turn, b: Turn) => a.speaker === b.speaker && a.text === b.text;
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i * cols + j] = same(before[i]!, after[j]!)
        ? dp[(i + 1) * cols + (j + 1)]! + 1
        : Math.max(dp[(i + 1) * cols + j]!, dp[i * cols + (j + 1)]!);
    }
  }
  const takes: Record<number, SceneTake> = {};
  const usedBefore = new Set<number>();
  const matchedAfter = new Set<number>();
  // Pass 1: preserve relative order via the longest common subsequence of turns.
  for (let i = 0, j = 0; i < m && j < n;) {
    const a = before[i]!, b = after[j]!;
    if (same(a, b) && dp[i * cols + j] === dp[(i + 1) * cols + (j + 1)]! + 1) {
      const take = previous[i];
      if (take && beforeCast[a.speaker] === afterCast[b.speaker]) {
        takes[j] = take;
        usedBefore.add(i);
      }
      matchedAfter.add(j);
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + (j + 1)]!) {
      i++;
    } else {
      j++;
    }
  }
  // Pass 2: carry over takes for unchanged turns that were moved or reordered.
  const leftover = new Map<string, number[]>();
  for (let i = 0; i < m; i++) {
    if (usedBefore.has(i) || !previous[i]) continue;
    const turn = before[i]!;
    if (beforeCast[turn.speaker] !== afterCast[turn.speaker]) continue;
    const key = turn.speaker + '\0' + turn.text;
    const queue = leftover.get(key);
    if (queue) queue.push(i);
    else leftover.set(key, [i]);
  }
  for (let j = 0; j < n; j++) {
    if (matchedAfter.has(j)) continue;
    const turn = after[j]!;
    const key = turn.speaker + '\0' + turn.text;
    const index = leftover.get(key)?.shift();
    if (index !== undefined) takes[j] = previous[index]!;
  }
  return takes;
}

export function updateEpisode(episode: Episode, patch: Partial<Episode>): Episode {
  const next = { ...episode, ...patch };
  if (episode.script !== next.script || episode.cast !== next.cast) next.audioAssetId = undefined;
  if (!episode.takes || !Object.keys(episode.takes).length || patch.takes) return next;
  let takes: Record<number, SceneTake> = {};
  if (next.quality === episode.quality && next.scene === episode.scene) {
    if (next.script === episode.script && next.cast === episode.cast) return next;
    try {
      takes = preserveTakes(turns(episode.script), turns(next.script), episode.takes, episode.cast, next.cast);
    } catch { /* Undo restores the previous take while the script is incomplete. */ }
  }
  return { ...next, takes };
}
