/** The saved document. The editor, a future API and the local runner all share this format. */

export const PROJECT_SCHEMA_VERSION = 1;
export type Aspect = '16:9' | '9:16' | '1:1';
export const FRAME_SIZE: Record<Aspect, { width: number; height: number }> = {
  '16:9': { width: 1280, height: 720 }, '9:16': { width: 720, height: 1280 }, '1:1': { width: 960, height: 960 },
};

export interface VoiceTuning { stability: number; similarityBoost: number; style: number; useSpeakerBoost: boolean }
export interface VoiceChoice { tuning?: VoiceTuning; pitch?: number; pauseSec?: number; providerId: string; voiceId: string; name: string; speed: number; volume: number }
export type Background = { kind: 'color'; color: string } | { kind: 'image'; assetId: string };
/** full = photo fills the frame, circle = round cut-out, closeup = zoomed on the face. */
export type Animation = 'none' | 'fade' | 'rise' | 'slide' | 'grow';
export const MOTION_CURVES = ['linear', 'in', 'out', 'smooth', 'bounce', 'hold'] as const;
export type MotionCurve = typeof MOTION_CURVES[number];
/** Position on the layer's visible interval. Translation is relative to the frame, scale to its own box. */
export interface MotionKey {
  at: number;
  dx: number;
  dy: number;
  scale: number;
  opacity: number;
  /** How this point moves to the next point. */
  curve: MotionCurve;
}
export interface LayerEffects { keyframes?: MotionKey[]; opacity?: number; zoom?: boolean; enter?: Animation; exit?: Animation; transitionMs?: number }
export interface AvatarLayout extends LayerEffects { speechMotion?: 'gentle' | 'lively'; mode: 'full' | 'circle' | 'closeup'; radius: number; x: number; y: number; scale: number }

/** Zero-based script word, scene boundary (null), or a deleted word awaiting repair. */
export type WordAnchor = number | null | 'missing';
/** Both endpoints include the chosen word, even for a single-word cue. */
export interface LayerCue { start: WordAnchor; end: WordAnchor }

interface ElementBase extends LayerEffects {
  compositionId?: string;
  id: string; name: string;
  /** Position and size as fractions of the frame, 0 to 1. x and y are the top-left corner. */
  x: number; y: number; w: number; h: number;
  /** When it shows, as fractions of the scene, 0 to 1. */
  from: number; to: number;
  cue?: LayerCue;
  hidden?: boolean;
}
export interface TextElement extends ElementBase { type: 'text'; font?: 'Auto' | FontRole | 'Studio' | 'Serif' | 'Mono'; text: string; color: string; size: number; weight: 400 | 600 | 800; align: 'left' | 'center' | 'right'; background?: string }
export interface ShapeElement extends ElementBase { type: 'shape'; shape: 'rect' | 'circle' | 'line'; color: string }
/** Source seconds are independent of a layer's fractional scene bounds. Missing options keep older projects silent. */
export interface VideoSettings {
  durationSec: number;
  inSec: number;
  outSec: number;
  fit: 'fit' | 'fill';
  loop: boolean;
  volume: number;
}
export interface ImageElement extends ElementBase {
  type: 'image'; assetId: string;
  /** A video uses the image as its poster. */
  clipAssetId?: string | null;
  video?: VideoSettings;
}
export type ChartKind = 'columns' | 'bars' | 'line' | 'donut';
export interface ChartRow { label: string; value: number }
/** Drawn from its numbers. The sign and unit are kept apart, so the numbers can count up. */
export interface ChartElement extends ElementBase {
  type: 'chart'; chart: ChartKind; title: string; rows: ChartRow[];
  prefix?: string; suffix?: string;
  /** Columns, bars and lines. A donut has a fixed color for each part. */
  color: string;
  /** Title, names and numbers. */
  ink: string; background?: string;
  /** Grows when it appears. On unless this is false. */
  build?: boolean;
}
/** Array order is paint order: the last element is on top. */
export type SceneElement = TextElement | ShapeElement | ImageElement | ChartElement;

export interface Word { text: string; start: number; end: number }
/** Scene-relative seconds, stored separately from the generated take. */
export interface CaptionTiming {
  durationSec: number;
  ranges: Array<{ start: number; end: number }>;
}
export interface TakeSegment { audioAssetId: string; /** null = show the still photo */ videoAssetId: string | null; durationSec: number }
/** A finished generation. Stale when inputHash no longer matches the scene. */
export interface SceneTake { inputHash: string; segments: TakeSegment[]; words: Word[]; durationSec: number; createdAt: number; talkingPhotoProviderId: string | null;
  /** Older takes did not record how the timestamps were obtained. */
  wordTiming?: 'provider' | 'estimated' | 'mixed';
  /** Set after "Make again". Keeps later changes on the new version instead of going back to the old one. */
  redo?: string;
  /** The source could not follow movement directions, so changing them does not make this out of date. */
  ignoresMotion?: boolean;
}

export interface SceneAction { label: string; target: string; question?: string; url?: string }
export interface SceneQuiz { question: string; answers: { label: string; correct: boolean }[]; explanation: string }
export interface Scene {
  /** Length of a scene made without narration. A voice, recording or take uses its own clock. */
  silentDurationSec?: number;
  compositions?: {id:string;name:string;html:string}[];
  interactionStyle?: { accent: string; font: 'system-ui' | 'serif' | 'monospace'; position: 'bottom' | 'right' | 'below' };
  interactions?: SceneAction[];
  quiz?: SceneQuiz;
  waitForClick?: boolean;
  language?: string;
  id: string; script: string; avatarId: string | null; voice: VoiceChoice | null;
  /** When set, this recording is used and the script is only for captions. */
  audioAssetId: string | null;
  captionTiming?: CaptionTiming | null;
  motionPrompt: string; background: Background; layout: AvatarLayout; elements: SceneElement[]; take: SceneTake | null;
}

export interface CaptionSettings {
  enabled: boolean;
  styleId: string;
  y: number;
  /** Include the visible preview captions in the exported picture. Defaults to true. */
  burnIn?: boolean;
  /** Size relative to the frame's shorter side, independent of aspect. */
  scale?: number;
  /** Clear margin on each edge as a portion of frame width or height. */
  margin?: number;
}
export interface MusicTrack {
  assetId: string; name: string; volume: number;
  /** Timeline seconds. Older tracks start immediately and repeat through the end. */
  startSec?: number; loop?: boolean;
}
/** A reminder for the people making the video. It is never drawn, spoken or sent to an AI source. */
export interface SceneNote { author?: string; replyTo?: string; id: string; sceneId: string; text: string; createdAt: number; done: boolean }
export const NOTE_LIMIT = { count: 500, chars: 2000 } as const;
/** Reads notes from storage or from a file somebody sent. Anything unclear is left out, because a bad note must never stop a project from opening. */
export function readNotes(raw: unknown, sceneIds: ReadonlySet<string>): SceneNote[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(); const notes: SceneNote[] = [];
  for (const item of raw as unknown[]) {
    if (notes.length >= NOTE_LIMIT.count) break;
    if (typeof item !== 'object' || item === null) continue;
    const { id, sceneId, text, createdAt, done, author, replyTo } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !id || id.length > 200 || seen.has(id) || typeof sceneId !== 'string' || !sceneIds.has(sceneId) || typeof text !== 'string' || !text.trim()) continue;
    seen.add(id);
    notes.push({ id, sceneId,
      ...(typeof author === 'string' && author.trim() && { author: author.trim().slice(0, 80) }),
      ...(typeof replyTo === 'string' && replyTo && replyTo.length <= 200 && { replyTo }),
      text: text.slice(0, NOTE_LIMIT.chars), createdAt: typeof createdAt === 'number' && createdAt >= 0 && createdAt <= 1e14 ? createdAt : 0, done: done === true });
  }
  return notes;
}
export interface Project {
  course?: { version:'1.2' | '2004'; threshold:number; hosted:boolean; address:string };
  motionPresets?: { name: string; effects: LayerEffects }[];
  template?: boolean;
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  id: string; title: string; aspect: Aspect; scenes: Scene[]; captions: CaptionSettings; music: MusicTrack | null;
  /** The visible "AI-generated" label. On unless this is false. */
  aiLabel?: boolean;
  /** Missing in projects made before notes existed. */
  notes?: SceneNote[];
  /** Where it is kept in this browser. Neither is part of a project file. */
  folderId?: string | null; trashedAt?: number | null;
  /** Frozen when selected. The kit may later change or be removed from the library. */
  brandSnapshot?: BrandEdition;
  brandVersion?: number;
  brandWatermark?: string;
  brandKitId: string | null; createdAt: number; updatedAt: number;
}

export type AssetKind = 'image' | 'audio' | 'video';
export interface Asset { id: string; kind: AssetKind; name: string; blob: Blob; durationSec?: number; width?: number; height?: number; createdAt: number;
  /** Result category for the Creative Studio history. Excludes source references and private prompts. */
  creative?: { kind: 'image' | 'voice' | 'music' | 'video'; aspect?: Aspect };
  /** Attribution for original scores, effects and rights-confirmed imports. */
  sound?: { kind: 'music' | 'effect'; rights: string };
  /** Whose voice a recording is. A recording cannot be used without it. */
  consent?: Consent;
  /** The project a recording or generated file was made for, so it can be deleted with it. */
  ownerId?: string;
}
/** Nobody's face or recorded voice can be used without one of these. */
export interface Consent { basis: 'self' | 'permission' | 'synthetic'; attestedAt: number; note?: string;
  expiresAt?: number;
  derivatives?: boolean;
  sharing?: boolean;
  mediaDigest?: string;
  proofDigest?: string;
  derivedFrom?: string;
}
export interface Avatar { illustration?: string; starterId?: string; identityId?: string; voice?: VoiceChoice | null; voiceDescription?: string; id: string; name: string; photoAssetId: string; consent: Consent; createdAt: number }
export type FontRole='Body'|'Title'|'Label';
export interface BrandFont {id:string;name:string;file?:Blob}
export interface BrandMotion {id:string;kind:'Opening'|'Ending'|'Lower third';title:string;subtitle:string;enter:Animation;exit:Animation;ms:number}
export interface BrandEdition {
  id: string; name: string; colors: string[]; logoAssetId: string | null; createdAt: number;
  fonts?: Partial<Record<FontRole, BrandFont>>; motions?: BrandMotion[];
  assetIds?: string[]; logoAssetIds?: string[]; avatarIds?: string[];
  revision?: number; updatedAt?: number;
}
export interface BrandKit extends BrandEdition {
  previous?: BrandEdition[]; following?: BrandEdition[];
  lastRevision?: number;
}
export interface ExportedVideo {
  permissions?: { avatars: string[]; recordings: string[] };
  /** Saved with the render, so later script edits never change this version's words. */
  subtitles?: { srt: string; vtt: string; /** Keep the optional text track clear of burned-in subtitles. */ linePercent?: number };
  id: string; projectId: string; title: string; assetId: string; mimeType: string; durationSec: number; createdAt: number }
