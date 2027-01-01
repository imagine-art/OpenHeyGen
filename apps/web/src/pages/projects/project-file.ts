/** One JSON file that holds a project, its media and its avatars. Everything read from a file is checked before use. */
import {
  MOTION_CURVES, PROJECT_SCHEMA_VERSION, readNotes, type Asset, type AssetKind, type Avatar, type Background, type LayerCue, type Project, type Scene, type SceneElement, type SceneTake, type VideoSettings, type VoiceChoice,
} from '@openheygen/contracts';
import { CHART_LIMIT, checkReferences, hasConsent, references, sceneInputHash, scriptTrack, seenBySource, validCaptionTiming, type StudioStore } from '@openheygen/studio-core';
import { decodeEdition, projectBrand, remapEdition, validateFiles } from '../brand/portable.ts';
import { projectAssetIds, takeInputs } from '../common/projects.ts';

const FORMAT = 'talking-video-project'; const VERSION = 1;
/** Browsers cannot hold much more than this in one string. */
export const MAX_FILE_BYTES = 350 * 1024 * 1024;
interface FileAsset { id: string; kind: AssetKind; name: string; type: string; data: string }
interface FileAvatar { illustration?: string; id: string; name: string; photoAssetId: string }
interface ProjectFile { project: Project; assets: FileAsset[]; avatars: FileAvatar[] }

// Export

export async function toBase64(blob: Blob): Promise<string[]> {
  const bytes = new Uint8Array(await blob.arrayBuffer()); const parts: string[] = [];
  // A multiple of three, so the pieces join without padding in between.
  for (let i = 0; i < bytes.length; i += 24_576) parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24_576))));
  return parts;
}
/** A project can outlive a picture or avatar it used. Leave those out so the file opens cleanly. Its folder and the trash belong to this browser. */
export function withoutMissing({ folderId: _folder, trashedAt: _trashed, ...p }: Project, has: (id: string) => boolean, avatarIds: Set<string>): Project {
  return { ...p, brandKitId: null, music: p.music && has(p.music.assetId) ? p.music : null, scenes: p.scenes.map((s) => ({
    ...s, avatarId: s.avatarId && avatarIds.has(s.avatarId) ? s.avatarId : null, audioAssetId: s.audioAssetId && has(s.audioAssetId) ? s.audioAssetId : null,
    captionTiming: s.audioAssetId && has(s.audioAssetId) ? s.captionTiming : null,
    background: s.background.kind === 'image' && !has(s.background.assetId) ? { kind: 'color', color: '#ffffff' } : s.background,
    elements: s.elements.filter((e) => e.type !== 'image' || has(e.assetId)).map(e => e.type === 'image' && e.clipAssetId && !has(e.clipAssetId) ? { ...e, clipAssetId:null, video:undefined } : e),
    take: s.take?.segments.every((t) => has(t.audioAssetId) && (!t.videoAssetId || has(t.videoAssetId))) ? s.take : null,
  })) };
}
export async function exportProject(store: StudioStore, project: Project, mode: 'backup' | 'share' = 'backup'): Promise<Blob> {
  if (mode === 'share') await checkReferences(store, references(project), 'share');
  const ids = new Set(project.scenes.map((s) => s.avatarId));
  const candidates = (await store.avatars.list()).filter((a) => ids.has(a.id));
  const found = new Map<string, Asset>();
  for (const id of [...projectAssetIds(project), ...candidates.map((a) => a.photoAssetId)]) { const a = await store.assets.get(id); if (a) found.set(id, a); }
  const avatars = candidates.filter((a) => found.has(a.photoAssetId));
  const clean = withoutMissing(project, (id) => found.has(id), new Set(avatars.map((a) => a.id)));
  const wanted = new Set([...projectAssetIds(clean), ...avatars.map((a) => a.photoAssetId)]);
  const pinned = await projectBrand(store,project,wanted,new Set(avatars.map(a=>a.id)),toBase64);
  const parts: string[] = [`{"format":"${FORMAT}","version":${VERSION},"project":${JSON.stringify({...clean,...pinned})},"avatars":${JSON.stringify(avatars.map(({ id, name, photoAssetId, illustration }) => ({ id, name, photoAssetId, illustration: illustration ?? (id.startsWith('illustrated-') ? id.slice(12) : undefined) })))},"assets":[`];
  let first = true;
  for (const { id, kind, name, blob } of found.values()) {
    if (!wanted.has(id)) continue;
    parts.push(`${first ? '' : ','}${JSON.stringify({ id, kind, name, type: blob.type }).slice(0, -1)},"data":"`, ...await toBase64(blob), '"}');
    first = false;
  }
  const file = new Blob([...parts, ']}'], { type: 'application/json' });
  if (file.size > MAX_FILE_BYTES) throw new Error('This project has too much media for one file (350 MB is the limit). Remove some scenes or music, then export again.');
  return file;
}

// Import: read only known fields, check each one, and drop the rest.

type Obj = Record<string, unknown>;
const damaged = (at: string) => new Error(`This project file is damaged (${at}). Export it again from the original project.`);
function obj(v: unknown, at: string): Obj { if (typeof v !== 'object' || v === null || Array.isArray(v)) throw damaged(at); return v as Obj; }
function str(v: unknown, at: string, max = 300): string { if (typeof v !== 'string' || v.length > max) throw damaged(at); return v; }
function id(v: unknown, at: string): string { const s = str(v, at, 200); if (!s) throw damaged(at); return s; }
function num(v: unknown, at: string, min: number, max: number): number { if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw damaged(at); return v; }
function bool(v: unknown, at: string): boolean { if (typeof v !== 'boolean') throw damaged(at); return v; }
function oneOf<T>(v: unknown, at: string, options: readonly T[]): T { const hit = options.find((o) => o === v); if (hit === undefined) throw damaged(at); return hit; }
function list<T>(v: unknown, at: string, max: number, read: (v: unknown, at: string) => T): T[] { if (!Array.isArray(v) || v.length > max) throw damaged(at); return v.map((x, i) => read(x, `${at} ${i + 1}`)); }
function maybe<T>(v: unknown, read: (v: unknown) => T): T | null { return v === null || v === undefined ? null : read(v); }
function color(v: unknown, at: string): string { const s = str(v, at, 60); if (!/^[#a-z0-9(),.%\s/-]+$/i.test(s)) throw damaged(at); return s; }

function readBackground(v: unknown, at: string): Background {
  const b = obj(v, at);
  return oneOf(b.kind, at, ['color', 'image'] as const) === 'color' ? { kind: 'color', color: color(b.color, at) } : { kind: 'image', assetId: id(b.assetId, at) };
}
function readKeyframes(v: unknown, at: string) {
  let previous = -1;
  return list(v,at,51,(item,where)=>{
    const k = obj(item,where);
    const time = num(k.at,where,0,1);
    if (time <= previous || Math.abs(100*time - Math.round(100*time)) > .0001) throw damaged(where);
    previous = time;
    return {
      at: time,
      dx: num(k.dx,where,-1,1),
      dy: num(k.dy,where,-1,1),
      scale: num(k.scale,where,.25,2.5),
      opacity: num(k.opacity,where,0,1),
      curve: oneOf(k.curve,where,MOTION_CURVES),
    };
  });
}
function readEffects(e: Obj, at: string) {
  const choices = ['none','fade','rise','slide','grow'] as const;
  return {
    ...(e.keyframes === undefined ? {} : { keyframes: readKeyframes(e.keyframes, at) }),
    ...(e.opacity === undefined ? {} : { opacity: num(e.opacity, at, 0, 1) }),
    ...(e.zoom === undefined ? {} : { zoom: bool(e.zoom, at) }),
    ...(e.enter === undefined ? {} : { enter: oneOf(e.enter, at, choices) }),
    ...(e.exit === undefined ? {} : { exit: oneOf(e.exit, at, choices) }),
    ...(e.transitionMs === undefined ? {} : { transitionMs: num(e.transitionMs, at, 100, 2000) }),
  };
}
function readCue(v: unknown, at: string): LayerCue {
  const cue = obj(v, at);
  const anchor = (value: unknown) => {
    if (value === null || value === 'missing') return value;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw damaged(at);
    return value;
  };
  const start = anchor(cue.start); const end = anchor(cue.end);
  if (typeof start === 'number' && typeof end === 'number' && start > end) throw damaged(at);
  return { start, end };
}
function readVideo(raw: unknown, at: string): VideoSettings {
  const v = obj(raw, at);
  const durationSec = num(v.durationSec, at, 0, 86400);
  const inSec = num(v.inSec, at, 0, durationSec);
  const outSec = num(v.outSec, at, inSec, durationSec);
  if (inSec >= outSec) throw damaged(at);
  return {
    durationSec, inSec, outSec, fit: oneOf(v.fit, at, ['fit', 'fill'] as const),
    volume: num(v.volume, at, 0, 1), loop: bool(v.loop, at),
  };
}
function readElement(v: unknown, at: string): SceneElement {
  const e = obj(v, at);
  const base = {
    id: id(e.id, at), name: str(e.name, at), x: num(e.x, at, -10, 10), y: num(e.y, at, -10, 10), w: num(e.w, at, 0, 20), h: num(e.h, at, 0, 20),
    ...(e.compositionId !== undefined && {compositionId:id(e.compositionId,at)}),
    ...(e.cue === undefined ? {} : { cue: readCue(e.cue, at) }),
    ...readEffects(e, at), from: num(e.from, at, 0, 1), to: num(e.to, at, 0, 1), ...(e.hidden === undefined ? {} : { hidden: bool(e.hidden, at) }),
  };
  switch (oneOf(e.type, at, ['text', 'shape', 'image', 'chart'] as const)) {
    case 'text': return {
      ...(e.font === undefined ? {} : {font: oneOf(e.font, at, ['Auto','Body','Title','Label','Studio','Serif','Mono'] as const)}),
      ...base, type: 'text', text: str(e.text, at, 20_000), color: color(e.color, at), size: num(e.size, at, 0, 10_000), weight: oneOf(e.weight, at, [400, 600, 800] as const),
      align: oneOf(e.align, at, ['left', 'center', 'right'] as const), ...(e.background === undefined ? {} : { background: color(e.background, at) }),
    };
    case 'shape': return { ...base, type: 'shape', shape: oneOf(e.shape, at, ['rect', 'circle', 'line'] as const), color: color(e.color, at) };
    case 'chart': return {
      ...base, type: 'chart', chart: oneOf(e.chart, at, ['columns', 'bars', 'line', 'donut'] as const), title: str(e.title, at, CHART_LIMIT.title),
      rows: list(e.rows, `${at} row`, CHART_LIMIT.rows, (x, row) => { const r = obj(x, row); return { label: str(r.label, row, CHART_LIMIT.label), value: num(r.value, row, -CHART_LIMIT.value, CHART_LIMIT.value) }; }),
      ...(e.prefix === undefined ? {} : { prefix: str(e.prefix, at, CHART_LIMIT.unit) }), ...(e.suffix === undefined ? {} : { suffix: str(e.suffix, at, CHART_LIMIT.unit) }),
      color: color(e.color, at), ink: color(e.ink, at), ...(e.background === undefined ? {} : { background: color(e.background, at) }), ...(e.build === undefined ? {} : { build: bool(e.build, at) }),
    };
    case 'image': return { ...base, type: 'image', assetId: id(e.assetId, at), ...(e.clipAssetId != null ? {clipAssetId:id(e.clipAssetId,at), ...(e.video === undefined ? {} : {video:readVideo(e.video,at)})} : {}) };
  }
}
function readVoice(v: unknown, at: string): VoiceChoice {
  const c = obj(v, at);
  const t = c.tuning === undefined ? undefined : obj(c.tuning, at);
  return { providerId: id(c.providerId, at), voiceId: str(c.voiceId, at, 2000), name: str(c.name, at), speed: num(c.speed, at, 0.1, 5), volume: num(c.volume, at, 0, 5),
    ...(t && { tuning: {
      stability: num(t.stability, at, 0, 1), similarityBoost: num(t.similarityBoost, at, 0, 1),
      style: num(t.style, at, 0, 1), useSpeakerBoost: bool(t.useSpeakerBoost, at),
    } }),
    ...(c.pitch === undefined ? {} : { pitch: num(c.pitch, at, -6, 6) }),
    ...(c.pauseSec === undefined || c.pauseSec === 0 ? {} : { pauseSec: num(c.pauseSec, at, 0.1, 3) }) };
}
const DAY = 86_400;
function readTake(v: unknown, at: string): SceneTake {
  const t = obj(v, at);
  return {
    inputHash: str(t.inputHash, at), durationSec: num(t.durationSec, at, 0, DAY), createdAt: num(t.createdAt, at, 0, 1e14), talkingPhotoProviderId: maybe(t.talkingPhotoProviderId, (x) => str(x, at)),
    ...(t.redo === undefined ? {} : { redo: str(t.redo, at, 100) }), ...(t.ignoresMotion === undefined ? {} : { ignoresMotion: bool(t.ignoresMotion, at) }),
    segments: list(t.segments, at, 2000, (x) => { const s = obj(x, at); return { audioAssetId: id(s.audioAssetId, at), videoAssetId: maybe(s.videoAssetId, (y) => id(y, at)), durationSec: num(s.durationSec, at, 0, DAY) }; }),
    ...(t.wordTiming === undefined ? {} : { wordTiming: oneOf(t.wordTiming, at, ['provider', 'estimated', 'mixed'] as const) }),
    words: list(t.words, at, 100_000, (x) => { const w = obj(x, at); return { text: str(w.text, at, 1000), start: num(w.start, at, 0, DAY), end: num(w.end, at, 0, DAY) }; }),
  };
}
function readScene(v: unknown, at: string): Scene {
  const s = obj(v, at); const l = obj(s.layout, at);
  const style = s.interactionStyle === undefined ? null : obj(s.interactionStyle, at);
  if (style && !/^#[0-9a-f]{6}$/i.test(str(style.accent, at, 7))) throw damaged(at);
  const quiz = s.quiz !== undefined ? obj(s.quiz, at) : null;
  const captionTiming = maybe(s.captionTiming, (value) => {
    const timing = obj(value, `${at} caption timing`);
    const durationSec = num(timing.durationSec, `${at} caption duration`, 0, DAY);
    const ranges = list(timing.ranges, `${at} caption range`, 100_000, (range, label) => {
      const r = obj(range, label);
      return { start: num(r.start, label, 0, durationSec), end: num(r.end, label, 0, durationSec) };
    });
    if (!s.audioAssetId || !validCaptionTiming({ durationSec, ranges })) throw damaged(`${at} caption timing`);
    return { durationSec, ranges };
  });
  const scene: Scene = {
    ...(captionTiming && { captionTiming }),
    ...(s.silentDurationSec !== undefined && { silentDurationSec: num(s.silentDurationSec, at, 0.1, 3600) }),
    ...(s.compositions!==undefined&&{compositions:list(s.compositions,at,16,(value,part)=>{
      const item=obj(value,part);
      return {id:id(item.id,part),name:str(item.name,part,80),html:str(item.html,part,16000)};
    })}),
    ...(s.language !== undefined && { language: str(s.language, at, 120) }),
    ...(style && { interactionStyle: {
      accent: str(style.accent, at, 7),
      font: oneOf(style.font, at, ['system-ui', 'serif', 'monospace'] as const),
      position: oneOf(style.position, at, ['bottom', 'right', 'below'] as const),
    } }),
    ...(s.waitForClick !== undefined && { waitForClick: bool(s.waitForClick, at) }),
    ...(quiz && { quiz: {
      question: str(quiz.question, at, 240), explanation: str(quiz.explanation, at, 600),
      answers: list(quiz.answers, at, 12, x => {
        const answer = obj(x, at);
        return { label: str(answer.label, at, 160), correct: bool(answer.correct, at) };
      }),
    } }),
    ...(s.interactions !== undefined && { interactions: list(s.interactions, at, 20, (x) => {
      const action = obj(x,at);
      return { label:str(action.label,at,80), target:id(action.target,at), question:str(action.question ?? '',at,240),
        ...(action.url !== undefined && { url: str(action.url, at, 2048) }) };
    }) }),
    id: id(s.id, at), script: str(s.script, at, 200_000), avatarId: maybe(s.avatarId, (x) => id(x, at)), voice: maybe(s.voice, (x) => readVoice(x, `${at} voice`)),
    audioAssetId: maybe(s.audioAssetId, (x) => id(x, at)), motionPrompt: str(s.motionPrompt, at, 10_000), background: readBackground(s.background, `${at} background`),
    layout: { ...readEffects(l, at), ...(l.speechMotion === 'gentle' || l.speechMotion === 'lively' ? { speechMotion: l.speechMotion } : {}), mode: oneOf(l.mode, `${at} layout`, ['full', 'circle', 'closeup'] as const), radius: num(l.radius, at, 0, 10_000), x: num(l.x, at, -10, 10), y: num(l.y, at, -10, 10), scale: num(l.scale, at, 0, 100) },
    elements: list(s.elements, `${at} element`, 1000, readElement), take: maybe(s.take, (x) => readTake(x, `${at} take`)),
  };
  if (scene.compositions && new Set(scene.compositions.map(c=>c.id)).size!==scene.compositions.length) throw damaged(at);
  for (const { cue } of scene.elements) {
    if (cue && [cue.start, cue.end].some((edge) => typeof edge === 'number' && edge >= scriptTrack(scene).words.length)) throw damaged(`${at} cue`);
  }
  return scene;
}
function readProject(v: unknown): Project {
  const p = obj(v, 'project'); const c = obj(p.captions, 'captions');
  const course = p.course === undefined ? null : obj(p.course, 'course');
  if (typeof p.schemaVersion === 'number' && p.schemaVersion > PROJECT_SCHEMA_VERSION) throw new Error('This file was made by a newer version of the app. Reload the page to update, then try again.');
  const scenes = list(p.scenes, 'scene', 1000, readScene);
  const snapshot = p.brandSnapshot ? decodeEdition(p.brandSnapshot) : undefined;
  if (!scenes.length || new Set(scenes.map((s) => s.id)).size !== scenes.length) throw damaged('scenes');
  return {
    schemaVersion: oneOf(p.schemaVersion, 'project version', [PROJECT_SCHEMA_VERSION] as const), id: id(p.id, 'project'), title: str(p.title, 'title', 1000), aspect: oneOf(p.aspect, 'video shape', ['16:9', '9:16', '1:1'] as const),
    ...(course && {course:{
      version:oneOf(course.version, 'course', ['1.2', '2004'] as const),
      threshold:num(course.threshold, 'course', 1, 100), hosted:bool(course.hosted, 'course'),
      address:str(course.address,'course',2048),
    }}),
    ...(p.motionPresets === undefined ? {} : { motionPresets: list(p.motionPresets,'motion preset',24,(v,at)=>{
      const preset=obj(v,at);
      const name=str(preset.name,at,48).trim();
      if(!name) throw damaged(at);
      return { name, effects:readEffects(obj(preset.effects,at),at) };
    }) }),
    scenes, captions: {
      ...(c.scale === undefined ? {} : {scale:num(c.scale,'captions',.6,1.8)}),
      ...(c.margin === undefined ? {} : {margin:num(c.margin,'captions',.05,.2)}),
      ...(c.burnIn === undefined ? {} : {burnIn:bool(c.burnIn,'captions')}),
      enabled: bool(c.enabled, 'captions'), styleId: str(c.styleId, 'captions'), y: num(c.y, 'captions', 0, 1) },
    music: maybe(p.music, (x) => {
      const m = obj(x, 'music');
      return {
        assetId: id(m.assetId, 'music'), name: str(m.name, 'music'), volume: num(m.volume, 'music', 0, 5),
        ...(m.startSec === undefined ? {} : { startSec: num(m.startSec, 'music', 0, 86400) }),
        ...(m.loop === undefined ? {} : { loop: bool(m.loop, 'music') }),
      };
    }),
    ...(p.aiLabel === undefined ? {} : { aiLabel: bool(p.aiLabel, 'project') }), ...(p.notes === undefined ? {} : { notes: readNotes(p.notes, new Set(scenes.map((s) => s.id))) }),
    brandKitId: snapshot ? id(p.brandKitId,'brand system') : null,
    ...snapshot && { brandVersion:snapshot.revision, brandSnapshot:snapshot },
    ...(p.brandWatermark !== undefined && {brandWatermark:str(p.brandWatermark,'watermark',80)}),
    createdAt: num(p.createdAt, 'project', 0, 1e14), updatedAt: num(p.updatedAt, 'project', 0, 1e14),
  };
}
/** No SVG: it can carry scripts and links. An empty type is allowed because some audio sources do not state one. */
const TYPES: Record<AssetKind, RegExp> = { image: /^image\/(png|jpeg|webp|gif|avif|bmp)$/, audio: /^(audio\/[\w.+-]+(;[\w\s=.,"+-]+)?)?$/, video: /^(video\/[\w.+-]+(;[\w\s=.,"+-]+)?)?$/ };
export function parseProjectFile(text: string): ProjectFile {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('This is not a project file. Choose a .json file exported from the Projects page.'); }
  return parseProjectData(raw);
}

export function parseProjectData(raw: unknown): ProjectFile {
  const root = typeof raw === 'object' && raw !== null ? raw as Obj : {};
  if (root.format !== FORMAT) throw new Error('This is not a project file. Choose a .json file exported from the Projects page.');
  if (typeof root.version === 'number' && root.version > VERSION) throw new Error('This file was made by a newer version of the app. Reload the page to update, then try again.');
  oneOf(root.version, 'file version', [VERSION]);
  const project = readProject(root.project);
  const assets = list(root.assets, 'media', 20_000, (x, at): FileAsset => {
    const a = obj(x, at); const kind = oneOf(a.kind, at, ['image', 'audio', 'video'] as const); const type = str(a.type, at, 200);
    if (!TYPES[kind].test(type)) throw damaged(at);
    return { id: id(a.id, at), kind, name: str(a.name, at, 1000), type, data: str(a.data, at, MAX_FILE_BYTES) };
  });
  const avatars = list(root.avatars, 'avatar', 1000, (x, at): FileAvatar => { const a = obj(x, at); return { id: id(a.id, at), name: str(a.name, at), ...(typeof a.illustration === 'string' ? { illustration: str(a.illustration, at) } : {}), photoAssetId: id(a.photoAssetId, at) }; });
  const kinds = new Map(assets.map((a) => [a.id, a.kind])); const people = new Set(avatars.map((a) => a.id));
  if (kinds.size !== assets.length || people.size !== avatars.length) throw damaged('repeated item');
  const need = (assetId: string | null | undefined, kind: AssetKind, at: string) => { if (assetId && kinds.get(assetId) !== kind) throw damaged(`${at} is missing`); };
  if (project.brandSnapshot) validateFiles(project.brandSnapshot,kinds);
  need(project.music?.assetId, 'audio', 'music');
  avatars.forEach((a) => need(a.photoAssetId, 'image', 'avatar photo'));
  project.scenes.forEach((s, i) => {
    const at = `scene ${i + 1} media`;
    need(s.audioAssetId, 'audio', at); if (s.background.kind === 'image') need(s.background.assetId, 'image', at);
    s.elements.forEach((e) => { if (e.type === 'image') { need(e.assetId, 'image', at); need(e.clipAssetId, 'video', at); } });
    s.take?.segments.forEach((t) => { need(t.audioAssetId, 'audio', at); need(t.videoAssetId, 'video', at); });
    if (s.avatarId && !people.has(s.avatarId)) throw damaged(`scene ${i + 1} avatar is missing`);
  });
  return { project, assets, avatars };
}
export function toBlob({ data, type }: Pick<FileAsset,'data'|'type'>): Blob {
  // Decode in multiples of 4 base64 characters to avoid allocating one huge binary string for large media.
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const text = /\s/.test(data) ? data.replace(/\s+/g, '') : data;
  try {
    for (let i = 0; i < text.length; i += 32_768) {
      const bin = atob(text.slice(i, i + 32_768));
      // Padding is only allowed at the very end.
      if (i + 32_768 < text.length && bin.length !== 24_576) throw damaged('media');
      const out = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) out[j] = bin.charCodeAt(j);
      chunks.push(out);
    }
  } catch { throw damaged('media'); }
  return new Blob(chunks, { type });
}
async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  const [x, y] = [new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer())];
  return x.every((v, i) => v === y[i]);
}
/** The hash covers ids, and importing changes those. Carry it over when the take was up to date. */
async function rehash(before: Scene, after: Scene): Promise<Scene> {
  const made = await takeInputs(before);
  return made && after.take ? { ...after, take: { ...after.take, inputHash: await sceneInputHash(seenBySource(after, !after.take.ignoresMotion), made.resolution, made.provider) } } : after;
}

export async function importProject(store: StudioStore, text: string): Promise<{ project: Project; unconfirmed: Avatar[] }> {
  const file = parseProjectFile(text);
  const blobs = new Map(file.assets.map((a) => [a.id, toBlob(a)]));
  const added: string[] = []; const people: Avatar[] = [];
  try {
    // Always new ids, so a file can never replace a picture that is already here, such as the photo of a confirmed avatar.
    const blocked: Avatar[] = [];
    const assetIds = new Map<string, string>(); const avatarIds = new Map<string, string>();
    for (const a of file.avatars) {
      const local = await store.avatars.get(a.id); const photo = local && await store.assets.get(local.photoAssetId); const blob = blobs.get(a.photoAssetId);
      if (local && photo && blob && await sameBytes(photo.blob, blob)) {
        if (!hasConsent(local)) blocked.push(local);
        avatarIds.set(a.id, a.id);
        continue;
      }
      avatarIds.set(a.id, crypto.randomUUID());
    }
    const needed = new Set([...projectAssetIds(file.project), ...file.avatars.filter((a) => avatarIds.get(a.id) !== a.id).map((a) => a.photoAssetId)]);
    // Recordings, voices and scenes go when the project does. Music and pictures stay in the library for other projects.
    const id = crypto.randomUUID(); const library = new Set([file.project.music?.assetId, ...file.avatars.map((a) => a.photoAssetId)]);
    const made = new Set(file.project.scenes.flatMap((s) => [s.audioAssetId, ...(s.take?.segments.flatMap((t) => [t.audioAssetId, t.videoAssetId]) ?? [])]).filter((x) => x && !library.has(x)));
    for (const a of file.assets) {
      const blob = blobs.get(a.id);
      if (!blob || !needed.has(a.id)) continue;
      const saved = await store.addAsset({ kind: a.kind, name: a.name, blob });
      added.push(saved.id); assetIds.set(a.id, saved.id);
      if (made.has(a.id)) await store.assets.put({ ...saved, ownerId: id });
    }
    const asset = (old: string) => assetIds.get(old) ?? old;
    for (const a of file.avatars) {
      const newId = avatarIds.get(a.id)!;
      // attestedAt 0 means nobody here has confirmed permission yet, so the avatar cannot be animated.
      if (newId !== a.id) people.push({ id: newId, name: a.name, ...(a.illustration && { illustration: a.illustration }), photoAssetId: asset(a.photoAssetId), consent: { basis: 'permission', attestedAt: 0 }, createdAt: Date.now() });
    }
    const scenes = await Promise.all(file.project.scenes.map((s) => rehash(s, {
      ...s, avatarId: s.avatarId && (avatarIds.get(s.avatarId) ?? null), audioAssetId: s.audioAssetId && asset(s.audioAssetId),
      background: s.background.kind === 'image' ? { kind: 'image', assetId: asset(s.background.assetId) } : s.background,
      elements: s.elements.map((e) => (e.type === 'image' ? { ...e, assetId: asset(e.assetId), ...(e.clipAssetId && { clipAssetId: asset(e.clipAssetId) }) } : e)),
      take: s.take && { ...s.take, segments: s.take.segments.map((t) => ({ ...t, audioAssetId: asset(t.audioAssetId), videoAssetId: t.videoAssetId && asset(t.videoAssetId) })) },
    })));
    const project: Project = { ...file.project,
      ...file.project.brandSnapshot && {brandSnapshot:remapEdition(file.project.brandSnapshot,assetIds,avatarIds)},
      id, scenes, music: file.project.music && { ...file.project.music, assetId: asset(file.project.music.assetId) }, updatedAt: Date.now() };
    for (const a of people) await store.avatars.put(a);
    await store.projects.put(project);
    return { project, unconfirmed: [...people, ...blocked] };
  } catch (e) {
    for (const a of people) await store.avatars.remove(a.id).catch(() => undefined);
    for (const assetId of added) await store.assets.remove(assetId).catch(() => undefined);
    throw e;
  }
}
