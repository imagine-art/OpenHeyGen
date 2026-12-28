import { FRAME_SIZE, type Project } from '@openheygen/contracts';
import { avatarKey, drawFrame, estimateSpeechSeconds, loadFrameFonts, loadFrameImages } from '@openheygen/studio-core';
import { useEffect, useRef } from 'react';
import { useApp } from '../../services.tsx';

const LONG_SIDE = 640;
/** One scene, painted by the same code as the finished video. placeholder shows the example presenter where the avatar goes when none is chosen, for templates only. cropped leaves out the AI label, for places that cut off the corner it is in and show it beside the picture instead. */
export function SceneThumb({ project, scene = 0, placeholder, cropped }: { project: Project; scene?: number; placeholder?: boolean; cropped?: boolean }) {
  const { store } = useApp(); const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = FRAME_SIZE[project.aspect]; const scale = LONG_SIDE / Math.max(width, height);
  useEffect(() => {
    let live = true; const shown = project.scenes[scene];
    if (!shown) return;
    const single = { ...project, scenes: [shown], ...(cropped ? { aiLabel: false } : {}) };
    // Part-way in, so text that appears after the start is there too.
    const time = (shown.take?.durationSec ?? Math.max(2, estimateSpeechSeconds(shown.script, shown.voice?.speed))) * 0.5;
    const text = [shown.script, ...shown.elements.map((e) => (e.type === 'text' ? e.text : ''))].join('');
    void Promise.all([loadFrameImages(single, store), loadFrameFonts(text), placeholder ? examplePerson() : null]).then(([{ images }, , example]) => {
      const ctx = ref.current?.getContext('2d');
      if (!live || !ctx) return;
      if (example && !images.has(avatarKey(0))) images.set(avatarKey(0), example);
      drawFrame(ctx, single, 0, time, images, { still: true });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [project, scene, placeholder, cropped, store]);
  return <canvas ref={ref} className="pg-canvas" width={Math.round(width * scale)} height={Math.round(height * scale)} aria-hidden="true" />;
}

let example: Promise<CanvasImageSource> | undefined;
/** The project's own example picture. Without it, for example offline, a plain outline takes its place. */
function examplePerson(): Promise<CanvasImageSource> {
  return example ??= new Promise((resolve) => {
    const picture = new Image();
    picture.onload = () => resolve(picture);
    picture.onerror = () => { example = undefined; resolve(outline()); };
    picture.src = './showcase/avatar-presenter.jpg';
  });
}
/** Clearly not a person. */
function outline(): HTMLCanvasElement {
  const face = Object.assign(document.createElement('canvas'), { width: 600, height: 600 });
  const c = face.getContext('2d');
  if (c) {
    c.fillStyle = '#e2e3e6'; c.fillRect(0, 0, 600, 600); c.fillStyle = '#bcc1cc';
    c.beginPath(); c.ellipse(300, 230, 92, 112, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(300, 600, 230, 215, 0, 0, Math.PI * 2); c.fill();
  }
  return face;
}
