/** The floating bar above the canvas, for whatever is selected. */
import type { AvatarLayout, SceneElement, TextElement } from '@openheygen/contracts';
import { layerForScript } from '@openheygen/studio-core';
import { MenuItem, Popover } from '@openheygen/ui-theme';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Clock, Copy, CopyPlus, Ellipsis, EyeOff, Image, ImageUp, Palette, Repeat2, Route, Sparkles, Trash2, UserRoundX } from 'lucide-react';
import { useState } from 'react';
import { StubButton } from '../stubs/ui.tsx';
import { useApp } from '../services.tsx';
import { ColorField } from './controls.tsx';
import { useEditor } from './context.tsx';
import { LayerMotionMenu } from './layer-motion.tsx';

const ALIGN = { left: { next: 'center', name: 'left', icon: AlignLeft }, center: { next: 'right', name: 'centre', icon: AlignCenter }, right: { next: 'left', name: 'right', icon: AlignRight } } as const;
export const LAYOUTS: Record<AvatarLayout['mode'], { name: string; start: Pick<AvatarLayout, 'x' | 'y' | 'scale'> }> = {
  full: { name: 'Full', start: { x: 0.5, y: 0.5, scale: 1 } }, circle: { name: 'Circle', start: { x: 0.8, y: 0.7, scale: 1 } }, closeup: { name: 'Closeup', start: { x: 0.5, y: 0.5, scale: 1 } },
};

const sameLayer = (a: SceneElement, b: SceneElement) => JSON.stringify({ ...a, id: '' }) === JSON.stringify({ ...b, id: '' });

export function ElementToolbar({ element: e }: { element: SceneElement }) {
  const { state, scene, project, openTool, setTiming } = useEditor(); const { toast } = useApp(); const { elements } = scene; const index = elements.findIndex((x) => x.id === e.id);
  const set = (patch: Partial<SceneElement>, key: string) => state.updateElement(scene.id, e.id, patch, { key: `${key}:${e.id}` });
  const asBackground = (assetId: string) => state.updateScene(scene.id, (s) => ({ ...s, background: { kind: 'image', assetId }, elements: s.elements.filter((x) => x.id !== e.id) }));
  const toAll = () => {
    const additions = new Map<string, SceneElement>();
    for (const target of project.scenes) {
      if (target.id === scene.id) continue;
      const layer = layerForScript(e, scene.script, target.script);
      if (!target.elements.some((x) => sameLayer(x, layer))) additions.set(target.id, layer);
    }
    if (!additions.size) { toast('Every scene already has this layer.'); return; }
    state.update((p) => ({ ...p, scenes: p.scenes.map((s) => {
      const layer = additions.get(s.id);
      return layer ? { ...s, elements: [...s.elements, { ...layer, id: crypto.randomUUID() }] } : s;
    }) }));
    toast(`Added to ${additions.size === 1 ? '1 more scene' : `${additions.size} more scenes`}. Use undo to go back.`);
  };
  const all = project.scenes.length > 1 ? <button type="button" className="ed-act" onClick={toAll}><CopyPlus size={14} />Apply to all</button> : null;
  return <div className="ed-toolbar" role="toolbar" aria-label={`${e.name} options`}>
    {e.type === 'image' ? <><button type="button" className="ed-act" onClick={() => openTool('media')}><Repeat2 size={14} />Replace</button>{all}<button type="button" className="ed-act" onClick={() => asBackground(e.assetId)}><ImageUp size={14} />Set as background</button><StubButton stub="studio-ai-edit" className="ed-act"><Sparkles size={14} aria-hidden="true" />AI edit</StubButton></>
      : <ColorField compact label={e.type === 'text' ? 'Text colour' : 'Shape colour'} value={e.color} onChange={(color) => set({ color }, 'color')} />}
    {e.type === 'text' ? <TextTools element={e} set={set} /> : null}{e.type === 'image' ? null : all}<LayerMotionMenu layer={e} />
    <Popover menu label={`More for ${e.name}`} className="ed-act" trigger={<Ellipsis size={16} />} width={200}>{(close) => { const then = (job: () => void) => () => { close(); job(); }; return <>
      <MenuItem icon={<Clock size={15} />} onClick={then(setTiming)}>Set when it shows</MenuItem>
      <MenuItem icon={<Copy size={15} />} onClick={then(() => state.addElements(scene.id, [{ ...e, id: crypto.randomUUID(), x: e.x + 0.02, y: e.y + 0.02 }]))}>Duplicate</MenuItem>
      <MenuItem icon={<ArrowUp size={15} />} disabled={index === elements.length - 1} onClick={then(() => state.moveElement(scene.id, e.id, index + 1))}>Bring forward</MenuItem>
      <MenuItem icon={<ArrowDown size={15} />} disabled={index === 0} onClick={then(() => state.moveElement(scene.id, e.id, index - 1))}>Send back</MenuItem>
      <MenuItem icon={<EyeOff size={15} />} onClick={then(() => { state.updateElement(scene.id, e.id, { hidden: true }); openTool('layers'); })}>Hide</MenuItem>
      <MenuItem icon={<Trash2 size={15} />} danger onClick={then(() => state.removeElement(scene.id, e.id))}>Delete</MenuItem>
    </>; }}</Popover>
  </div>;
}

function TextTools({ element: e, set }: { element: TextElement; set: (patch: Partial<TextElement>, key: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null); const align = ALIGN[e.align]; const Icon = align.icon;
  const size = (value: string) => { const n = Math.round(Number(value)); if (n >= 10) set({ size: Math.min(300, n) }, 'size'); };
  return <>
    <label className="ed-act"><span className="sr-only">Text weight</span><select id="text-weight" value={e.weight} onChange={(ev) => set({ weight: Number(ev.target.value) as TextElement['weight'] }, 'weight')}><option value={400}>Regular</option><option value={600}>Bold</option><option value={800}>Heavy</option></select></label>
    <label className="ed-act"><span className="sr-only">Text size</span><input id="text-size" type="number" data-doc min={10} max={300} value={draft ?? e.size} onChange={(ev) => { setDraft(ev.target.value); size(ev.target.value); }} onBlur={() => setDraft(null)} /></label>
    <button type="button" className="ed-act" aria-label={`Text is aligned ${align.name}. Change it`} title={`Aligned ${align.name}`} onClick={() => set({ align: align.next }, 'align')}><Icon size={15} /></button>
  </>;
}

export function AvatarToolbar() {
  const { state, scene, openTool } = useEditor(); const { layout } = scene;
  return <div className="ed-toolbar" role="toolbar" aria-label="Avatar options">
    <button type="button" className="ed-act" onClick={() => openTool('avatar', 'replace')}><Repeat2 size={14} />Replace</button>
    <label className="ed-act"><Image size={14} aria-hidden="true" /><span className="sr-only">Avatar layout</span><select id="avatar-layout" value={layout.mode} onChange={(e) => { const mode = e.target.value as AvatarLayout['mode']; state.updateScene(scene.id, { layout: { ...layout, mode, ...LAYOUTS[mode].start } }); }}>
      {Object.entries(LAYOUTS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <button type="button" className="ed-act" onClick={() => { openTool('avatar'); setTimeout(() => document.getElementById('ed-background')?.scrollIntoView({ block: 'start' }), 60); }}><Palette size={14} />Background</button>
    <StubButton stub="studio-remove-background" className="ed-act"><UserRoundX size={14} aria-hidden="true" />Remove background</StubButton><StubButton stub="studio-avatar-motion" className="ed-act" aria-label="Animate the avatar"><Route size={15} aria-hidden="true" /></StubButton>
  </div>;
}
