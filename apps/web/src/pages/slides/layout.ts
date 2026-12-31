import { FRAME_SIZE, type BrandKit } from '@openheygen/contracts';
import { FRAME_FONT_FAMILY, truncate, wrapText } from '@openheygen/studio-core';
import type { Slide } from './read.ts';

export const frame = FRAME_SIZE['16:9'];
export interface Box { x: number; y: number; w: number; h: number }

// Use the same fractional positions for Studio layers, projected slides and PowerPoint shapes.
export function slideLayout(slide: Slide, kit?: BrandKit, { left = 0, width = 1, captions = false } = {}) {
  const align = slide.layout ?? 'left';
  const right = align === 'right';
  const pictureLeft = slide.pictureLeft ?? right;
  const x = left + width * (pictureLeft && slide.picture ? 0.46 : 0.05);
  const w = width * (slide.picture ? 0.49 : 0.9);
  const editable = !slide.page && !!slide.text;
  const area = width * (editable ? 0.4 : 1);
  const reserveCaptions = captions && !!slide.script.trim();
  const colors = kit?.colors;
  const [heading = '', ...lines] = slide.text.split('\n');
  const title = truncate(heading, 100);
  if (title !== heading) lines.unshift(heading.slice(title.length));
  const body = lines.join('\n');
  return {
    background: slide.page ? '#161b25' : colors?.[0] || '#eff5ff',
    picture: { x: left + (pictureLeft ? 0 : width - area), y: 0, w: area, h: reserveCaptions ? .78 : 1 },
    accent: editable ? {
      x: x + (w - 0.075) * (right ? 1 : align === 'center' ? 0.5 : 0),
      y: 0.12, w: 0.075, h: 0.016, color: colors?.[2] || '#1265dc',
    } : undefined,
    text: editable ? [
      { text: title, font: 'Title', name: 'Heading', color: colors?.[1] || '#112640',
        x, y: reserveCaptions ? .18 : .2, w, h: reserveCaptions ? .23 : .26, size: 62, weight: 800, align },
      { text: body, font: 'Body', name: 'Body', color: colors?.[1] || '#304769',
        x, y: reserveCaptions ? .43 : .5, w, h: reserveCaptions ? .36 : .43, size: 36, weight: 400, align },
    ] as const : [],
  };
}

export function fitPicture(box: Box, width: number, height: number): Box {
  const ratio = width / height * frame.height / frame.width;
  const w = Math.min(box.w, ratio * box.h), h = w / ratio;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

type SlideText = ReturnType<typeof slideLayout>['text'][number];
// PowerPoint's shrink-to-fit takes effect only after editing the text box.
// Size the initial content with the Studio line wrapper as well.
export function fitSlideText(layer: SlideText, face?: string) {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return layer.size;
  let size: number = layer.size;
  while (size > 8) {
    context.font = `${layer.weight} ${size}px ${face || FRAME_FONT_FAMILY}`;
    const {lines, broken} = wrapText(layer.text, layer.w * frame.width * 0.97, s => context.measureText(s).width);
    if (!broken && lines.length * size * 1.24 <= layer.h * frame.height) break;
    size = Math.floor(size * 0.92);
  }
  return size;
}
