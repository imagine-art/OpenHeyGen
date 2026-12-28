/** How the selected layer appears and disappears. */
import { MOTION_SECONDS, type LayerMotion, type LayerMove, type SceneElement } from '@openheygen/contracts';
import { layerTiming, scriptTrack } from '@openheygen/studio-core';
import { Button, Popover, Slider } from '@openheygen/ui-theme';
import { Play, Route } from 'lucide-react';
import { useEditor } from './context.tsx';

type Edge = keyof LayerMotion;
const TEXT = {
  in: { title: 'Appears', none: 'At once', grow: 'Grow', side: 'Comes from' },
  out: { title: 'Disappears', none: 'At once', grow: 'Shrink', side: 'Leaves to' },
} as const;
const seconds = (v: number) => `${v.toFixed(1)} s`;

export function LayerMotionMenu({ layer }: { layer: SceneElement }) {
  const { state, scene, live, sceneIndex, player } = useEditor(); const { motion } = layer;
  const update = (edge: Edge, move: LayerMove | undefined, key?: string) => {
    const { [edge]: _old, ...rest } = motion ?? {}; const next: LayerMotion = move ? { ...rest, [edge]: move } : rest;
    state.updateElement(scene.id, layer.id, { motion: next.in || next.out ? next : undefined }, key ? { key: `${key}:${layer.id}` } : undefined);
  };
  const play = () => {
    const shown = live.scenes[sceneIndex]!;
    player.seek(Math.max(0, layerTiming(shown, layer).from * scriptTrack(shown).duration - 0.3)); player.toggle();
  };
  const fields = (edge: Edge) => {
    const move = motion?.[edge]; const text = TEXT[edge];
    return <fieldset className="ed-motion"><legend>{text.title}</legend>
      <select id={`motion-${edge}`} className="input" aria-label={`${text.title}: effect`} value={move?.effect ?? ''} onChange={(e) => {
        const effect = e.target.value as LayerMove['effect'] | ''; const time = move?.seconds ?? MOTION_SECONDS.start;
        update(edge, !effect ? undefined : effect === 'slide' ? { effect, side: 'left', seconds: time } : { effect, seconds: time });
      }}><option value="">{text.none}</option><option value="fade">Fade</option><option value="slide">Slide</option><option value="grow">{text.grow}</option></select>
      {move?.effect === 'slide' ? <select id={`motion-${edge}-side`} className="input" aria-label={`${text.title}: ${text.side.toLowerCase()}`} value={move.side} onChange={(e) => update(edge, { ...move, side: e.target.value as typeof move.side })}>
        {(['left', 'right', 'top', 'bottom'] as const).map((side) => <option key={side} value={side}>{text.side} the {side}</option>)}</select> : null}
      {move ? <Slider label={`${text.title}: time`} min={MOTION_SECONDS.min} max={MOTION_SECONDS.max} step={0.1} value={move.seconds} format={seconds} onChange={(v) => update(edge, { ...move, seconds: v }, `motion-${edge}`)} /> : null}
    </fieldset>;
  };
  return <Popover label="Animate this layer" className={`ed-act ${motion ? 'on' : ''}`} width={250} trigger={<Route size={15} aria-hidden="true" />}>{(close) => <div className="ed-form">
    {fields('in')}{fields('out')}
    {motion ? <Button block onClick={() => { close(); play(); }}><Play size={14} />Play it</Button> : null}
  </div>}</Popover>;
}
