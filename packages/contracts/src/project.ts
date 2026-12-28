/** The saved document. The editor, a future API and the local runner all share this format. */

export const PROJECT_SCHEMA_VERSION = 1;
export type Aspect = '16:9' | '9:16' | '1:1';
export const FRAME_SIZE: Record<Aspect, { width: number; height: number }> = {
  '16:9': { width: 1280, height: 720 }, '9:16': { width: 720, height: 1280 }, '1:1': { width: 960, height: 960 },
};

export interface VoiceChoice { providerId: string; voiceId: string; name: string; speed: number; volume: number }
export type Background = { kind: 'color'; color: string } | { kind: 'image'; assetId: string };
/** full = photo fills the frame, circle = round cut-out, closeup = zoomed on the face. */
export interface AvatarLayout { mode: 'full' | 'circle' | 'closeup'; radius: number; x: number; y: number; scale: number }

/** Zero-based script word, scene boundary (null), or a deleted word awaiting repair. */
export type WordAnchor = number | null | 'missing';
/** Both endpoints include the chosen word, even for a single-word cue. */
export interface LayerCue { start: WordAnchor; end: WordAnchor }

/** One move into or out of place. side is the edge of the frame a slide comes from or leaves to. */
export type LayerMove = { effect: 'fade' | 'grow'; seconds: number } | { effect: 'slide'; side: 'left' | 'right' | 'top' | 'bottom'; seconds: number };
/** Played inside the time the layer is shown. Without one, the layer appears or disappears at once. */
export interface LayerMotion { in?: LayerMove; out?: LayerMove }
export const MOTION_SECONDS = { min: 0.1, start: 0.5, max: 3 } as const;

interface ElementBase {
  id: string; name: string;
  /** Position and size as fractions of the frame, 0 to 1. x and y are the top-left corner. */
  x: number; y: number; w: number; h: number;
  /** Manual timing, also the fallback for an unresolved cue or an older reader. */
  from: number; to: number;
  cue?: LayerCue;
  motion?: LayerMotion;
  hidden?: boolean;
}
export interface TextElement extends ElementBase { type: 'text'; text: string; color: string; size: number; weight: 400 | 600 | 800; align: 'left' | 'center' | 'right'; background?: string }
export interface ShapeElement extends ElementBase { type: 'shape'; shape: 'rect' | 'circle' | 'line'; color: string }
export interface ImageElement extends ElementBase { type: 'image'; assetId: string }
/** Array order is paint order: the last element is on top. */
export type SceneElement = TextElement | ShapeElement | ImageElement;

export interface Word { text: string; start: number; end: number }
export interface TakeSegment { audioAssetId: string; /** null = show the still photo */ videoAssetId: string | null; durationSec: number }
/** A finished generation. Stale when inputHash no longer matches the scene. */
export interface SceneTake {
  inputHash: string; segments: TakeSegment[]; words: Word[]; durationSec: number; createdAt: number; talkingPhotoProviderId: string | null;
  /** Older takes did not record how the timestamps were obtained. */
  wordTiming?: 'provider' | 'estimated' | 'mixed';
  /** Set after "Make again". Keeps later changes on the new version instead of going back to the old one. */
  redo?: string;
  /** The source could not follow movement directions, so changing them does not make this out of date. */
  ignoresMotion?: boolean;
}

export interface Scene {
  id: string; script: string; avatarId: string | null; voice: VoiceChoice | null;
  /** When set, this recording is used and the script is only for captions. */
  audioAssetId: string | null;
  motionPrompt: string; background: Background; layout: AvatarLayout; elements: SceneElement[]; take: SceneTake | null;
}

export interface CaptionSettings { enabled: boolean; styleId: string; y: number }
export interface MusicTrack { assetId: string; name: string; volume: number }
/** A reminder for the people making the video. It is never drawn, spoken or sent to an AI source. */
export interface SceneNote { id: string; sceneId: string; text: string; createdAt: number; done: boolean }
export const NOTE_LIMIT = { count: 500, chars: 2000 } as const;
/** Reads notes from storage or from a file somebody sent. Anything unclear is left out, because a bad note must never stop a project from opening. */
export function readNotes(raw: unknown, sceneIds: ReadonlySet<string>): SceneNote[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(); const notes: SceneNote[] = [];
  for (const item of raw as unknown[]) {
    if (notes.length >= NOTE_LIMIT.count) break;
    if (typeof item !== 'object' || item === null) continue;
    const { id, sceneId, text, createdAt, done } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !id || id.length > 200 || seen.has(id) || typeof sceneId !== 'string' || !sceneIds.has(sceneId) || typeof text !== 'string' || !text.trim()) continue;
    seen.add(id);
    notes.push({ id, sceneId, text: text.slice(0, NOTE_LIMIT.chars), createdAt: typeof createdAt === 'number' && createdAt >= 0 && createdAt <= 1e14 ? createdAt : 0, done: done === true });
  }
  return notes;
}
export interface Project {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  id: string; title: string; aspect: Aspect; scenes: Scene[]; captions: CaptionSettings; music: MusicTrack | null;
  /** The visible "AI-generated" label. On unless this is false. */
  aiLabel?: boolean;
  /** Missing in projects made before notes existed. */
  notes?: SceneNote[];
  /** Where it is kept in this browser. Neither is part of a project file. */
  folderId?: string | null; trashedAt?: number | null;
  brandKitId: string | null; createdAt: number; updatedAt: number;
}

export type AssetKind = 'image' | 'audio' | 'video';
export interface Asset { id: string; kind: AssetKind; name: string; blob: Blob; durationSec?: number; width?: number; height?: number; createdAt: number;
  /** Whose voice a recording is. A recording cannot be used without it. */
  consent?: Consent;
  /** The project a generated file was made for, so it can be deleted with it. */
  ownerId?: string;
}
/** Nobody's face or recorded voice can be used without one of these. */
export interface Consent { basis: 'self' | 'permission' | 'synthetic'; attestedAt: number; note?: string }
export interface Avatar {
  id: string; name: string; photoAssetId: string; consent: Consent; createdAt: number;
  /** Local catalogue origin only. Never used as evidence of consent or imported from project files. */
  starterId?: string;
}
export interface BrandKit { id: string; name: string; colors: string[]; logoAssetId: string | null; createdAt: number }
export interface ExportedVideo { id: string; projectId: string; title: string; assetId: string; mimeType: string; durationSec: number; createdAt: number }
