import type { Scene, VoiceTuning } from '@openheygen/contracts';
import { voiceLocale } from './voice-locale.ts';

export async function sha256(data: string | ArrayBuffer): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function hashBlob(blob: Blob): Promise<string> { return sha256(await blob.arrayBuffer()); }

/** The words that are spoken, without differences nobody can hear. */
type Pronouncer = (text:string,language?:string,provider?:string)=>string;
let pronounce:Pronouncer=(text)=>text;
export function setPronouncer(apply:Pronouncer){pronounce=apply;}
/** The language a scene speaks in: its own, or the voice's when it has none. */
export const speechLanguage = (scene: Pick<Scene, 'language' | 'voice'>): string | undefined => scene.language || scene.voice?.language;
export const spokenText = (scene: Scene): string => pronounce(scene.script,speechLanguage(scene),scene.voice?.providerId).replace(/\r\n?/g, '\n').trim();

export function tuningKey({ stability, similarityBoost, style, useSpeakerBoost }: VoiceTuning) {
  return JSON.stringify([stability, similarityBoost, style, useSpeakerBoost]);
}

/** The same inputs decide whether a saved take or an undo step can reuse the speech. */
export function voiceInputs(scene: Scene) {
  const voice = scene.audioAssetId
    ? ['recording', scene.audioAssetId]
    : ['speech', spokenText(scene), scene.voice?.providerId ?? null, scene.voice?.voiceId ?? null, scene.voice?.speed ?? null];
  const language = !scene.audioAssetId && voiceLocale(scene.language);
  if (language) voice.push(language);
  if (!scene.audioAssetId && (scene.voice?.pitch || scene.voice?.pauseSec)) {
    voice.push(scene.voice.pitch ?? 0, scene.voice.pauseSec ?? 0);
  }
  if (!scene.audioAssetId && scene.voice?.tuning) voice.push(tuningKey(scene.voice.tuning));
  return voice;
}

/** Layout, volume and names are applied during playback. Preserve the original key for undirected speech. */
export function sceneInputHash(scene: Scene, resolution: '480p' | '720p', talkingPhotoProviderId: string): Promise<string> {
  const voice = voiceInputs(scene);
  // Voiceovers have no video settings. Keep the existing key for drafts without a voice or recording.
  if (!scene.avatarId && (scene.voice || scene.audioAssetId)) return sha256(JSON.stringify([1, voice, null]));
  return sha256(JSON.stringify([1, voice, scene.avatarId, scene.motionPrompt.trim(), resolution, talkingPhotoProviderId]));
}

/** The scene as the source sees it. Movement directions are left out when it would ignore them, so typing some never costs a new video. */
export const seenBySource = (scene: Scene, usesMotion: boolean): Scene => (usesMotion || !scene.motionPrompt ? scene : { ...scene, motionPrompt: '' });

/** The resolution a finished take was made at, or null when the scene has changed since. */
export async function takeResolution(scene: Scene): Promise<'720p' | '480p' | null> {
  const { take } = scene;
  if (!take || (!scene.avatarId && take.segments.some(s => s.videoAssetId))) return null;
  const seen = seenBySource(scene, !take.ignoresMotion);
  for (const resolution of ['720p', '480p'] as const) if (take.inputHash === await sceneInputHash(seen, resolution, take.talkingPhotoProviderId ?? '')) return resolution;
  return null;
}
export async function isTakeCurrent(scene: Scene): Promise<boolean> { return await takeResolution(scene) !== null; }
