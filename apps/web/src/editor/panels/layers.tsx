import type { SceneElement } from '@openheygen/contracts';
import { Button, IconButton } from '@openheygen/ui-theme';
import { ArrowDown, ArrowUp, ChartColumn, CircleUserRound, Eye, EyeOff, GripVertical, Image, Shapes, Trash2, Type, Wallpaper } from 'lucide-react';
import { useRef, useState, type PointerEvent } from 'react';
import { useAssetUrl } from '../../services.tsx';
import { useEditor } from '../context.tsx';
import { LayerTiming } from '../layer-timing.tsx';
import { AVATAR } from '../state.ts';

const ICONS = { text: Type, shape: Shapes, image: Image, chart: ChartColumn } as const;
export default function LayersPanel() {
  const { state, snap, scene, sceneIndex, element, avatars, openTool } = useEditor(); const { elements, background: bg } = scene; const list = useRef<HTMLOListElement>(null);
  const [drop, setDrop] = useState<{ id: string; at: number } | null>(null);
  const avatar = avatars.find((a) => a.id === scene.avatarId); const photo = useAssetUrl(avatar?.photoAssetId); const picture = useAssetUrl(bg.kind === 'image' ? bg.assetId : null);
  /** Moves the row only when it is let go, so the rows stay still under the finger and one undo takes it back. */
  const drag = (event: PointerEvent<HTMLElement>, id: string) => {
    if (event.button !== 0) return;
    const grip = event.currentTarget; grip.setPointerCapture(event.pointerId); let at: number | null = null;
    const onMove = (e: globalThis.PointerEvent) => {
      const rows = [...list.current?.querySelectorAll<HTMLElement>('[data-layer]') ?? []]; const from = elements.findIndex((x) => x.id === id);
      const row = rows.find((r) => e.clientY < r.getBoundingClientRect().bottom) ?? rows.at(-1); const to = Number(row?.dataset.layer);
      at = to === from ? null : to; setDrop(at === null ? null : { id, at });
    };
    const stop = (e: globalThis.PointerEvent) => {
      grip.removeEventListener('pointermove', onMove); grip.removeEventListener('pointerup', stop); grip.removeEventListener('pointercancel', stop);
      setDrop(null); if (at !== null && e.type === 'pointerup') state.moveElement(scene.id, id, at);
    };
    grip.addEventListener('pointermove', onMove); grip.addEventListener('pointerup', stop); grip.addEventListener('pointercancel', stop);
  };
  const from = drop ? elements.findIndex((e) => e.id === drop.id) : -1;
  return <><ol ref={list} className="ed-layers">
    {elements.map((e, i) => <Layer key={e.id} element={e} index={i} open={e.id === element?.id} mark={drop?.at === i ? (i > from ? 'above' : 'below') : ''} onGrab={(event) => drag(event, e.id)} />).reverse()}
    {scene.avatarId ? <li className={snap.elementId === AVATAR ? 'on' : ''}><button type="button" className="ed-layer ed-layer-name" title="Select the avatar" onClick={() => state.select(scene.id, AVATAR)}><CircleUserRound size={15} /><span>{avatar?.name ?? 'Avatar'}</span>{photo ? <img src={photo} alt="" /> : null}</button></li> : null}
    <li><button type="button" className="ed-layer ed-layer-name" title="Change the background" onClick={() => openTool('avatar', 'background')}><Wallpaper size={15} /><span>Background</span>{picture ? <img src={picture} alt="" /> : bg.kind === 'color' ? <i style={{ background: bg.color }} /> : null}</button></li>
  </ol>
    <p className="small muted">{elements.length ? 'The top row is in front. The avatar and background are always behind the others.' : `Scene ${sceneIndex + 1} has no text, shapes or pictures yet. Add some from Elements or Media.`}</p></>;
}
function Layer({ element: e, index, open, mark, onGrab }: { element: SceneElement; index: number; open: boolean; mark: string; onGrab: (event: PointerEvent<HTMLElement>) => void }) {
  const { state, scene } = useEditor(); const Icon = ICONS[e.type]; const picture = useAssetUrl(e.type === 'image' ? e.assetId : null); const count = scene.elements.length;
  const set = (patch: Partial<SceneElement>, key: string) => state.updateElement(scene.id, e.id, patch, { key: `${key}:${e.id}` });
  const select = () => state.select(scene.id, e.id); const grip = `ed-grip-${e.id}`;
  const shift = (by: 1 | -1) => { state.moveElement(scene.id, e.id, index + by); requestAnimationFrame(() => document.getElementById(grip)?.focus()); };
  return <li data-layer={index} className={`${open ? 'on' : ''} ${mark}`}>
    <button id={grip} type="button" className="ed-grip" aria-label={`Move ${e.name}. Use the up and down arrow keys`} title="Drag to change what is in front" disabled={count < 2} onPointerDown={onGrab}
      onKeyDown={(ev) => { if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); shift(ev.key === 'ArrowUp' ? 1 : -1); } }}><GripVertical size={14} /></button>
    <div className="ed-layer"><button type="button" className="ed-layer-name" aria-pressed={open} aria-label={`Select ${e.name}`} onClick={select}><Icon size={15} /><span>{e.name}</span>{picture ? <img src={picture} alt="" /> : e.type === 'shape' ? <i style={{ background: e.color }} /> : null}</button>
      <button type="button" className="ed-mini" aria-label={e.hidden ? `Show ${e.name}` : `Hide ${e.name}`} title={e.hidden ? 'Show' : 'Hide'} onClick={() => state.updateElement(scene.id, e.id, { hidden: !e.hidden })}>{e.hidden ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
    {open ? <div className="ed-layer-more">
      <label className="field"><span>Name</span><input className="input" data-doc aria-label="Layer name" maxLength={60} value={e.name} onChange={(ev) => set({ name: ev.target.value }, 'name')} onBlur={() => { if (!e.name.trim()) set({ name: 'Layer' }, 'name'); }} /></label>
      <LayerTiming layer={e} />
      <div className="ed-row"><IconButton outlined label={`Bring ${e.name} forward`} disabled={index === count - 1} onClick={() => shift(1)}><ArrowUp size={15} /></IconButton>
        <IconButton outlined label={`Send ${e.name} back`} disabled={index === 0} onClick={() => shift(-1)}><ArrowDown size={15} /></IconButton>
        <Button className="btn-danger ed-grow" onClick={() => state.removeElement(scene.id, e.id)}><Trash2 size={15} />Delete</Button></div></div> : null}
  </li>;
}
