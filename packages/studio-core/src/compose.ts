/** Paints one frame. The canvas, thumbnails, preview and export all use drawFrame, so they always match. */
import { FRAME_SIZE, type Aspect, type AvatarLayout, type CaptionSettings, type Project, type Scene, type SceneElement, type TextElement } from '@openheygen/contracts';
import type { FrameImages } from './api.ts';
import { buildCues, captionStyle, cueAt, sceneWords, type Cue } from './captions.ts';
import { layerPose } from './layer-motion.ts';
import { visibleLayers } from './layer-timing.ts';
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
export const FRAME_FONT_FAMILY = "'Figtree Variable', system-ui, 'Noto Sans', sans-serif";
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
const font = (weight: number, size: number) => `${weight} ${size}px ${FRAME_FONT_FAMILY}`;
const measurer = (ctx: Ctx, weight: number) => (size: number): Measure => { ctx.font = font(weight, size); return (t) => ctx.measureText(t).width; };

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

/** timeSec counts from the start of this scene. The frame fills the whole canvas, whatever its size. still puts moving layers in their place, for thumbnails. */
export function drawFrame(ctx: CanvasRenderingContext2D, project: Project, sceneIndex: number, timeSec: number, images: FrameImages, { still = false }: { still?: boolean } = {}): void {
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
      if (box.radius > 0) { roundRect(ctx, box, box.radius); ctx.clip(); }
      drawCrop(ctx, avatar.source, avatarCrop(scene.layout, avatar.size, box), box);
      ctx.restore();
    }
    for (const e of visibleLayers(scene, timeSec)) {
      ctx.save();
      if (still || !e.motion || applyMotion(ctx, scene, e, timeSec, frame)) drawElement(ctx, e, frame, images);
      ctx.restore();
    }
    if (project.captions.enabled) drawCaption(ctx, scene, project.aspect, project.captions, timeSec);
    if (project.aiLabel !== false) drawAiLabel(ctx, frame);
  }
  ctx.restore();
}

export const AI_LABEL = 'AI-generated';
/** Painted last, so nothing in the project can cover it. */
function drawAiLabel(ctx: Ctx, frame: Size): void {
  const size = Math.round(Math.min(frame.width, frame.height) * 0.03); const pad = size * 0.55; const at = size * 0.9;
  ctx.save();
  ctx.font = `600 ${size}px ${FRAME_FONT_FAMILY}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const box = { x: at, y: at, width: ctx.measureText(AI_LABEL).width + pad * 2, height: size * 1.7 };
  ctx.fillStyle = 'rgba(0, 0, 0, 0.62)'; roundRect(ctx, box, size * 0.4); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillText(AI_LABEL, box.x + pad, box.y + box.height / 2);
  ctx.restore();
}

function drawBackground(ctx: Ctx, { background: bg }: Scene, frame: Size, images: FrameImages): void {
  if (bg.kind === 'color') { ctx.fillStyle = bg.color; ctx.fillRect(0, 0, frame.width, frame.height); return; }
  const image = ready(images, assetKey(bg.assetId));
  if (image) drawCrop(ctx, image.source, coverCrop(image.size, frame), { x: 0, y: 0, ...frame });
}

/** False when nothing of the layer can be seen yet. */
function applyMotion(ctx: Ctx, scene: Scene, e: SceneElement, timeSec: number, frame: Size): boolean {
  const { alpha, dx, dy, scale } = layerPose(scene, e, timeSec);
  if (alpha <= 0 || scale <= 0) return false;
  const x = (e.x + e.w / 2) * frame.width; const y = (e.y + e.h / 2) * frame.height;
  ctx.globalAlpha = alpha;
  ctx.translate(x + dx * frame.width, y + dy * frame.height); ctx.scale(scale, scale); ctx.translate(-x, -y);
  return true;
}

function drawElement(ctx: Ctx, e: SceneElement, frame: Size, images: FrameImages): void {
  const box = { x: e.x * frame.width, y: e.y * frame.height, width: e.w * frame.width, height: e.h * frame.height };
  if (box.width <= 0 || box.height <= 0) return;
  if (e.type === 'text') { drawText(ctx, e, box); return; }
  if (e.type === 'image') {
    const image = ready(images, assetKey(e.assetId));
    if (image) { const to = containRect(image.size, box); ctx.drawImage(image.source, to.x, to.y, to.width, to.height); }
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
function drawText(ctx: Ctx, e: TextElement, box: Rect): void {
  const pad = e.background ? Math.min(e.size * 0.35, box.width / 6, box.height / 6) : 0;
  if (e.background) { ctx.fillStyle = e.background; roundRect(ctx, box, Math.min(12, e.size * 0.3)); ctx.fill(); }
  if (!e.text.trim()) return;
  const inner = { width: box.width - pad * 2, height: box.height - pad * 2 };
  const { size, lines } = fitText(e.text, inner, e.size, measurer(ctx, e.weight));
  ctx.font = font(e.weight, size); ctx.fillStyle = e.color; ctx.textBaseline = 'middle'; ctx.textAlign = e.align;
  ctx.direction = isRtl(e.text) ? 'rtl' : 'ltr';
  const x = box.x + pad + (e.align === 'left' ? 0 : e.align === 'center' ? inner.width / 2 : inner.width);
  const lineHeight = size * LINE_HEIGHT;
  const top = box.y + pad + (e.background ? Math.max(0, inner.height - lines.length * lineHeight) / 2 : 0);
  lines.forEach((line, i) => ctx.fillText(line, x, top + lineHeight * (i + 0.5)));
}

// Captions are asked for on every frame, but only change when the scene is edited.
const cueCache = new WeakMap<Scene, { key: string; cues: Cue[] }>();
function cuesFor(scene: Scene, maxChars: number): Cue[] {
  const key = JSON.stringify([maxChars, scene.script, scene.audioAssetId, scene.voice?.speed, scene.take?.inputHash, scene.take?.createdAt, scene.take?.durationSec]);
  const hit = cueCache.get(scene);
  if (hit?.key === key) return hit.cues;
  const cues = buildCues(sceneWords(scene), maxChars);
  cueCache.set(scene, { key, cues });
  return cues;
}
/** Characters that fit two caption lines comfortably. */
const CAPTION_CHARS: Record<Aspect, number> = { '16:9': 56, '9:16': 30, '1:1': 40 };

/** captions.y is the middle of the caption as a fraction of the height. The caption always stays inside the frame. */
function drawCaption(ctx: Ctx, scene: Scene, aspect: Aspect, settings: CaptionSettings, time: number): void {
  const cue = cueAt(cuesFor(scene, CAPTION_CHARS[aspect]), time);
  if (!cue) return;
  const frame = FRAME_SIZE[aspect]; const style = captionStyle(settings.styleId);
  const words = cue.words.map((w) => (style.uppercase ? w.text.toLocaleUpperCase() : w.text));
  const maxWidth = frame.width * 0.84;
  let size = Math.min(frame.width, frame.height) * 0.06;
  let lines = captionLines(words, maxWidth, measurer(ctx, style.weight)(size));
  while ((lines.length > 2 || lines.some((l) => l.width > maxWidth)) && size > 14) { size *= 0.93; lines = captionLines(words, maxWidth, measurer(ctx, style.weight)(size)); }

  const lineHeight = size * 1.28; const pad = size * 0.42;
  const height = lines.length * lineHeight; const width = Math.max(...lines.map((l) => l.width));
  const top = clamp(settings.y * frame.height - height / 2, pad + 8, frame.height - height - pad - 8);
  ctx.save();
  ctx.font = font(style.weight, size); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
  if (style.background) {
    ctx.fillStyle = style.background;
    roundRect(ctx, { x: (frame.width - width) / 2 - pad * 1.4, y: top - pad * 0.6, width: width + pad * 2.8, height: height + pad * 1.2 }, size * 0.35);
    ctx.fill();
  }
  const rtl = isRtl(words.join(' '));
  ctx.direction = rtl ? 'rtl' : 'ltr';
  const spoken = cue.words.findLastIndex((w) => w.start <= time);
  lines.forEach((line, row) => {
    const left = (frame.width - line.width) / 2; const y = top + lineHeight * (row + 0.5);
    for (const { index, x, width: w } of line.words) {
      const at = rtl ? left + line.width - x - w : left + x;
      if (style.outline) { ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)'; ctx.lineWidth = size * 0.2; ctx.strokeText(words[index]!, at, y); }
      ctx.fillStyle = index === spoken ? style.highlight : style.color;
      ctx.fillText(words[index]!, at, y);
    }
  });
  ctx.restore();
}
interface CaptionLine { width: number; words: Array<{ index: number; x: number; width: number }> }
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
