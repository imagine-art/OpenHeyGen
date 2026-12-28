/** The canvas. Pixels come from drawFrame. Selection is a transparent layer on top. */
import { FRAME_SIZE, type SceneElement, type TextElement } from '@openheygen/contracts';
import { avatarBox, drawFrame, FRAME_FONT_FAMILY, layerRest, visibleLayers } from '@openheygen/studio-core';
import { MenuItem, Popover } from '@openheygen/ui-theme';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useEditor, usePlayer } from './context.tsx';
import { clamp, fit, HANDLES, move, resize, type Box, type Handle } from './geometry.ts';
import { percent } from './controls.tsx';
import { AVATAR } from './state.ts';
import { AvatarToolbar, ElementToolbar } from './toolbar.tsx';

const MIN_ZOOM = 0.25; const MAX_ZOOM = 2; const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2];
const SNAP_PX = 7; const DRAG_PX = 3;
interface Item { id: string; name: string; box: Box; element: SceneElement | null }

/** Pictures and the avatar keep their shape, so they get corners only. On a thin box, eight handles would hide the text. */
function handlesFor({ element, box }: Item, height: number): Handle[] {
  if (!element || element.type === 'image') return HANDLES.filter((h) => h.length === 2);
  return box.h * height < 40 ? ['w', 'e', 'se'] : HANDLES;
}

export function Stage() {
  const ed = useEditor(); const { state, player, live, scene, sceneIndex, images, project, timeline } = ed;
  const frame = FRAME_SIZE[project.aspect];
  const area = useRef<HTMLDivElement>(null); const canvas = useRef<HTMLCanvasElement>(null);
  const [fitted, setFitted] = useState({ width: 0, height: 0 }); const [zoom, setZoom] = useState<number | null>(null); const centre = useRef({ x: 0.5, y: 0.5 });
  const size = zoom === null ? fitted : { width: Math.round(frame.width * zoom), height: Math.round(frame.height * zoom) }; const shown = size.width / frame.width;
  const [editing, setEditing] = useState<string | null>(null);
  const [guides, setGuides] = useState({ x: false, y: false });
  const playing = usePlayer(player, (s) => s.playing || s.loading);
  // While playing, the preview paints and the time here stays put, so this does not render on every frame.
  const time = usePlayer(player, (s) => (s.playing ? -1 : s.time));

  useLayoutEffect(() => {
    const el = area.current; if (!el) return;
    // The outer size, so scroll bars that come and go do not change it.
    const measure = () => { const s = getComputedStyle(el); const px = (v: string) => parseFloat(v) || 0; setFitted(fit(frame.width / frame.height, el.offsetWidth - px(s.paddingLeft) - px(s.paddingRight), el.offsetHeight - px(s.paddingTop) - px(s.paddingBottom))); };
    measure(); const watch = new ResizeObserver(measure); watch.observe(el); return () => watch.disconnect();
  }, [frame.width, frame.height]);
  // Zooming keeps the same point in the middle.
  useLayoutEffect(() => {
    const el = area.current; if (!el) return; if (zoom === null) centre.current = { x: 0.5, y: 0.5 };
    const { x, y } = centre.current; el.scrollLeft = x * el.scrollWidth - el.clientWidth / 2; el.scrollTop = y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom, size.width]);
  const step = (by: 1 | -1) => { const now = Math.round(shown * 100); setZoom(clamp(by > 0 ? Math.floor(now / 10) * 10 + 10 : Math.ceil(now / 10) * 10 - 10, MIN_ZOOM * 100, MAX_ZOOM * 100) / 100); };
  useEffect(() => { player.canvas = canvas.current; return () => { player.canvas = null; }; }, [player]);
  useEffect(() => { setEditing((id) => (id === ed.snap.elementId ? id : null)); }, [ed.snap.elementId]);

  // Text being typed is shown by the box on top, so it is left out of the picture.
  const drawn = useMemo(() => (editing ? { ...live, scenes: live.scenes.map((s) => (s.id === scene.id ? { ...s, elements: s.elements.map((e) => (e.id === editing ? { ...e, hidden: true } : e)) } : s)) } : live), [live, editing, scene.id]);
  // The last picture may lack the text that was being edited, so paint again after editing even if nothing changed.
  const partial = useRef(false);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (time < 0) { partial.current = false; return; }
    const paint = editing !== null || partial.current || !player.paints(live); partial.current = editing !== null;
    if (ctx && paint) drawFrame(ctx, drawn, sceneIndex, time, images);
  }, [drawn, live, sceneIndex, time, images, player, editing, project.aspect]);

  const length = (timeline.sceneStarts[sceneIndex + 1] ?? timeline.duration) - (timeline.sceneStarts[sceneIndex] ?? 0);
  const preview = live.scenes[sceneIndex]!;
  const rest = ed.element && layerRest(preview, ed.element);
  // Selecting a layer that is not on screen, or is still moving, goes to where it is in its place.
  useEffect(() => {
    if (!rest || ed.element?.hidden || playing) return;
    const now = Math.max(0, time);
    if (now < rest.from || (now >= rest.to && rest.to < length)) player.seek(rest.from + 0.001);
  }, [ed.element?.id, rest?.from, rest?.to]);

  const items = useMemo<Item[]>(() => {
    const a = avatarBox(scene.layout, frame);
    return [...(scene.avatarId ? [{ id: AVATAR, name: 'Avatar', element: null, box: { x: a.x / frame.width, y: a.y / frame.height, w: a.width / frame.width, h: a.height / frame.height } }] : []),
      ...visibleLayers(preview, Math.max(0, time)).map((e) => ({ id: e.id, name: e.name, element: e, box: { x: e.x, y: e.y, w: e.w, h: e.h } }))];
  }, [scene, frame, preview, time]);

  // item and scene are the ones from the start of a drag, so scaling does not build on itself.
  const place = (item: Item, box: Box, key?: string) => {
    const options = key ? { key, hold: true } : { key: `nudge:${item.id}` };
    if (item.element) { state.updateElement(scene.id, item.id, box, options); return; }
    state.updateScene(scene.id, (s) => ({ ...s, layout: { ...s.layout, x: box.x + box.w / 2, y: box.y + box.h / 2, scale: scene.layout.scale * (box.w / item.box.w) } }), options);
  };
  const drag = (event: PointerEvent<HTMLElement>, item: Item, handle?: Handle) => {
    if (event.button !== 0 || editing === item.id) return;
    event.stopPropagation();
    const wasSelected = ed.snap.elementId === item.id;
    state.select(scene.id, item.id);
    // A full-frame avatar covers everything, so the first press only selects it.
    if (!item.element && !wasSelected) return;
    const target = event.currentTarget; const { pointerId, clientX, clientY } = event; const key = `drag:${crypto.randomUUID()}`; let started = false;
    target.setPointerCapture(pointerId);
    const onMove = (e: globalThis.PointerEvent) => {
      const px = e.clientX - clientX; const py = e.clientY - clientY;
      if (!started && Math.hypot(px, py) < DRAG_PX) return;
      started = true;
      const dx = px / size.width; const dy = py / size.height;
      if (handle) { place(item, resize(item.box, handle, dx, dy, item.element?.type === 'image' || !item.element || e.shiftKey), key); return; }
      const free = e.altKey ? 0 : SNAP_PX;
      const moved = move(item.box, dx, dy, free / size.width, free / size.height);
      setGuides({ x: moved.guideX, y: moved.guideY }); place(item, moved.box, key);
    };
    const stop = () => { setGuides({ x: false, y: false }); target.removeEventListener('pointermove', onMove); target.removeEventListener('pointerup', stop); target.removeEventListener('pointercancel', stop); };
    target.addEventListener('pointermove', onMove); target.addEventListener('pointerup', stop); target.addEventListener('pointercancel', stop);
  };
  const keys = (e: KeyboardEvent<HTMLElement>, item: Item) => {
    if (e.target !== e.currentTarget) return;
    const step = e.shiftKey ? 0.05 : 0.01; const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
    if (by) { e.preventDefault(); place(item, e.altKey ? resize(item.box, 'se', by[0], by[1], !item.element) : move(item.box, by[0], by[1]).box); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && item.element) { e.preventDefault(); state.removeElement(scene.id, item.id); }
    else if (e.key === 'Enter') { e.preventDefault(); if (item.element?.type === 'text') setEditing(item.id); else if (!item.element) ed.openTool('avatar'); }
    else if (e.key === 'Escape') state.select(scene.id);
  };
  const selected = items.find((i) => i.id === ed.snap.elementId);

  const dimensions = selected?.element && editing !== selected.id
    ? Math.round(selected.box.w * frame.width) + ' x ' + Math.round(selected.box.h * frame.height)
    : null;
  return <div className="ed-stage" onPointerDown={() => state.select(scene.id)}>
    <div className="ed-toolbar-row" onPointerDown={(e) => e.stopPropagation()}>{playing ? null : ed.element ? <ElementToolbar key={ed.element.id} element={ed.element} /> : selected && !selected.element ? <AvatarToolbar /> : null}</div>
    <div ref={area} className="ed-area" onScroll={(e) => { const el = e.currentTarget; centre.current = { x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth, y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight }; }}>
      <div className="ed-frame" style={{ width: size.width, height: size.height }}>
        <canvas ref={canvas} width={frame.width} height={frame.height} role="img" aria-label={`Scene ${sceneIndex + 1}`} />
        {playing ? null : <div className="ed-overlay">
          {items.map((item) => <div key={item.id} role="button" tabIndex={0} aria-pressed={item === selected} aria-describedby="ed-canvas-help"
            aria-label={(item.element?.type === 'text' ? `Text: ${item.element.text || 'empty'}` : item.name) + (item === selected && dimensions ? ', ' + dimensions : '')} className={`ed-box ${item === selected ? 'on' : ''}`}
            style={{ left: `${item.box.x * 100}%`, top: `${item.box.y * 100}%`, width: `${item.box.w * 100}%`, height: `${item.box.h * 100}%` }}
            onPointerDown={(e) => drag(e, item)} onFocus={(e) => { if (e.target === e.currentTarget) state.select(scene.id, item.id); }} onKeyDown={(e) => keys(e, item)}
            onDoubleClick={() => { if (item.element?.type === 'text') setEditing(item.id); else if (!item.element) ed.openTool('avatar'); }}>
            {editing === item.id && item.element?.type === 'text' ? <InlineText element={item.element} scale={size.width / frame.width} onDone={() => setEditing(null)} />
              : item === selected ? handlesFor(item, size.height).map((h) => <i key={h} className={`ed-handle ${h}`} onPointerDown={(e) => drag(e, item, h)} />) : null}
          </div>)}
          {guides.x ? <i className="ed-guide x" /> : null}{guides.y ? <i className="ed-guide y" /> : null}
        </div>}
      </div>
    </div>
    {!playing && dimensions ? <span className="ed-size" aria-hidden="true">{dimensions}</span> : null}
    <div className="ed-zoom" role="group" aria-label="Zoom" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Zoom out" title="Zoom out" disabled={shown <= MIN_ZOOM + 0.001} onClick={() => step(-1)}><Minus size={14} /></button>
      <Popover menu label={`Zoom, ${percent(shown)}`} className="ed-zoom-now" width={130} trigger={percent(shown)}>{(close) => <>
        <MenuItem checked={zoom === null} onClick={() => { setZoom(null); close(); }}>Fit</MenuItem>{ZOOMS.map((z) => <MenuItem key={z} checked={zoom === z} onClick={() => { setZoom(z); close(); }}>{percent(z)}</MenuItem>)}</>}</Popover>
      <button type="button" aria-label="Zoom in" title="Zoom in" disabled={shown >= MAX_ZOOM - 0.001} onClick={() => step(1)}><Plus size={14} /></button>
      <button type="button" aria-label="Fit the canvas" title="Fit the canvas" disabled={zoom === null} onClick={() => setZoom(null)}><Maximize2 size={12} /></button>
    </div>
    <p id="ed-canvas-help" className="sr-only">Arrow keys move it, with Shift for bigger steps and Alt to resize. Enter edits, Delete removes.</p>
  </div>;
}

function InlineText({ element, scale, onDone }: { element: TextElement; scale: number; onDone: () => void }) {
  const { state, scene } = useEditor(); const before = useRef(element.text);
  const pad = element.background ? element.size * 0.35 * scale : 0;
  return <textarea className="ed-inline" data-doc aria-label="Edit text" autoFocus value={element.text} onFocus={(e) => e.target.select()} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
    style={{ color: element.color, background: element.background, fontSize: element.size * scale, fontWeight: element.weight, textAlign: element.align, fontFamily: FRAME_FONT_FAMILY, padding: pad }}
    onChange={(e) => state.updateElement(scene.id, element.id, { text: e.target.value }, { key: `text:${element.id}` })} onBlur={onDone}
    onKeyDown={(e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') return;
      e.stopPropagation();
      if (e.key === 'Escape') { state.updateElement(scene.id, element.id, { text: before.current }, { key: `text:${element.id}` }); onDone(); }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onDone();
    }} />;
}
