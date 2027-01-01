/** Adds a QR code, and edits the one that is selected. */
import { FRAME_SIZE, type QrElement } from '@openheygen/contracts';
import { layerTiming, qrWarnings, readLink, sceneDuration } from '@openheygen/studio-core';
import { Button, Notice } from '@openheygen/ui-theme';
import { useEffect, useId, useRef, useState } from 'react';
import { ColorField, Section } from '../controls.tsx';
import { useEditor } from '../context.tsx';

export function AddQr() {
  const { state, scene, project } = useEditor(); const help = useId(); const [draft, setDraft] = useState(''); const [problem, setProblem] = useState<string | null>(null);
  const add = () => {
    let link: string;
    try { link = readLink(draft); } catch (error) { setProblem((error as Error).message); return; }
    const frame = FRAME_SIZE[project.aspect]; const side = Math.min(frame.width, frame.height) * 0.36; const w = side / frame.width; const h = side / frame.height;
    // At the right, clear of the captions and usually of the presenter.
    state.addElements(scene.id, [{ id: crypto.randomUUID(), type: 'qr', name: 'QR code', link, color: '#191919', background: '#ffffff', from: 0, to: 1, x: 0.95 - w, y: 0.5 - h / 2, w, h }]);
    setDraft(''); setProblem(null);
  };
  return <Section title="QR code"><form className="ed-qr" noValidate onSubmit={(e) => { e.preventDefault(); add(); }}>
    <label className="field"><span>Link for viewers</span><input className="input" type="url" inputMode="url" autoComplete="off" placeholder="example.com" value={draft} aria-invalid={!!problem} aria-describedby={help} onChange={(e) => { setDraft(e.target.value); setProblem(null); }} /></label>
    <div id={help}>{problem ? <Notice tone="warn">{problem}</Notice> : <p className="small muted">Made in this browser. The link is not sent to a service, and the code never expires.</p>}</div>
    <Button type="submit">Add QR code</Button></form></Section>;
}

/** Give it the layer id as key, so another code starts with its own link. */
export function QrEditor({ layer }: { layer: QrElement }) {
  const { state, scene, project } = useEditor(); const help = useId();
  const [draft, setDraft] = useState(layer.link); const [problem, setProblem] = useState<string | null>(null);
  // What this box last wrote. Anything else came from undo, and is shown.
  const known = useRef(layer.link);
  useEffect(() => { if (known.current !== layer.link) { known.current = layer.link; setDraft(layer.link); setProblem(null); } }, [layer.link]);
  const set = (patch: Partial<QrElement>, key: string) => state.updateElement(scene.id, layer.id, patch, { key: `${key}:${layer.id}` });
  const frame = FRAME_SIZE[project.aspect]; const { from, to } = layer.cue ? layerTiming(scene, layer) : layer;
  const warnings = qrWarnings(layer, frame, (to - from) * sceneDuration(scene));
  const type = (text: string) => {
    setDraft(text);
    try { const link = readLink(text); setProblem(null); known.current = link; if (link !== layer.link) set({ link }, 'link'); } catch (error) { setProblem((error as Error).message); }
  };
  const write = () => {
    const below = layer.y + layer.h; const size = Math.round(Math.min(frame.width, frame.height) * 0.036); const h = (size * 1.9) / frame.height; const w = Math.max(layer.w, 0.3); const words = layer.link.replace(/^(?:https?:\/\/(?:www\.)?|mailto:|tel:)/u, '');
    state.addElements(scene.id, [{ id: crypto.randomUUID(), type: 'text', name: 'Link', text: words, size, weight: 600, align: 'center', color: '#191919', background: '#ffffff', from: layer.from, to: layer.to, ...(layer.cue && { cue: layer.cue }),
      x: Math.min(1 - w, Math.max(0, layer.x + layer.w / 2 - w / 2)), y: below + h + 0.01 <= 1 ? below + 0.01 : Math.max(0, layer.y - h - 0.01), w, h }]);
  };
  return <section className="ed-section ed-qr"><h3>QR code</h3>
    <label className="field"><span>Link</span><input className="input" type="url" inputMode="url" autoComplete="off" value={draft} aria-invalid={!!problem} aria-describedby={help} onChange={(e) => type(e.target.value)} onBlur={() => { if (!problem) setDraft(layer.link); }} /></label>
    <div id={help}>{problem ? <Notice tone="warn">{problem} The video keeps the last link that worked.</Notice> : <p className="small muted">Scan the code on the canvas with a phone to try it.</p>}</div>
    {warnings.map((text) => <Notice key={text} tone="warn">{text}</Notice>)}
    <ColorField label="Code color" value={layer.color} onChange={(color) => set({ color }, 'color')} />
    <ColorField label="Card color" value={layer.background} onChange={(background) => set({ background }, 'background')} />
    <button type="button" className="ed-tilebtn" onClick={write}>Write the link next to the code</button>
  </section>;
}
