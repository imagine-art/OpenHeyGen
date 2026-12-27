/** Public surface of studio-core. No React, no vendor names, no knowledge of which provider runs a job. */
import type {
  Asset, AssetKind, Avatar, BrandKit, Estimate, ExportedVideo, Progress, Project, ProviderAdapter, Scene, SceneTake,
} from '@openheygen/contracts';

export interface Collection<T extends { id: string }> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  put(value: T): Promise<void>;
  remove(id: string): Promise<void>;
}
export interface StudioStore {
  projects: Collection<Project>; avatars: Collection<Avatar>; assets: Collection<Asset>;
  brandKits: Collection<BrandKit>; exports: Collection<ExportedVideo>;
  /** Paid work that was sent and not collected yet. */
  jobs: Collection<PendingJob>;
  addAsset(input: { kind: AssetKind; name: string; blob: Blob }): Promise<Asset>;
  /** Fires after any write, with the collection name. Returns an unsubscribe function. */
  subscribe(listener: (collection: string) => void): () => void;
}

/** id is the asset the job will become. No ticket means it was sent, but nobody knows whether it arrived. */
export interface PendingJob { id: string; providerId: string; ticket: string | null; createdAt: number }

/** A provider plus the credentials to use. Built by the app, so core never sees key storage. */
export interface BoundProvider { adapter: ProviderAdapter; credentials: Record<string, string> }

export interface SceneProblem { code: 'no-avatar' | 'no-consent' | 'no-recording-consent' | 'no-script' | 'no-voice' | 'no-voice-provider' | 'no-animation-provider'; message: string }
export interface GenerateOptions {
  store: StudioStore; scene: Scene;
  /** null is allowed only when the scene has uploaded audio. */
  voice: BoundProvider | null;
  talkingPhoto: BoundProvider;
  resolution: '480p' | '720p'; signal: AbortSignal;
  onProgress?: (p: Progress & { step: string }) => void;
}
export interface RenderOptions { store: StudioStore; project: Project; signal: AbortSignal; onProgress?: (fraction: number) => void }
export interface RenderResult { blob: Blob; mimeType: string; durationSec: number }
export interface PreviewHandle { play(): Promise<void>; pause(): void; seek(sec: number): Promise<void>; /** Preview only. 1 is normal speed. */ setRate(rate: number): Promise<void>; destroy(): void; readonly durationSec: number }

/** index.ts must export values matching this interface. */
export interface StudioCore {
  openStore(name?: string): Promise<StudioStore>;
  createProject(aspect?: Project['aspect'], title?: string): Project;
  createScene(from?: Scene): Scene;
  /** Changes when, and only when, the generated voice or face would change. */
  sceneInputHash(scene: Scene, resolution: '480p' | '720p', talkingPhotoProviderId: string): Promise<string>;
  estimateSpeechSeconds(text: string, speed?: number): number;
  /** Pass the stored files to check recordings too. */
  sceneProblems(scene: Scene, avatars: Avatar[], assets?: Asset[]): SceneProblem[];
  /** recordingSec is the length of the scene's own recording, when known. */
  estimateScene(scene: Scene, voice: BoundProvider | null, talkingPhoto: BoundProvider, resolution: '480p' | '720p', recordingSec?: number): Estimate;
  generateScene(options: GenerateOptions): Promise<SceneTake>;
  /** Paint one still frame. Used by the canvas, thumbnails, preview and export, so they always match. */
  drawFrame(ctx: CanvasRenderingContext2D, project: Project, sceneIndex: number, timeSec: number, images: FrameImages): void;
  /** Names of the pictures drawFrame asks for. */
  assetKey(assetId: string): string;
  avatarKey(sceneIndex: number): string;
  loadFrameImages(project: Project, store: StudioStore): Promise<{ images: Map<string, CanvasImageSource>; missing: string[] }>;
  /** Call before drawFrame, or text is measured with the wrong font. */
  loadFrameFonts(text: string): Promise<void>;
  createPreview(canvas: HTMLCanvasElement, project: Project, store: StudioStore, onTime?: (sec: number, playing: boolean) => void): Promise<PreviewHandle>;
  renderProject(options: RenderOptions): Promise<RenderResult>;
  buildSrt(project: Project): string;
  CAPTION_STYLES: CaptionStyle[];
}
export interface FrameImages { get(key: string): CanvasImageSource | undefined }
export interface CaptionStyle { id: string; name: string; color: string; highlight: string; background: string | null; uppercase: boolean; weight: 600 | 800; outline: boolean }
