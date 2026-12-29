import { captionSpan } from '@openheygen/studio-core';
import { Smartphone } from 'lucide-react';
import { useEditor } from './context.tsx';
import { MenuItem, Popover } from './menu.tsx';
import { captionCovered, coveredBy, SAFE_ZONES, type SafeZone } from './safe-zones.ts';

export function SafeZonePicker({ zone, onPick }: { zone: SafeZone | null; onPick: (zone: SafeZone | null) => void }) {
  return <Popover menu label={zone ? `Safe zone, ${zone.name}` : 'Safe zone, off'} title="Show what a phone app covers. It is not exported." className="ed-zoom-now" width={130}
    trigger={zone ? zone.name : <Smartphone size={14} />}>{(close) => [null, ...SAFE_ZONES].map((z) => <MenuItem key={z?.id ?? 'off'} checked={z === zone} onClick={() => { onPick(z); close(); }}>{z?.name ?? 'Off'}</MenuItem>)}</Popover>;
}

/** Drawn over the canvas, never on it, so it cannot end up in the video. */
export function SafeZoneOverlay({ zone }: { zone: SafeZone }) {
  const { scene, project } = useEditor();
  const paint = document.createElement('canvas').getContext('2d');
  const captions = paint && captionSpan(paint, project, scene);
  const covered = [
    ...coveredBy(zone, scene.elements),
    ...(captions && captionCovered(zone, captions) ? ['Captions'] : []),
  ];
  const shade = (top: number, right: number, bottom: number, left: number) =>
    <i style={{ position: 'absolute', top: `${top * 100}%`, right: `${right * 100}%`, bottom: `${bottom * 100}%`, left: `${left * 100}%`, background: 'rgba(214, 48, 49, 0.28)' }} />;
  return <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
    {shade(0, 0, 1 - zone.top, 0)}{shade(1 - zone.bottom, 0, 0, 0)}
    {shade(zone.top, 1 - zone.left, zone.bottom, 0)}{shade(zone.top, 0, zone.bottom, 1 - zone.right)}
    <p role="status" className="small" style={{ position: 'absolute', top: 4, left: 4, right: 4, margin: 0, padding: '2px 6px', borderRadius: 6, background: 'rgba(0,0,0,0.7)', color: '#fff', textAlign: 'center' }}>
      {covered.length ? `Covered in ${zone.name}: ${covered.join(', ')}` : `Nothing is covered in ${zone.name}`}</p>
  </div>;
}
