import { checkReferences, references } from './permissions.ts';
import type { ExportFormat } from './api.ts';
import { encodeAudioBufferWav } from './audio.ts';
import { layerTiming, isVisible } from './layer-timing.ts';
/** Preview and export. Both run the same player, so what you see is what you get. */
import { FRAME_SIZE, type Project, type TakeSegment } from '@openheygen/contracts';
import type { FrameImages, PreviewHandle, RenderOptions, RenderResult, StudioStore } from './api.ts';
import {loadBrand} from './brand-fonts.ts';
import { assetKey, avatarKey, drawFrame, loadFrameFonts, projectText, stillFrameKey } from './compose.ts';
import { cancellable, throwIfCancelled } from './errors.ts';
import { isTakeCurrent } from './hash.ts';
import { FrameVideo, loadImage } from './media.ts';
import { loadSpeaker, poseAt, type SpeakerFrames } from './speaker.ts';
import { hasConsent, isSilentScene, sceneProblems } from './project.ts';
import { buildTimeline, clipIndexAt, speechRanges, withCurrentTakes, type Clip, type Timeline } from './timeline.ts';
import { sceneDuration } from './captions.ts';
import { musicWindow } from './music-window.ts';
import { audibleParts, clipAudio, videoAt } from './video-timing.ts';
import { addWebmDuration } from './webm.ts';

export const EXPORT_TAB_HINT = 'Keep this tab visible until your video is ready. Some browsers pause export in the background.';
const MUSIC_DUCK = 0.55;

const pictureAssets = (project: Project) => new Set(project.scenes.flatMap((s) => [
  ...(s.background.kind === 'image' ? [s.background.assetId] : []), ...s.elements.flatMap((e) => (e.type === 'image' ? [e.assetId] : [])),
]));

/** Loads every picture a project needs, under the keys drawFrame uses. Pictures that are missing or unreadable are listed. */
export async function loadFrameImages(project: Project, store: StudioStore): Promise<{ images: Map<string, CanvasImageSource>; missing: string[] }> {
  const images = new Map<string, CanvasImageSource>(); const missing: string[] = [];
  const load = async (assetId: string) => {
    const asset = await store.assets.get(assetId);
    const image = asset && await loadImage(asset.blob).catch(() => null);
    if (!image) missing.push(assetId);
    return image;
  };
  const photos = new Map((await store.avatars.list()).filter(hasConsent).map((a) => [a.id, a.photoAssetId]));
  const wanted = new Set([...project.scenes.flatMap((s) => photos.get(s.avatarId ?? '') ?? []), ...pictureAssets(project)]);
  const loaded = new Map(await Promise.all([...wanted].map(async (id) => [id, await load(id)] as const)));
  for (const id of pictureAssets(project)) { const image = loaded.get(id); if (image) images.set(assetKey(id), image); }
  project.scenes.forEach((s, i) => { const image = loaded.get(photos.get(s.avatarId ?? '') ?? ''); if (image) images.set(avatarKey(i), image); });
  return { images, missing };
}

interface PlayerHooks {
  rate?: number;
  /** Export must stop when something is missing. Preview carries on without it. */
  strict: boolean;
  onTime?: (sec: number, playing: boolean) => void;
  onEnd?: () => void;
  onError?: (error: Error) => void;
  /** Time is frozen or running again. */
  onHold?: (held: boolean) => void;
}

/**
 * Plays a project on a canvas. The audio clock is the only clock: pictures follow it, and freezing it
 * (while a video loads, or while an exporting tab is hidden) freezes everything together.
 */
class Player {
  readonly timeline: Timeline;
  playing = false;
  private position = 0;
  private startedAt = 0; private startedFrom = 0;
  private destroyed = false;
  /** Goes up on every play, pause and seek, so slow work from an older one is ignored. */
  private turn = 0;
  private frame = 0;
  private sources: AudioScheduledSourceNode[] = [];
  private nodes: AudioNode[] = [];
  private readonly layers = new Map<string, FrameVideo>();
  private readonly videos = new Map<number, FrameVideo>();
  private readonly holds = new Set<'video' | 'hidden'>();
  private readonly paint: CanvasRenderingContext2D;
  private lastStill?: string;

  constructor(
    private readonly canvas: HTMLCanvasElement, private readonly project: Project, private readonly audio: AudioContext, private readonly output: AudioNode,
    private readonly speakers: Map<number, SpeakerFrames>,
    private readonly images: Map<string, CanvasImageSource>, private readonly speech: Map<string, AudioBuffer>, private readonly videoBlobs: Map<string, Blob>,
    private readonly clipSounds: Map<string, AudioBuffer>, private readonly music: AudioBuffer | null, private readonly hooks: PlayerHooks,
  ) {
    this.timeline = buildTimeline(project);
    const { width, height } = FRAME_SIZE[project.aspect];
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const paint = canvas.getContext('2d');
    if (!paint) throw new Error('This browser could not open a canvas. Close other tabs and try again.');
    this.paint = paint;
  }

  private get rate() { return this.hooks.rate ?? 1; }
  get time(): number {
    if (!this.playing) return this.position;
    // In preview, sound reaches the ear a little after the clock (more with wireless headphones).
    const late = this.hooks.strict ? 0 : this.audio.outputLatency || 0;
    return Math.min(this.timeline.duration, Math.max(this.startedFrom, this.startedFrom + (this.audio.currentTime - this.startedAt - late) * this.rate));
  }

  /** `onStart` runs at the exact moment sound is scheduled. */
  async play(onStart?: () => void): Promise<void> {
    if (this.playing || this.destroyed) return;
    const turn = ++this.turn;
    if (this.position >= this.timeline.duration - 0.01) this.position = 0;
    // resume() can wait forever when the browser wants a click first.
    await Promise.race([this.audio.resume(), new Promise((r) => { setTimeout(r, 1500); })]);
    if (turn !== this.turn) return;
    if (this.audio.state !== 'running') throw new Error(`Your browser blocked the sound. ${this.hooks.strict ? 'Start the export' : 'Press play'} again.`);
    if (!await this.clockMoves(turn)) {
      if (turn !== this.turn) return;
      throw new Error('The sound on this device did not start. Check your sound settings, then try again.');
    }
    await this.show(this.position, turn);
    if (turn !== this.turn) return;
    this.playing = true;
    this.startedAt = this.audio.currentTime + 0.03; this.startedFrom = this.position;
    onStart?.();
    this.schedule(this.audio, this.output, this.startedFrom, this.startedAt);
    this.tick();
  }
  /** A sleeping sound device can take seconds to wake after the browser says "running". Recording before that adds a silent, still start. */
  private async clockMoves(turn: number): Promise<boolean> {
    const from = this.audio.currentTime;
    for (let i = 0; i < 200 && turn === this.turn; i++) {
      if (this.audio.currentTime > from) return true;
      await new Promise((r) => { setTimeout(r, 25); });
    }
    return false;
  }
  pause(): void {
    this.turn++;
    if (this.playing) this.halt(this.time);
    this.hooks.onTime?.(this.position, false);
  }
  async seek(sec: number): Promise<void> {
    if (this.destroyed) return;
    const target = Math.max(0, Math.min(this.timeline.duration, Number.isFinite(sec) ? sec : 0));
    const resume = this.playing;
    const turn = ++this.turn;
    if (resume) this.halt(target);
    this.position = target;
    // Still "playing" while jumping, so a play button does not flicker.
    this.hooks.onTime?.(target, resume);
    try {
      await this.show(target, turn);
      if (resume && turn === this.turn) await this.play();
    } catch (error) { this.pause(); throw error; }
  }
  destroy(): void {
    if (this.destroyed) return;
    this.turn++; this.halt(this.position); this.destroyed = true;
    for (const v of [...this.videos.values(), ...this.layers.values()]) v.destroy();
    this.speakers.clear(); this.layers.clear(); this.videos.clear(); this.speech.clear(); this.clipSounds.clear(); this.videoBlobs.clear(); this.images.clear();
    if (this.audio.state !== 'closed') void this.audio.close();
  }

  hold(reason: 'video' | 'hidden', on: boolean): void {
    const before = this.holds.size > 0;
    if (on) this.holds.add(reason); else this.holds.delete(reason);
    const now = this.holds.size > 0;
    if (before === now || this.destroyed) return;
    if (now) { void this.audio.suspend(); for (const v of [...this.videos.values(), ...this.layers.values()]) v.el.pause(); } else if (this.playing) void this.audio.resume();
    this.hooks.onHold?.(now);
  }

  private halt(position: number): void {
    this.playing = false; this.position = position;
    cancelAnimationFrame(this.frame);
    for (const s of this.sources) { try { s.stop(); } catch { /* already finished */ } }
    for (const n of this.nodes) n.disconnect();
    this.sources = []; this.nodes = [];
    for (const v of [...this.videos.values(), ...this.layers.values()]) v.el.pause();
    this.holds.clear();
  }

  private video(index: number): FrameVideo | null {
    const id = this.timeline.clips[index]?.segment?.videoAssetId;
    const blob = id ? this.videoBlobs.get(id) : undefined;
    if (!blob || this.destroyed) return null;
    let video = this.videos.get(index);
    if (!video) this.videos.set(index, video = new FrameVideo(blob));
    return video;
  }
  /** Keeps this clip and the next one open. Browsers limit how many videos a page may load at once. */
  private openAround(index: number): FrameVideo | null {
    for (const [i, v] of this.videos) if (i !== index && i !== index + 1) { v.destroy(); this.videos.delete(i); }
    const current = this.video(index);
    this.video(index + 1);
    return current;
  }
  /** Each layer has its own clock, including copies of the same clip with different in points. */
  private activeLayers(index: number, time: number) {
    const clip = this.timeline.clips[index]!;
    const scene = this.project.scenes[clip.sceneIndex]!;
    const elapsed = clip.inScene + time - clip.start;
    const duration = sceneDuration(scene);
    const active = new Map<string, { video: FrameVideo; offset: number; frozen: boolean; trimmed: boolean }>();
    for (const e of scene.elements) {
      if (e.type !== 'image' || !e.clipAssetId) continue;
      const timing = e.cue ? layerTiming(scene,e) : e;
      if (!isVisible(e,elapsed/(duration || 1),timing)) continue;
      const blob = this.videoBlobs.get(e.clipAssetId);
      if (!blob) continue;
      const key = 'clip:' + e.id;
      let video = this.layers.get(key);
      if (!video) this.layers.set(key, video = new FrameVideo(blob));
      active.set(key, { video, trimmed: !!e.video, ...videoAt(e.video, elapsed - timing.from * duration) });
    }
    for (const [key, video] of this.layers) if (!active.has(key)) { video.destroy(); this.layers.delete(key); }
    return active.values();
  }
  /** Paints a still moment, waiting for the right video frame. */
  private async show(time: number, turn: number): Promise<void> {
    const index = clipIndexAt(this.timeline, time);
    const video = this.openAround(index);
    if (video && !await video.seek(time - this.timeline.clips[index]!.start) && this.hooks.strict) throw this.videoError(index);
    if (turn !== this.turn) return;
    for (const layer of this.activeLayers(index, time)) {
      if (!await layer.video.seek(layer.offset) && this.hooks.strict) throw this.videoError(index);
      if (turn !== this.turn) return;
    }
    this.draw(time, index);
  }
  /** Export can reuse an unchanged still, but a talking portrait, speaker pose or video layer must advance every frame. */
  async drawExportFrame(time: number): Promise<boolean> {
    const clip = this.timeline.clips[clipIndexAt(this.timeline, time)]!;
    const scene = this.project.scenes[clip.sceneIndex]!;
    const moving = !!clip.segment?.videoAssetId || this.speakers.has(clip.sceneIndex)
      || scene.elements.some((e) => e.type === 'image' && e.clipAssetId && !e.hidden);
    const key = moving ? undefined : stillFrameKey(this.project, clip.sceneIndex, clip.inScene + (time - clip.start));
    if (key && key === this.lastStill) return false;
    await this.show(time, this.turn);
    this.lastStill = key;
    return true;
  }
  private draw(time: number, index: number): void {
    const clip = this.timeline.clips[index];
    if (!clip) return;
    const video = this.videos.get(index); const key = avatarKey(clip.sceneIndex);
    const speaker = this.speakers.get(clip.sceneIndex);
    const offset = time - clip.start;
    const speech = clip.segment && this.speech.get(clip.segment.audioAssetId);
    const pose = speaker && speech && !clip.segment?.videoAssetId
      ? speaker[poseAt(speech, offset, this.project.scenes[clip.sceneIndex]!.layout.speechMotion, clip.inScene + offset)]
      : undefined;
    const frame = video?.snapshot();
    const presenter = frame ?? (video && !video.failed && video.el.readyState >= 2 ? video.el : pose);
    const frames: FrameImages = { get: (k) => (k === key && presenter ? presenter : this.layers.get(k)?.ready ? this.layers.get(k)!.el : this.images.get(k)) };
    try { drawFrame(this.paint, this.project, clip.sceneIndex, clip.inScene + (time - clip.start), frames); }
    finally { frame?.close(); }
  }

  mix(audio: OfflineAudioContext): Promise<AudioBuffer> {
    this.schedule(audio, audio.destination, 0, 0);
    return audio.startRendering();
  }

  private schedule(audio: BaseAudioContext, output: AudioNode, from: number, at: number): void {
    const { clips, duration } = this.timeline;
    const gain = (value: number) => { const g = audio.createGain(); g.gain.value = value; g.connect(output); this.nodes.push(g); return g; };
    const source = (buffer: AudioBuffer, to: AudioNode) => { const s = audio.createBufferSource(); s.buffer = buffer; s.playbackRate.value = this.rate; s.connect(to); this.sources.push(s); this.nodes.push(s); return s; };
    const sceneGains = new Map<number, GainNode>();
    for (const clip of clips) {
      const buffer = clip.segment && this.speech.get(clip.segment.audioAssetId);
      const skip = Math.max(0, from - clip.start);
      if (!buffer || skip >= clip.duration) continue;
      let to = sceneGains.get(clip.sceneIndex);
      if (!to) sceneGains.set(clip.sceneIndex, to = gain(Math.max(0, Math.min(2, this.project.scenes[clip.sceneIndex]!.voice?.volume ?? 1))));
      source(buffer, to).start(at + Math.max(0, clip.start - from) / this.rate, skip, clip.duration - skip);
    }
    this.project.scenes.forEach((scene, index) => {
      for (const layer of scene.elements) {
        if (layer.type !== 'image' || !layer.clipAssetId) continue;
        const buffer = this.clipSounds.get(layer.clipAssetId);
        const plan = buffer && clipAudio(scene, layer, this.timeline.sceneStarts[index]!, from);
        if (!buffer || !plan) continue;
        const output = gain(plan.volume);
        for (const part of audibleParts(plan,buffer.duration)) {
          const track = source(buffer,output);
          const start = at + part.delay / this.rate;
          if (part.loop) {
            track.loop = true;
            track.loopStart = part.loopStart;
            track.loopEnd = part.loopEnd;
          }
          track.start(start, part.offset);
          track.stop(start + part.length / this.rate);
        }
      }
    });
    if (!this.music || !this.project.music) return;
    const window = musicWindow(this.project.music, this.music.duration, from, duration);
    if (!window) return;
    const full = Math.max(0, Math.min(1, this.project.music.volume));
    const start = at + window.delay / this.rate;
    const end = start + window.length / this.rate;
    const ranges = speechRanges(this.project);
    const music = gain(ranges.some((r) => r.start <= from && from < r.end) ? full * MUSIC_DUCK : full);
    for (const r of ranges) {
      if (r.start > from) music.gain.setTargetAtTime(full * MUSIC_DUCK, Math.max(at, at + (r.start - from - 0.15) / this.rate), 0.12 / this.rate);
      if (r.end > from) music.gain.setTargetAtTime(full, at + (r.end - from) / this.rate, 0.3 / this.rate);
    }
    const fade = audio.createGain(); this.nodes.push(fade);
    music.disconnect(); music.connect(fade); fade.connect(output);
    fade.gain.setValueAtTime(1, Math.max(start, end - (window.loop ? 0.6 : 0.01) / this.rate)); fade.gain.linearRampToValueAtTime(0, end);
    const track = source(this.music, music);
    track.loop = window.loop; track.start(start, window.offset); track.stop(end);
  }

  private readonly tick = (): void => {
    if (!this.playing) return;
    this.frame = requestAnimationFrame(this.tick);
    if (this.holds.size) return;
    const time = this.time;
    if (time >= this.timeline.duration) {
      this.draw(this.timeline.duration, this.timeline.clips.length - 1);
      this.turn++; this.halt(this.timeline.duration);
      this.hooks.onTime?.(this.position, false); this.hooks.onEnd?.();
      return;
    }
    const index = clipIndexAt(this.timeline, time); const clip = this.timeline.clips[index]!;
    const video = this.openAround(index);
    for (const [i, v] of this.videos) if (i !== index) v.el.pause();
    if (video && !video.failed) {
      if (!video.ready) { void this.waitForVideo(video, clip, index, time); return; }
      video.follow(time - clip.start, this.rate);
    }
    if (video?.failed && this.hooks.strict) { this.fail(this.videoError(index)); return; }
    for (const layer of this.activeLayers(index, time)) {
      if (layer.video.failed) {
        if (this.hooks.strict) { this.fail(this.videoError(index)); return; }
        continue;
      }
      const el = layer.video.el;
      const target = Number.isFinite(el.duration) ? Math.min(layer.offset, Math.max(0, el.duration - .04)) : layer.offset;
      const jump = layer.trimmed && Math.abs(el.currentTime - target) > (layer.frozen ? .03 : .12);
      if (!layer.video.ready || jump) { void this.waitForVideo(layer.video, clip, index, time, target); return; }
      if (layer.frozen) el.pause();
      else layer.video.follow(layer.offset, this.rate);
    }
    this.draw(time, index);
    this.hooks.onTime?.(time, true);
  };
  private async waitForVideo(video: FrameVideo, clip: Clip, index: number, time: number, offset = time - clip.start): Promise<void> {
    const { turn } = this;
    this.hold('video', true);
    const ok = await video.seek(offset);
    if (turn !== this.turn) return;
    if (!ok && this.hooks.strict) { this.fail(this.videoError(index)); return; }
    this.hold('video', false);
  }
  private videoError(index: number): Error {
    return new Error(`The video of scene ${this.timeline.clips[index]!.sceneIndex + 1} cannot be played in this browser. Generate the scene again or try another browser.`);
  }
  private fail(error: Error): void { this.pause(); this.hooks.onError?.(error); }
}

const NEVER = new AbortController().signal;
interface LoadOptions { canvas: HTMLCanvasElement; project: Project; store: StudioStore; hooks: PlayerHooks; signal?: AbortSignal; audioOnly?: boolean; output(audio: AudioContext): AudioNode }

async function loadPlayer({ canvas, project: source, store, hooks, signal = NEVER, audioOnly = false, output }: LoadOptions): Promise<Player> {
  const audio = new AudioContext();
  try {
    const sceneName = (i: number) => `Scene ${i + 1}`;
    const clipSounds = new Map<string, AudioBuffer>();
    const speech = new Map<string, AudioBuffer>(); const videoBlobs = new Map<string, Blob>();
    const loadSegment = async ({ audioAssetId, videoAssetId }: TakeSegment): Promise<boolean> => {
      const voice = await store.assets.get(audioAssetId); const video = videoAssetId && !audioOnly ? await store.assets.get(videoAssetId) : null;
      throwIfCancelled(signal);
      if (!voice || (!audioOnly && videoAssetId && !video)) return false;
      if (!speech.has(audioAssetId)) {
        const buffer = await voice.blob.arrayBuffer().then((b) => audio.decodeAudioData(b)).catch(() => null);
        if (!buffer) return false;
        speech.set(audioAssetId, buffer);
      }
      if (videoAssetId && video) videoBlobs.set(videoAssetId, video.blob);
      return true;
    };
    const scenes = [];
    for (const [i, scene] of source.scenes.entries()) {
      for (const layer of scene.elements) {
        if (layer.type !== 'image' || !layer.clipAssetId || layer.hidden) continue;
        const asset = await store.assets.get(layer.clipAssetId);
        if (asset?.kind === 'video') {
          if (!audioOnly) videoBlobs.set(asset.id, asset.blob);
          if (layer.video?.volume && !clipSounds.has(asset.id)) {
            const buffer = await asset.blob.arrayBuffer().then(bytes => audio.decodeAudioData(bytes)).catch(() => null);
            throwIfCancelled(signal);
            if (!buffer) throw new Error(sceneName(i) + ' cannot play the sound of ' + layer.name + '. Mute the clip in Media or choose a video with a supported audio track.');
            clipSounds.set(asset.id, buffer);
          }
        }
        else if (hooks.strict && !audioOnly) throw new Error(sceneName(i) + ' is missing a video layer. Replace it before exporting.');
        else if (audioOnly && layer.video?.volume) throw new Error(sceneName(i) + ' cannot read the sound of ' + layer.name + '. Restore the video file or mute the clip.');
      }
      let whole = true;
      for (const segment of scene.take?.segments ?? []) whole = await loadSegment(segment) && whole;
      if (!whole && hooks.strict) throw new Error(`${sceneName(i)} has files that are missing or damaged. Generate it again, then export.`);
      scenes.push(whole ? scene : { ...scene, take: null });
    }
    const captions = hooks.strict && source.captions.burnIn === false ? { ...source.captions, enabled:false } : source.captions;
    const project = { ...source, scenes, captions };
    const { images, missing } = audioOnly
      ? { images: new Map<string, CanvasImageSource>(), missing: [] as string[] }
      : await loadFrameImages(project, store);
    if (hooks.strict && missing.length) {
      const i = project.scenes.findIndex((s) => [...pictureAssets({ ...project, scenes: [s] })].some((id) => missing.includes(id)));
      throw new Error(i < 0 ? 'An avatar photo is missing or damaged. Add the avatar again, then export.' : `${sceneName(i)} has a picture that is missing or damaged. Replace it, then export.`);
    }
    throwIfCancelled(signal);
    let music: AudioBuffer | null = null;
    if (project.music) {
      const track = await store.assets.get(project.music.assetId);
      music = track ? await track.blob.arrayBuffer().then((b) => audio.decodeAudioData(b)).catch(() => null) : null;
      if (!music && hooks.strict) throw new Error(`The music file ${project.music.name} is missing or damaged. Choose another track, then export.`);
    }
    if (!audioOnly) await Promise.all([loadFrameFonts(projectText(project)),loadBrand(store,project.brandKitId,project.brandSnapshot)]);
    throwIfCancelled(signal);
    const speakers = new Map<number, SpeakerFrames>();
    const cache = new Map<string, SpeakerFrames>();
    if (!audioOnly) for (const [i, scene] of project.scenes.entries()) {
      if (!scene.layout.speechMotion || !scene.avatarId || !scene.take?.segments.some(s => !s.videoAssetId)) continue;
      const avatar = await store.avatars.get(scene.avatarId);
      if (!avatar || !hasConsent(avatar)) continue;
      const frames = cache.get(avatar.id) ?? await loadSpeaker(avatar);
      if (frames) { speakers.set(i, frames); cache.set(avatar.id, frames); }
      throwIfCancelled(signal);
    }
    return new Player(canvas, project, audio, output(audio), speakers, images, speech, videoBlobs, clipSounds, music, hooks);
  } catch (error) { void audio.close(); throw error; }
}

/** Scenes that are not generated yet, or changed since, play silently with estimated timing. Drawing starts paused at 0. */
export async function createPreview(canvas: HTMLCanvasElement, project: Project, store: StudioStore, onTime?: (sec: number, playing: boolean) => void, rate = 1): Promise<PreviewHandle> {
  await checkReferences(store, references(project));
  const player = await loadPlayer({ canvas, project: await withCurrentTakes(project), store, hooks: { strict: false, rate, ...(onTime ? { onTime } : {}) }, output: (a) => a.destination });
  await player.seek(0);
  return {
    play: () => player.play(), pause: () => player.pause(), seek: (sec) => player.seek(sec), destroy: () => player.destroy(),
    durationSec: player.timeline.duration,
  };
}

const RECORDING_TYPES = [
  'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1.64001F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2',
  'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4',
];
export function pickRecordingType(supported: (type: string) => boolean, format?: ExportFormat): string | null {
  return RECORDING_TYPES.find(type=>(!format || type.startsWith('video/'+format)) && supported(type)) ?? null;
}

/** Why a project cannot be exported yet, in words for the user. Empty when it is ready. */
export async function renderProblems(project: Project, store: StudioStore): Promise<string[]> {
  if (!project.scenes.length) return ['Add a scene first.'];
  const avatars = await store.avatars.list();
  const recordings = (await Promise.all(project.scenes.map((s) => (s.audioAssetId ? store.assets.get(s.audioAssetId) : undefined)))).filter((a) => a !== undefined);
  const problems = await Promise.all(project.scenes.map(async (scene, i) => {
    const blocked = sceneProblems(scene, avatars, recordings).find((p) => p.code === 'no-avatar' || p.code === 'no-consent' || p.code === 'missing-recording' || p.code === 'no-recording-consent');
    if (blocked) return `Scene ${i + 1}: ${blocked.message}`;
    if (isSilentScene(scene)) return null;
    if (!scene.take?.segments.length) return `Scene ${i + 1} is not generated yet. Generate it, then export.`;
    return await isTakeCurrent(scene) ? null : `Scene ${i + 1} changed after it was generated. Generate it again, then export.`;
  }));
  return problems.filter((p) => p !== null);
}

const recordingType = (format?: ExportFormat) =>
  typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream
    ? null : pickRecordingType(t=>MediaRecorder.isTypeSupported(t),format);
function hasWebCodecs(): boolean {
  return typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined' && typeof OfflineAudioContext !== 'undefined'
    && !!document.createElement('video').canPlayType('video/webm; codecs="vp8, opus"');
}
export function exportFormats(): ExportFormat[] {
  const first=recordingType();
  if (!first) return hasWebCodecs() ? ['webm'] : [];
  const choices: ExportFormat[] = first.startsWith('video/mp4') ? ['mp4','webm'] : ['webm','mp4'];
  return choices.filter(format=>recordingType(format) || (format==='webm' && hasWebCodecs()));
}
/** Check before the user pays for anything that could then not be exported. */
export const canExport = (): boolean => recordingType() !== null || hasWebCodecs();

/** Preserve native MP4 where available. For WebM, render on the project clock whenever possible. Rejects before exporting if any scene is not ready. */
export async function renderProject({ store, project, signal, onProgress, format }: RenderOptions): Promise<RenderResult> {
  throwIfCancelled(signal);
  const problems = await renderProblems(project, store);
  if (problems.length) throw new Error(problems.join(' '));
  await checkReferences(store, references(project));
  const type = recordingType(format);
  const { width, height } = FRAME_SIZE[project.aspect];
  const encoder = format !== 'mp4' && !type?.startsWith('video/mp4') && hasWebCodecs() ? await import('./encode.ts') : null;
  const mode = await encoder?.webmMode(width, height);
  throwIfCancelled(signal);

  const canvas = document.createElement('canvas');
  if (encoder && mode) {
    const player = await loadForExport({ canvas, project, store, signal, output: (a) => a.destination, hooks: { strict: true } });
    try {
      const durationSec = player.timeline.duration;
      const blob = await encoder.encodeWebm({
        canvas, mode, durationSec, signal, onProgress,
        mix: (a) => player.mix(a), draw: (sec) => player.drawExportFrame(sec),
      });
      await checkReferences(store, references(project));
      onProgress?.(1);
      return { blob, mimeType: blob.type, durationSec };
    } finally { player.destroy(); }
  }
  if (!type && format) throw new Error('This browser cannot export '+format.toUpperCase()+'. Choose a supported format and try again.');
  if (!type) throw new Error('This browser cannot record video or export a file. Use a current version of Chrome, Edge, Firefox or Safari.');
  return recordProject({ store, project, signal, onProgress, format }, canvas, type);
}

export async function audioRenderProblems(project: Project, store: StudioStore): Promise<string[]> {
  if (!project.scenes.length) return ['Add a scene first.'];
  const recordings = (await Promise.all(project.scenes.map((s) => s.audioAssetId ? store.assets.get(s.audioAssetId) : undefined)))
    .filter((asset) => asset !== undefined);
  const problems = await Promise.all(project.scenes.map(async (scene, i) => {
    // Audio export does not use the presenter photo, but uploaded recordings still need consent.
    const blocked = sceneProblems(scene, [], recordings).find((p) => p.code === 'missing-recording' || p.code === 'no-recording-consent');
    if (blocked) return `Scene ${i + 1}: ${blocked.message}`;
    if (isSilentScene(scene)) return null;
    if (!scene.take?.segments.length) return `Scene ${i + 1} is not generated yet. Generate it, then export.`;
    return await isTakeCurrent(scene) ? null : `Scene ${i + 1} changed after it was generated. Generate it again, then export.`;
  }));
  return problems.filter((problem) => problem !== null);
}

/** Export the project's complete audio mix as PCM WAV without rendering or encoding its pictures. */
export async function renderAudioProject({ store, project, signal, onProgress }: RenderOptions): Promise<RenderResult> {
  throwIfCancelled(signal);
  const problems = await audioRenderProblems(project, store);
  if (problems.length) throw new Error(problems.join(' '));
  const refs = references(project);
  await checkReferences(store, { avatars: [], recordings: refs.recordings });
  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('This browser cannot render a WAV soundtrack offline. Use a current version of Chrome, Edge, Firefox or Safari.');
  }

  const sampleRate = 48_000;
  const durationSec = buildTimeline(project).duration;
  const frames = Math.ceil(durationSec * sampleRate);
  if (!Number.isSafeInteger(frames) || frames < 1) throw new Error('This project has no audio timeline to export.');
  if (frames * 4 > 0xffff_ffff - 36) throw new Error('This soundtrack is too long for a standard WAV file. Split the project into shorter parts.');

  let player: Player | undefined;
  try {
    onProgress?.(0.05);
    const canvas = document.createElement('canvas');
    player = await loadForExport({
      canvas, project, store, signal, audioOnly: true,
      output: (audio) => audio.destination,
      hooks: { strict: true },
    });
    throwIfCancelled(signal);
    onProgress?.(0.2);
    const offline = new OfflineAudioContext(2, frames, sampleRate);
    const mixed = await cancellable(signal, player.mix(offline));
    throwIfCancelled(signal);
    await checkReferences(store, { avatars: [], recordings: refs.recordings });
    const blob = encodeAudioBufferWav(mixed);
    onProgress?.(1);
    return { blob, mimeType: 'audio/wav', durationSec: player.timeline.duration };
  } finally {
    player?.destroy();
  }
}

async function loadForExport(options: LoadOptions & { signal: AbortSignal }): Promise<Player> {
  const loading = loadPlayer(options);
  // If the user cancels while files load, close the player when it arrives.
  loading.then((p) => { if (options.signal.aborted) p.destroy(); }, () => undefined);
  return cancellable(options.signal, loading);
}

async function recordProject({ store, project, signal, onProgress }: RenderOptions, canvas: HTMLCanvasElement, type: string): Promise<RenderResult> {
  let player: Player | undefined; let recorder: MediaRecorder | undefined; let sound: MediaStreamAudioDestinationNode | undefined; let picture: MediaStream | undefined;
  const chunks: Blob[] = [];
  let finish!: () => void; let fail!: (error: Error) => void;
  const ended = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; });
  ended.catch(() => undefined);
  const onVisibility = () => player?.hold('hidden', document.hidden);
  try {
    player = await loadForExport({
      canvas, project, store, signal, output: (a) => (sound = a.createMediaStreamDestination()),
      hooks: {
        strict: true, onEnd: finish, onError: fail,
        onTime: (sec) => onProgress?.(Math.min(1, sec / player!.timeline.duration)),
        onHold: (held) => { if (held && recorder?.state === 'recording') recorder.pause(); if (!held && recorder?.state === 'paused') recorder.resume(); },
      },
    });
    picture = canvas.captureStream(30);
    recorder = new MediaRecorder(new MediaStream([...picture.getVideoTracks(), ...sound!.stream.getAudioTracks()]), { mimeType: type, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 });
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onerror = () => fail(new Error('The browser stopped recording. Close other tabs and try again.'));
    await cancellable(signal, player.play(() => recorder!.start(1000)));
    document.addEventListener('visibilitychange', onVisibility);
    onVisibility();
    await cancellable(signal, ended);
    const stopped = new Promise<void>((resolve) => { recorder!.onstop = () => resolve(); });
    recorder.stop();
    await cancellable(signal, stopped);
    const mimeType = (recorder.mimeType || type).split(';')[0]!;
    const durationSec = player.timeline.duration;
    const recorded = new Blob(chunks, { type: mimeType });
    if (!recorded.size) throw new Error('The browser returned an empty recording. Try again, or use another browser.');
    await checkReferences(store, references(project));
    onProgress?.(1);
    return { blob: mimeType === 'video/webm' ? await addWebmDuration(recorded, durationSec) : recorded, mimeType, durationSec };
  } finally {
    document.removeEventListener('visibilitychange', onVisibility);
    if (recorder && recorder.state !== 'inactive') { recorder.ondataavailable = null; recorder.stop(); }
    for (const track of [...(picture?.getTracks() ?? []), ...(sound?.stream.getTracks() ?? [])]) track.stop();
    player?.destroy();
  }
}
