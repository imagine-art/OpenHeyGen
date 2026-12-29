import { createPreview, flashDetector, luminance, redness, type FlashRange } from '@openheygen/studio-core';
import { Button, Notice, ProgressBar } from '@openheygen/ui-theme';
import { useState } from 'react';
import { useTask } from '../pages/common/use-task.ts';
import { useApp } from '../services.tsx';
import { useEditor } from './context.tsx';
import { clock } from './geometry.ts';

/** Frames looked at for each second of video, the rate of an export. */
const FPS = 30;

/** Overlapping stretches are told once. */
function joined(ranges: FlashRange[]): FlashRange[] {
  const out: FlashRange[] = [];
  for (const r of ranges.sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end); else out.push({ ...r });
  }
  return out;
}

/** Draws the video off screen, small, and looks for rapid flashing. */
export function FlashCheck() {
  const { store } = useApp(); const { project } = useEditor(); const task = useTask();
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<{ project: unknown; ranges: FlashRange[] }>();
  const check = () => task.run(async ({ signal }) => {
    setResult(undefined); setDone(0);
    const canvas = document.createElement('canvas'); const small = document.createElement('canvas');
    small.width = 32; small.height = 32;
    const paint = small.getContext('2d', { willReadFrequently: true });
    const preview = await createPreview(canvas, project, store);
    try {
      if (!paint) throw new Error('This browser cannot read the picture, so the video was not checked.');
      const bright = flashDetector(); const red = flashDetector(); const frames = Math.ceil(preview.durationSec * FPS);
      for (let i = 0; i < frames; i++) {
        signal.throwIfAborted();
        await preview.seek(i / FPS);
        paint.drawImage(canvas, 0, 0, small.width, small.height);
        const { data } = paint.getImageData(0, 0, small.width, small.height);
        bright.frame(i / FPS, luminance(data)); red.frame(i / FPS, redness(data));
        // Lets the window repaint and the Cancel button respond.
        if (i % FPS === 0) { setDone(i / frames); await new Promise((resolve) => setTimeout(resolve)); }
      }
      setResult({ project, ranges: joined([...bright.ranges(), ...red.ranges()]) });
    } finally { preview.destroy(); }
  });
  const fresh = result?.project === project ? result : null;
  return <div className="ed-stack">
    {task.busy ? <><ProgressBar value={done} label="Flash check progress" /><Button onClick={task.cancel}>Stop checking</Button></>
      : <Button onClick={() => void check()}>Check for flashing</Button>}
    {task.error && <p role="alert" className="small ed-bad">{task.error}</p>}
    {fresh && (fresh.ranges.length
      ? <Notice tone="warn">Rapid flashing can cause seizures in some viewers. Look at {fresh.ranges.map((r) => `${clock(r.start)} to ${clock(r.end)}`).join(', ')}.</Notice>
      : <p role="status" className="small muted">No rapid flashing found. This is a quick screening, not a certified test.</p>)}
  </div>;
}
