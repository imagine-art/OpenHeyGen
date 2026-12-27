/** The playhead. Paused, it is a time inside the selected scene. Playing, it follows the core preview. */
import type { Project } from '@openheygen/contracts';
import { buildTimeline, createPreview, type PreviewHandle, type StudioStore } from '@openheygen/studio-core';

export interface PlayerSnapshot { /** Seconds from the start of the selected scene. */ time: number; playing: boolean; loading: boolean; /** What you hear in the studio, 0 to 1. The export is not changed. */ volume: number; /** How fast the preview plays. The export is not changed. */ rate: number }

/** The preview has no volume of its own, so the voices and music it is given are made quieter. */
const atVolume = (p: Project, v: number): Project => (v === 1 ? p : {
  ...p, music: p.music && { ...p.music, volume: p.music.volume * v },
  scenes: p.scenes.map((s) => (s.voice || s.audioAssetId ? { ...s, voice: s.voice ? { ...s.voice, volume: s.voice.volume * v } : { providerId: '', voiceId: '', name: '', speed: 1, volume: v } } : s)),
});

export class Player {
  canvas: HTMLCanvasElement | null = null;
  private snap: PlayerSnapshot = { time: 0, playing: false, loading: false, volume: 1, rate: 1 };
  private listeners = new Set<() => void>();
  private project: Project; private sceneId: string;
  private handle: PreviewHandle | null = null;
  /** Goes up whenever a load or play in progress should be forgotten. */
  private turn = 0;
  private reload: ReturnType<typeof setTimeout> | undefined;
  private readonly store: StudioStore;
  private readonly onScene: (sceneId: string) => void;
  private readonly onError: (e: unknown) => void;

  constructor(store: StudioStore, project: Project, sceneId: string, onScene: (sceneId: string) => void, onError: (e: unknown) => void) {
    this.store = store; this.project = project; this.sceneId = sceneId; this.onScene = onScene; this.onError = onError;
  }
  getSnapshot = (): PlayerSnapshot => this.snap;
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };

  /** True while the preview paints the canvas, so nobody else should. */
  paints(project: Project): boolean { return this.handle !== null && this.project === project; }

  /** An edit makes the loaded preview out of date, so it is dropped and playback stops. */
  sync(project: Project, sceneId: string): void {
    if (project !== this.project) { this.project = project; this.drop(); }
    if (sceneId !== this.sceneId) { this.sceneId = sceneId; this.seek(0); }
  }
  toggle(): void { if (this.snap.playing || this.snap.loading) this.pause(); else void this.play(); }
  pause(): void { this.turn++; this.handle?.pause(); this.set({ playing: false, loading: false }); }
  seek(time: number): void { this.set({ time }); void this.handle?.seek(this.start + time).catch(this.onError); }
  /** A preview that is playing starts again at the same moment, once the slider rests. */
  setVolume(volume: number): void {
    this.set({ volume }); clearTimeout(this.reload);
    this.reload = setTimeout(() => { const active = this.snap.playing || this.snap.loading; this.drop(); if (active) void this.play(); }, 200);
  }
  setRate(rate: number): void { this.set({ rate }); void this.handle?.setRate(rate).catch(this.onError); }
  destroy(): void { clearTimeout(this.reload); this.drop(); this.canvas = null; }

  private get start(): number { return buildTimeline(this.project).sceneStarts[this.project.scenes.findIndex((s) => s.id === this.sceneId)] ?? 0; }
  private async play(): Promise<void> {
    if (!this.canvas) return;
    const turn = ++this.turn; const { project } = this;
    this.set({ loading: true });
    try {
      if (!this.handle) {
        const { sceneStarts } = buildTimeline(project);
        const handle = await createPreview(this.canvas, atVolume(project, this.snap.volume), this.store, (sec, playing) => {
          // The preview reports time 0 while it loads, before `handle` exists.
          if (!this.handle || this.handle !== handle) return;
          const index = Math.max(0, sceneStarts.findLastIndex((s) => s <= sec + 0.001)); const id = project.scenes[index]!.id;
          const moved = id !== this.sceneId; this.sceneId = id;
          this.set({ time: Math.max(0, sec - sceneStarts[index]!), playing, ...(playing ? { loading: false } : {}) });
          if (moved) this.onScene(id);
        });
        if (turn !== this.turn) { handle.destroy(); return; }
        this.handle = handle;
        await handle.setRate(this.snap.rate);
      }
      await this.handle.seek(this.start + this.snap.time);
      if (turn === this.turn) await this.handle?.play();
    } catch (e) { if (turn === this.turn) this.onError(e); } finally { if (turn === this.turn) this.set({ loading: false }); }
  }
  private drop(): void { this.turn++; const { handle } = this; this.handle = null; handle?.destroy(); this.set({ playing: false, loading: false }); }
  private set(patch: Partial<PlayerSnapshot>): void { this.snap = { ...this.snap, ...patch }; for (const fn of this.listeners) fn(); }
}
