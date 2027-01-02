import { motionAt } from './motion.ts';
/** Paints one frame. The canvas, thumbnails, preview and export all use drawFrame, so they always match. */
import { FRAME_SIZE, type Aspect, type AvatarLayout, type LayerEffects, type CaptionSettings, type Project, type Scene, type SceneElement, type TextElement } from '@openheygen/contracts';
import { visibleLayers, layerTiming } from './layer-timing.ts';
import {brandFont} from './brand-fonts.ts';
import type { FrameImages } from './api.ts';
import { captionStyle, cueAt, sceneDuration, sceneCues, type Cue } from './captions.ts';
import { graphemes, isRtl, needsSpace, tokenize } from './text.ts';

/**
 * Keys drawFrame asks FrameImages for:
 *   asset:ASSET_ID      a background picture or an image element
 *   avatar:SCENE_INDEX  the avatar of a scene (counted from 0): its photo, or the current frame of its video
 * A missing key is skipped, so a frame can be painted while pictures are still loading.
 */
export const assetKey = (assetId: string): string => `asset:${assetId}`;
export const avatarKey = (sceneIndex: number): string => `avatar:${sceneIndex}`;

/** The page loads this font. The rest are for letters it does not have. */
/** What people call it. */
export const FRAME_FONT_NAME = 'Albert Sans';
export const FRAME_FONT_FAMILY = "'OHG Text', system-ui, 'Noto Sans', sans-serif";
type Face = Pick<TextElement, 'font' | 'weight' | 'size'>;
/** Keep brand roles and local typefaces consistent across canvas, inline editing and export. */
export function layerFont(kit: string | null, e: Face): string {
  if (e.font === 'Mono') return 'monospace';
  if (e.font === 'Serif') return 'serif';
  if (e.font === 'Studio') return FRAME_FONT_FAMILY;
  const automatic = e.weight === 800 || e.size >= 54 ? 'Title' : e.size <= 26 ? 'Label' : 'Body';
  const role = e.font === 'Title' || e.font === 'Body' || e.font === 'Label' ? e.font : automatic;
  return brandFont(kit, role, FRAME_FONT_FAMILY);
}
/** A canvas does not wait for web fonts, so call this first. Pass the text to be drawn to get the right alphabets. */
export async function loadFrameFonts(text = ''): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const sample = `Aa${text}`;
  await Promise.all([400, 600, 800].map((w) => document.fonts.load(`${w} 40px ${FRAME_FONT_FAMILY}`, sample).catch(() => [])));
}
export const projectText = (project: Project): string =>
  [...new Set(project.scenes.flatMap((s) => [s.script, ...(s.take?.words ?? []).map((w) => w.text), ...s.elements.map((e) => (e.type === 'text' ? e.text : ''))]).join(''))].join('');

// Layout maths

export interface Size { width: number; height: number }
export interface Rect extends Size { x: number; y: number }
/** Faces usually sit above the middle of a photo, so crops keep this height in view. */
const FACE_Y = 0.36;
const CLOSEUP_ZOOM = 1.7;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The part of a picture that fills a box without stretching. zoom above 1 crops closer to the face. */
export function coverCrop(media: Size, box: Size, zoom = 1, focusY = 0.5): Rect {
  const k = Math.min(media.width / box.width, media.height / box.height) / Math.max(1, zoom);
  const width = box.width * k; const height = box.height * k;
  return { x: (media.width - width) / 2, y: clamp(media.height * focusY - height / 2, 0, media.height - height), width, height };
}
export function containRect(media: Size, box: Rect): Rect {
  const k = Math.min(box.width / media.width, box.height / media.height);
  const width = media.width * k; const height = media.height * k;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}
/**
 * Where the avatar goes. x and y are its centre as fractions of the frame, scale 1 is the normal size:
 * the whole frame for full and closeup, just over half the short side for circle.
 * radius rounds the corners, from 0 (square) to 1 (fully round).
 */
export function avatarBox(layout: AvatarLayout, frame: Size): Rect & { radius: number } {
  const scale = clamp(layout.scale || 1, 0.05, 6);
  const side = Math.min(frame.width, frame.height) * 0.55;
  const width = (layout.mode === 'circle' ? side : frame.width) * scale;
  const height = (layout.mode === 'circle' ? side : frame.height) * scale;
  const radius = (Math.min(width, height) / 2) * (layout.mode === 'circle' ? 1 : clamp(layout.radius, 0, 1));
  return { x: layout.x * frame.width - width / 2, y: layout.y * frame.height - height / 2, width, height, radius };
}
export const avatarCrop = (layout: AvatarLayout, media: Size, box: Size): Rect =>
  coverCrop(media, box, layout.mode === 'closeup' ? CLOSEUP_ZOOM : 1, FACE_Y);

export { isVisible } from './layer-timing.ts';

type Measure = (text: string) => number;
/** Breaks text into lines. `broken` means a single word was too wide and had to be cut. */
export function wrapText(text: string, maxWidth: number, measure: Measure): { lines: string[]; broken: boolean } {
  const lines: string[] = []; let broken = false;
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const token of tokenize(paragraph)) {
      const joined = line ? `${line}${token.spaceBefore ? ' ' : ''}${token.text}` : token.text;
      if (measure(joined) <= maxWidth) { line = joined; continue; }
      if (line) lines.push(line);
      line = token.text;
      if (measure(line) <= maxWidth) continue;
      broken = true; line = '';
      for (const ch of graphemes(token.text)) {
        if (line && measure(line + ch) > maxWidth) { lines.push(line); line = ch; } else line += ch;
      }
    }
    lines.push(line);
  }
  return { lines, broken };
}
export interface FittedText { size: number; lines: string[] }
export const LINE_HEIGHT = 1.22;
/** Shrinks text until it fits its box. At the smallest readable size, the rest is cut with an ellipsis. */
export function fitText(text: string, box: Size, size: number, measureAt: (size: number) => Measure): FittedText {
  const smallest = Math.min(size, Math.max(10, size * 0.4));
  for (let s = size; ; s = Math.max(smallest, s * 0.94)) {
    const { lines, broken } = wrapText(text, box.width, measureAt(s));
    const room = Math.max(1, Math.floor(box.height / (s * LINE_HEIGHT) + 0.001));
    if (!broken && lines.length <= room) return { size: s, lines };
    if (s > smallest) continue;
    if (lines.length <= room) return { size: s, lines };
    const kept = lines.slice(0, room); const last = graphemes(kept[room - 1]!);
    while (last.length && measureAt(s)(`${last.join('').trimEnd()}…`) > box.width) last.pop();
    kept[room - 1] = `${last.join('').trimEnd()}…`;
    return { size: s, lines: kept };
  }
}

// Painting

type Ctx = CanvasRenderingContext2D;
const font = (weight: number, size: number,family=FRAME_FONT_FAMILY) => `${weight} ${size}px ${family}`;
const measurer = (ctx: Ctx, weight: number,family=FRAME_FONT_FAMILY) => (size: number): Measure => { ctx.font = font(weight, size,family); return (t) => ctx.measureText(t).width; };

export function mediaSize(source: CanvasImageSource): Size {
  const s = source as { videoWidth?: number; videoHeight?: number; naturalWidth?: number; naturalHeight?: number; displayWidth?: number; displayHeight?: number; width?: unknown; height?: unknown };
  return {
    width: s.videoWidth || s.naturalWidth || s.displayWidth || Number(s.width) || 0,
    height: s.videoHeight || s.naturalHeight || s.displayHeight || Number(s.height) || 0,
  };
}
function drawCrop(ctx: Ctx, source: CanvasImageSource, crop: Rect, to: Rect): void {
  ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, to.x, to.y, to.width, to.height);
}
/** Finds a picture that is ready to paint. */
function ready(images: FrameImages, key: string): { source: CanvasImageSource; size: Size } | null {
  const source = images.get(key);
  if (!source) return null;
  const size = mediaSize(source);
  return size.width > 0 && size.height > 0 ? { source, size } : null;
}
function roundRect(ctx: Ctx, r: Rect, radius: number): void {
  ctx.beginPath(); ctx.roundRect(r.x, r.y, r.width, r.height, clamp(radius, 0, Math.min(r.width, r.height) / 2));
}

/** timeSec counts from the start of this scene. The frame fills the whole canvas, whatever its size. */
export function layerFrame(effect: LayerEffects, time: number, length: number) {
  const duration = Math.max(0.001, Math.min(length / 2, (effect.transitionMs ?? 400) / 1000));
  const entering = time < duration;
  const style = entering ? effect.enter : effect.exit;
  const remaining = !style || style === 'none' ? 0 : (1 - clamp((entering ? time : length - time) / duration, 0, 1)) ** 2;
  const progress = clamp(time / Math.max(0.001, length), 0, 1);
  const pan = effect.zoom ? progress : 0;
  const key = motionAt(effect.keyframes, progress);
  return {
    alpha: key.opacity * (effect.opacity ?? 1) * (1 - remaining),
    x: key.dx + (style === 'slide' ? (entering ? -1 : 1) * remaining * 0.12 : 0) - pan * 0.015,
    y: key.dy + (style === 'rise' ? (entering ? 1 : -1) * remaining * 0.1 : 0),
    scale: key.scale * (1 + pan * 0.12 - (style === 'grow' ? remaining * 0.35 : 0)),
  };
}
function applyEffects(ctx: Ctx, e: LayerEffects, frame: Size, x: number, y: number, time: number, length: number) {
  const v = layerFrame(e, time, length);
  ctx.globalAlpha = v.alpha;
  if (v.scale !== 1 || v.x || v.y) {
    ctx.translate(x + frame.width * v.x, y + frame.height * v.y);
    ctx.scale(v.scale, v.scale);
    ctx.translate(-x, -y);
  }
}
export function drawFrame(ctx: CanvasRenderingContext2D, project: Project, sceneIndex: number, timeSec: number, images: FrameImages): void {
  const frame = FRAME_SIZE[project.aspect];
  const scene = project.scenes[sceneIndex];
  ctx.save();
  ctx.setTransform(ctx.canvas.width / frame.width, 0, 0, ctx.canvas.height / frame.height, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#191919'; ctx.fillRect(0, 0, frame.width, frame.height);
  if (scene) {
    drawBackground(ctx, scene, frame, images);
    const avatar = ready(images, avatarKey(sceneIndex));
    if (avatar) {
      const box = avatarBox(scene.layout, frame);
      ctx.save();
      applyEffects(ctx, scene.layout, frame, box.x + box.width / 2, box.y + box.height / 2, timeSec, sceneDuration(scene));
      if (box.radius > 0) { roundRect(ctx, box, box.radius); ctx.clip(); }
      drawCrop(ctx, avatar.source, avatarCrop(scene.layout, avatar.size, box), box);
      ctx.restore();
    }
    const length = sceneDuration(scene);
    for (const e of visibleLayers(scene, timeSec)) {
      const {from, to} = e.cue ? layerTiming(scene,e) : e;
      ctx.save();
      applyEffects(ctx, e, frame, (e.x + e.w / 2) * frame.width, (e.y + e.h / 2) * frame.height, timeSec - length * from, length * (to - from));
      drawElement(ctx, e, frame, images, project.brandSnapshot?.id ?? project.brandKitId); ctx.restore();
    }
    if (project.captions.enabled) drawCaption(ctx, scene, project.aspect, project.captions, timeSec,brandFont(project.brandSnapshot?.id ?? project.brandKitId,'Label',FRAME_FONT_FAMILY));
    if (project.aiLabel !== false) drawAiLabel(ctx, frame);
    if (project.brandWatermark) drawAiLabel(ctx,frame,project.brandWatermark,true);
  }
  ctx.restore();
}

export const AI_LABEL = 'AI-generated';
/** Painted last, so nothing in the project can cover it. */
function drawAiLabel(ctx: Ctx, frame: Size, label=AI_LABEL, right=false): void {
  const size = Math.round(Math.min(frame.width, frame.height) * 0.03); const pad = size * 0.55; const at = size * 0.9;
  ctx.save();
  ctx.font = `600 ${size}px ${FRAME_FONT_FAMILY}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const width = Math.min(frame.width * 0.5, ctx.measureText(label).width + pad * 2);
  const box = { x: right ? frame.width - at - width : at, y: at, width, height: size * 1.7 };
  ctx.fillStyle = 'rgba(0, 0, 0, 0.62)'; roundRect(ctx, box, size * 0.4); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillText(label, box.x + pad, box.y + box.height / 2, width - pad * 2);
  ctx.restore();
}

function drawBackground(ctx: Ctx, { background: bg }: Scene, frame: Size, images: FrameImages): void {
  if (bg.kind === 'color') { ctx.fillStyle = bg.color; ctx.fillRect(0, 0, frame.width, frame.height); return; }
  const image = ready(images, assetKey(bg.assetId));
  if (image) drawCrop(ctx, image.source, coverCrop(image.size, frame), { x: 0, y: 0, ...frame });
}

function drawElement(ctx: Ctx, e: SceneElement, frame: Size, images: FrameImages,kit:string|null): void {
  const box = { x: e.x * frame.width, y: e.y * frame.height, width: e.w * frame.width, height: e.h * frame.height };
  if (box.width <= 0 || box.height <= 0) return;
  if (e.type === 'text') { drawText(ctx, e, box, layerFont(kit,e)); return; }
  if (e.type === 'image') {
    const image = (e.clipAssetId && ready(images, 'clip:' + e.id)) || ready(images, assetKey(e.assetId));
    if (image) {
      if (e.clipAssetId && e.video?.fit === 'fill') drawCrop(ctx, image.source, coverCrop(image.size, box), box);
      else { const to = containRect(image.size, box); ctx.drawImage(image.source, to.x, to.y, to.width, to.height); }
    }
    return;
  }
  ctx.fillStyle = e.color;
  if (e.shape === 'circle') { ctx.beginPath(); ctx.ellipse(box.x + box.width / 2, box.y + box.height / 2, box.width / 2, box.height / 2, 0, 0, Math.PI * 2); ctx.fill(); }
  else if (e.shape === 'line') {
    // The short side of the box is the thickness, but a line never gets too thin to see.
    const width = Math.max(2, box.width); const height = Math.max(2, box.height);
    roundRect(ctx, { x: box.x, y: box.y, width, height }, Math.min(width, height) / 2); ctx.fill();
  } else ctx.fillRect(box.x, box.y, box.width, box.height);
}

/** size is in pixels of the full-size frame. Text starts at the top of its box, or sits in the middle when it has a background. */
function drawText(ctx: Ctx, e: TextElement, box: Rect,family:string): void {
  const pad = e.background ? Math.min(e.size * 0.35, box.width / 6, box.height / 6) : 0;
  if (e.background) { ctx.fillStyle = e.background; roundRect(ctx, box, Math.min(12, e.size * 0.3)); ctx.fill(); }
  if (!e.text.trim()) return;
  const inner = { width: box.width - pad * 2, height: box.height - pad * 2 };
  const { size, lines } = fitText(e.text, inner, e.size, measurer(ctx, e.weight,family));
  ctx.font = font(e.weight, size,family); ctx.fillStyle = e.color; ctx.textBaseline = 'middle'; ctx.textAlign = e.align;
  ctx.direction = isRtl(e.text) ? 'rtl' : 'ltr';
  const x = box.x + pad + (e.align === 'left' ? 0 : e.align === 'center' ? inner.width / 2 : inner.width);
  const lineHeight = size * LINE_HEIGHT;
  const top = box.y + pad + (e.background ? Math.max(0, inner.height - lines.length * lineHeight) / 2 : 0);
  lines.forEach((line, i) => ctx.fillText(line, x, top + lineHeight * (i + 0.5)));
}

// Captions are asked for on every frame, but only change when the scene is edited.
const cueCache = new WeakMap<Scene, { key: string; timing: Scene['captionTiming']; cues: Cue[] }>();
function cuesFor(scene: Scene, maxChars: number): Cue[] {
  const key = JSON.stringify([maxChars, scene.script, scene.audioAssetId, scene.voice?.speed, scene.take?.inputHash, scene.take?.createdAt, scene.take?.durationSec]);
  const hit = cueCache.get(scene);
  if (hit?.key === key && hit.timing === scene.captionTiming) return hit.cues;
  // Break very long unspaced tokens on grapheme boundaries for the picture only.
  // File exports and the project's word anchors retain the original spelling and indexes.
  const cues = sceneCues(scene, maxChars).flatMap(cue => {
    if (cue.words.length !== 1) return [cue];
    const token = cue.words[0]!;
    if (token.text.length <= maxChars) return [cue];
    const chars = graphemes(token.text);
    const parts: Cue[] = [];
    const at = (index:number) => token.start + (token.end - token.start) * Math.min(index,chars.length) / chars.length;
    for(let i=0;i<chars.length;i+=maxChars) {
      const start=at(i),end=at(i+maxChars);
      parts.push({start,end,exact:cue.exact,words:[{start,end,text:chars.slice(i,i+maxChars).join('')}]});
    }
    return parts;
  });
  cueCache.set(scene, { key, timing: scene.captionTiming, cues });
  return cues;
}
/** Characters that fit two caption lines comfortably. */
const CAPTION_CHARS: Record<Aspect, number> = { '16:9': 56, '9:16': 30, '1:1': 40 };

/** Turkish and Azerbaijani have two letters i. Go by the script, because the language of the browser says nothing about it. */
const capitals = (text: string, script: string): string => text.toLocaleUpperCase(/[ıİğĞ]/u.test(script) ? 'tr' : 'en');

function captionCapacity(aspect: Aspect, settings: CaptionSettings): number {
  const margin = clamp(settings.margin ?? .05, .05, .2);
  const scale = clamp(settings.scale ?? 1, .6, 1.8);
  return Math.max(10, Math.round(CAPTION_CHARS[aspect] * (1 - 2 * margin) / .9 / Math.max(scale, 1)));
}

function captionAt(scene: Scene, aspect: Aspect, settings: CaptionSettings, time: number) {
  const cue = cueAt(cuesFor(scene, captionCapacity(aspect, settings)), time);
  return { cue, spoken: cue?.words.findLastIndex((w) => w.start <= time) };
}

/** In a fixed project with a still portrait, only the layers and caption change with time. Animated layer effects change every frame, so they keep the time in the key. */
export function stillFrameKey(project: Project, sceneIndex: number, time: number): string {
  const scene = project.scenes[sceneIndex]!;
  const caption = project.captions.enabled ? captionAt(scene, project.aspect, project.captions, time) : null;
  const style = captionStyle(project.captions.styleId);
  const highlight = style.highlight === style.color ? null : caption?.spoken;
  const layers = visibleLayers(scene, time);
  const animated = [scene.layout, ...layers].some((e) => e.zoom || e.keyframes?.length || (e.enter && e.enter !== 'none') || (e.exit && e.exit !== 'none'));
  return JSON.stringify([sceneIndex, layers.map((layer) => layer.id), caption?.cue?.start, highlight, animated ? time : null]);
}

/** captions.y is the middle of the caption as a fraction of the height. The caption always stays inside the frame. */
function drawCaption(ctx: Ctx, scene: Scene, aspect: Aspect, settings: CaptionSettings, time: number,family:string): void {
  const margin = clamp(settings.margin ?? .05, .05, .2);
  const scale = clamp(settings.scale ?? 1, .6, 1.8);
  const { cue, spoken } = captionAt(scene, aspect, settings, time);
  if (!cue) return;
  const frame = FRAME_SIZE[aspect]; const style = captionStyle(settings.styleId);
  const words = cue.words.map((w) => (style.uppercase ? capitals(w.text, scene.script) : w.text));
  let size = Math.min(frame.width, frame.height) * 0.06 * scale;
  const maxWidth = frame.width * (1 - 2*margin) - size * 1.2;
  let lines = captionLines(words, maxWidth, measurer(ctx, style.weight,family)(size));
  while ((lines.length > 2 || lines.some((l) => l.width > maxWidth)) && size > 14) { size *= 0.93; lines = captionLines(words, maxWidth, measurer(ctx, style.weight,family)(size)); }

  const lineHeight = size * 1.28; const pad = size * 0.42;
  const height = lines.length * lineHeight; const width = Math.min(maxWidth, Math.max(...lines.map((l) => l.width)));
  const inset = frame.height * margin + pad;
  const top = clamp(settings.y * frame.height - height / 2, inset, frame.height - height - inset);
  ctx.save();
  ctx.font = font(style.weight, size,family); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
  if (style.background) {
    ctx.fillStyle = style.background;
    roundRect(ctx, { x: (frame.width - width) / 2 - pad * 1.4, y: top - pad * 0.6, width: width + pad * 2.8, height: height + pad * 1.2 }, size * 0.35);
    ctx.fill();
  }
  const rtl = isRtl(words.join(' '));
  ctx.direction = rtl ? 'rtl' : 'ltr';
  lines.forEach((line, row) => {
    const left = (frame.width - Math.min(line.width,maxWidth)) / 2; const y = top + lineHeight * (row + 0.5);
    for (const { index, x, width: w, rtl: wordRtl } of readingOrder(line, words, rtl)) {
      const at = rtl ? left + line.width - x - w : left + x;
      ctx.direction = wordRtl ? 'rtl' : 'ltr';
      if (style.outline) { ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)'; ctx.lineWidth = size * 0.2; ctx.strokeText(words[index]!, at, y, maxWidth); }
      ctx.fillStyle = index === spoken ? style.highlight : style.color;
      ctx.fillText(words[index]!, at, y, maxWidth);
    }
  });
  ctx.restore();
}
interface CaptionLine { width: number; words: Array<{ index: number; x: number; width: number }> }
/**
 * Each word is painted on its own, so the browser cannot put a line in reading order. A run of words that reads
 * against the line, such as an English name in Arabic, keeps its own order in the space it takes.
 * x counts from the edge where the line starts.
 */
export function readingOrder(line: CaptionLine, words: readonly string[], rtl: boolean): Array<CaptionLine['words'][number] & { rtl: boolean }> {
  const dirs = wordDirections(line.words.map((w) => words[w.index]!), rtl);
  return line.words.map((word, i) => {
    if (dirs[i] === rtl) return { ...word, rtl };
    let first = i; let last = i;
    while (first > 0 && dirs[first - 1] !== rtl) first--;
    while (last < dirs.length - 1 && dirs[last + 1] !== rtl) last++;
    const a = line.words[first]!; const b = line.words[last]!;
    return { ...word, x: a.x + b.x + b.width - word.x - word.width, rtl: !rtl };
  });
}
/** The Unicode rules, one word at a time: a number follows the word before it, a lone mark follows its neighbours when they agree. */
function wordDirections(words: readonly string[], rtl: boolean): boolean[] {
  let before = rtl;
  const known = words.map((word) => (/\p{L}/u.test(word) ? (before = isRtl(word)) : /\p{N}/u.test(word) ? before : null));
  return known.map((dir, i) => {
    if (dir !== null) return dir;
    const prev = known.slice(0, i).findLast((d) => d !== null) ?? rtl; const next = known.slice(i + 1).find((d) => d !== null) ?? rtl;
    return prev === next ? prev : rtl;
  });
}
export function captionLines(words: readonly string[], maxWidth: number, measure: Measure): CaptionLine[] {
  const lines: CaptionLine[] = []; const space = measure(' ');
  words.forEach((word, index) => {
    const width = measure(word); const line = lines.at(-1);
    const gap = index > 0 && needsSpace(words[index - 1]!, word) ? space : 0;
    if (line && line.width + gap + width <= maxWidth) { line.words.push({ index, x: line.width + gap, width }); line.width += gap + width; }
    else lines.push({ width, words: [{ index, x: 0, width }] });
  });
  return lines;
}
