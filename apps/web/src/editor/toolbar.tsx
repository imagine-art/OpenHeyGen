import { FRAME_FONT_NAME, layerForScript, layerFont, layerTiming } from '@openheygen/studio-core';
/** The floating bar above the canvas, for whatever is selected. */
import type { LayerEffects, Animation, AvatarLayout, SceneElement, TextElement } from '@openheygen/contracts';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowRightLeft, ArrowUp, ChartColumn, CircleUserRound, Clock, Copy, CopyPlus, Ellipsis, EyeOff, ImageMinus, LogOut, PencilSparkles, Trash2, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Zigzag } from '../shell/icons.tsx';
import { AvatarLook } from '../pages/avatars/looks.tsx';
import { useApp, useAssetUrl, useCollection } from '../services.tsx';
import { ColorField, Dial } from './controls.tsx';
import { useEditor } from './context.tsx';
import { Trim } from './trim.tsx';
import { MenuItem, Popover } from './menu.tsx';

const ALIGN = { left: { next: 'center', name: 'left', icon: AlignLeft }, center: { next: 'right', name: 'center', icon: AlignCenter }, right: { next: 'left', name: 'right', icon: AlignRight } } as const;
export const LAYOUTS: Record<AvatarLayout['mode'], { name: string; start: Pick<AvatarLayout, 'x' | 'y' | 'scale'> }> = {
  full: { name: 'Original', start: { x: 0.5, y: 0.5, scale: 1 } }, circle: { name: 'Circle', start: { x: 0.8, y: 0.7, scale: 1 } }, closeup: { name: 'Close-up', start: { x: 0.5, y: 0.5, scale: 1 } },
};

const MOTIONS: Animation[] = ['none','fade','rise','slide','grow'];
function Motion() {
  const { state, scene, element, player, timeline, sceneIndex, live, openTool } = useEditor();
  const effects = element ?? scene.layout;
  const change = (patch: LayerEffects) => {
    if (patch.enter || patch.exit) {
      const length = (timeline.sceneStarts[sceneIndex + 1] ?? timeline.duration) - (timeline.sceneStarts[sceneIndex] ?? 0);
      const range = element && layerTiming(live.scenes[sceneIndex]!,element);
      player.seek(length * ((range?.from ?? 0) + (range?.to ?? 1)) / 2);
    }
    if (element) state.updateElement(scene.id, element.id, patch);
    else state.updateScene(scene.id, { layout: { ...scene.layout, ...patch } });
  };
  return <Popover label="Animate this layer" width={290} className="ed-act" trigger={<Zigzag size={14} aria-hidden="true" />}>{(close) =>
    <div className="ed-form"><h3>Animation</h3>
      {(['enter','exit'] as const).map((side) => <label key={side} className="field"><span>{side === 'enter' ? 'Entrance' : 'Exit'}</span>
        <select className="input" value={effects[side] ?? 'none'} onChange={(e) => change({ [side]: e.target.value })}>
          {MOTIONS.map((m) => <option key={m} value={m}>{m[0]!.toUpperCase() + m.slice(1)}</option>)}
        </select></label>)}
      <Dial label="Duration" min={100} max={2000} step={100} unit="ms" value={effects.transitionMs ?? 400} onChange={(transitionMs) => change({ transitionMs })} />
      <Dial label="Opacity" max={100} unit="%" value={100 * (effects.opacity ?? 1)} onChange={(opacity) => change({ opacity: opacity / 100 })} />
      <label className="ed-switchrow">Pan &amp; Zoom<input type="checkbox" checked={!!effects.zoom} onChange={(e) => change({ zoom: e.target.checked })} /></label>
      <button type="button" className="btn" onClick={()=>{close();openTool('ai','keyframes');}}>Edit keyframes</button>
      <button type="button" className="btn btn-primary" onClick={() => { close(); player.pause(); player.seek(0); player.toggle(); }}>Preview from scene start</button>
    </div>}</Popover>;
}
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
  const single = project.scenes.length < 2;
  const all = <button type="button" className="ed-act" aria-disabled={single} onClick={() => (single ? toast('This video has only one scene.') : toAll())}><CopyPlus size={14} />Apply to all</button>;
  return <div className="ed-toolbar" role="toolbar" aria-label={`${e.name} options`}>
    {e.type === 'image' ? <><button type="button" className="ed-act" onClick={() => openTool('media')}><ArrowRightLeft size={14} />{e.clipAssetId ? 'Trim clip' : 'Replace'}</button>{e.clipAssetId && e.video && <Trim layer={e} video={e.video}/>}{all}{!e.clipAssetId && <><button type="button" className="ed-act" onClick={() => asBackground(e.assetId)}><LogOut size={14} />Set as BG</button><button type="button" onClick={() => openTool('ai','edit')} className="ed-act"><PencilSparkles size={14} aria-hidden="true" />AI Edit</button><button type="button" className="ed-act" onClick={() => openTool('ai','remove')}>Remove background</button></>}</>
      : e.type === 'chart' ? <button type="button" className="ed-act" onClick={() => openTool('elements')}><ChartColumn size={14} aria-hidden="true" />Edit chart</button>
      : <ColorField compact label={e.type === 'text' ? 'Text color' : 'Shape color'} value={e.color} onChange={(color) => set({ color }, 'color')} />}
    {e.type === 'text' ? <TextTools element={e} set={set} /> : null}{e.type === 'image' ? null : all}<Motion />
    <Popover menu label={`More for ${e.name}`} className="ed-act" trigger={<Ellipsis size={16} />} width={200}>{(close) => { const then = (job: () => void) => () => { close(); job(); }; return <>
      <MenuItem icon={<Copy size={15} />} onClick={then(()=>state.copy(scene.id,e.id))}>Copy layer</MenuItem>
      {state.getSnapshot().clipKind==='layer' && <MenuItem icon={<Copy size={15} />} onClick={then(()=>state.paste(scene.id))}>Paste layer</MenuItem>}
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
  const { project } = useEditor();
  const kits = useCollection('brandKits');
  const brand = project.brandSnapshot ?? kits?.find(kit => kit.id === project.brandKitId);
  const fonts: [NonNullable<TextElement['font']>, string][] = [
    ['Auto','Automatic'], ['Studio',FRAME_FONT_NAME], ['Serif','Serif'], ['Mono','Monospace'],
  ];
  for (const role of ['Title', 'Body', 'Label'] as const) {
    const face = brand?.fonts?.[role];
    if (face || e.font === role) fonts.push([role, role + ' · ' + (face?.name ?? 'Fallback')]);
  }
  const [draft, setDraft] = useState<string | null>(null); const align = ALIGN[e.align]; const Icon = align.icon;
  const size = (value: string) => { const n = Math.round(Number(value)); if (n >= 10) set({ size: Math.min(300, n) }, 'size'); };
  return <>
    <Popover label="Preview fonts" width={258} className="ed-act" trigger={<span style={{fontFamily:layerFont(project.brandSnapshot?.id ?? project.brandKitId,e)}}>Aa</span>}>
      {close => <div className="ed-fonts">{fonts.map(([font, label]) => <button key={font} type="button" aria-label={label}
        aria-pressed={(e.font ?? 'Auto')===font} onClick={()=>{set({font},'font');close();}}>
        <span>{label}</span><strong dir="auto" style={{fontFamily:layerFont(project.brandSnapshot?.id ?? project.brandKitId,{...e,font}),fontWeight:e.weight}}>{e.text.trim() || 'Your text'}</strong>
      </button>)}</div>}
    </Popover>
    <label className="ed-act"><span className="sr-only">Text weight</span><select value={e.weight} onChange={(ev) => set({ weight: Number(ev.target.value) as TextElement['weight'] }, 'weight')}><option value={400}>Regular</option><option value={600}>Bold</option><option value={800}>Heavy</option></select></label>
    <label className="ed-act"><span className="sr-only">Text size</span><input type="number" data-doc min={10} max={300} value={draft ?? e.size} onChange={(ev) => { setDraft(ev.target.value); size(ev.target.value); }} onBlur={() => setDraft(null)} /></label>
    <button type="button" className="ed-act" aria-label={`Text is aligned ${align.name}. Change it`} title={`Aligned ${align.name}`} onClick={() => set({ align: align.next }, 'align')}><Icon size={15} /></button>
  </>;
}

export function AvatarToolbar() {
  const { state, scene, avatars, openTool } = useEditor(); const [look,setLook]=useState(false); const avatar=avatars.find(a=>a.id===scene.avatarId); const photo = useAssetUrl(avatars.find((a) => a.id === scene.avatarId)?.photoAssetId);
  return <div className="ed-toolbar" role="toolbar" aria-label="Avatar options">
    <button type="button" className="ed-act" onClick={() => openTool('avatar', 'replace')}><CircleUserRound size={14} aria-hidden="true" />Change avatar</button>
    <button type="button" onClick={()=>avatar?setLook(true):openTool('avatar','replace')} className="ed-act">{photo ? <img src={photo} alt="" /> : <i><UserRound size={12} aria-hidden="true" /></i>}Change look</button>{look&&avatar&&<AvatarLook avatar={avatar} close={()=>setLook(false)} onSaved={a=>state.updateScene(scene.id,{avatarId:a.id})}/>}
    <button type="button" onClick={() => openTool('ai','remove')} className="ed-act"><ImageMinus size={14} aria-hidden="true" />Remove background</button><Motion />
  </div>;
}
