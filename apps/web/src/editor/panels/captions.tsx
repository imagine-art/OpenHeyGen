import type { CaptionSettings } from '@openheygen/contracts';
import { CAPTION_STYLES, scriptTrack } from '@openheygen/studio-core';
import { Slider } from '@openheygen/ui-theme';
import type { CSSProperties } from 'react';
import { AiLabelSwitch, percent } from '../controls.tsx';
import { useEditor } from '../context.tsx';
import { CaptionReview } from './caption-review.tsx';
import { CaptionTimingEditor } from './caption-timing.tsx';

/** Lights up word by word, the way captions follow the voice. */
const SAMPLE = [['Say', 'it', 'in'], ['your', 'words']];
export default function CaptionsPanel() {
  const { state, project, live, scene } = useEditor(); const { captions } = project;
  const estimated = live.scenes.some(s => s.script && ['estimated','mixed'].includes(scriptTrack(s).source));
  const set = (patch: Partial<CaptionSettings>, key?: string) => state.update((p) => ({ ...p, captions: { ...p.captions, ...patch } }), key ? { key } : {});
  return <>
    <label className="ed-switch"><span><b>Show captions</b><span className="small muted">On every scene, from the script</span></span><input type="checkbox" role="switch" checked={captions.enabled} onChange={(e) => set({ enabled: e.target.checked })} /></label>
    <div className="ed-capstyles" role="group" aria-label="Caption style">{CAPTION_STYLES.map((s) => <button key={s.id} type="button" className="ed-capstyle" aria-label={`${s.name} captions`} title={s.name} aria-pressed={captions.enabled && s.id === captions.styleId} onClick={() => set({ styleId: s.id, enabled: true })}>
      <b style={{ '--word': s.highlight, color: s.color, background: s.background ?? undefined, fontWeight: s.weight, textTransform: s.uppercase ? 'uppercase' : undefined, WebkitTextStroke: s.outline ? '3px #000' : undefined, paintOrder: 'stroke fill' } as CSSProperties}>{SAMPLE.map((line, i) => <span key={i}>{line.map((w) => <i key={w}>{w} </i>)}</span>)}</b></button>)}</div>
    {captions.enabled && <>
      <Slider label="Height on screen" min={0.05} max={0.95} step={0.01} value={captions.y} format={(v) => `${percent(v)} down`} onChange={(y) => set({ y }, 'caption-y')} />
      <Slider label="Subtitle size" min={.6} max={1.8} step={.05} value={captions.scale ?? 1} format={percent} onChange={scale=>set({scale},'caption-scale')}/>
      <Slider label="Safe margin" min={.05} max={.2} step={.01} value={captions.margin ?? .05} format={percent} onChange={margin=>set({margin},'caption-margin')}/>
      <label className="ed-switch"><span><b>Burn into video</b><span className="small muted">Keep captions visible in the exported picture</span></span>
        <input type="checkbox" role="switch" aria-label="Burn into video" checked={captions.burnIn!==false} onChange={e=>set({burnIn:e.target.checked})}/>
      </label>
    </>}
    <p className="small muted">{estimated && 'Some word times are estimated. '}Download SRT or WebVTT from the project menu even when captions are hidden.</p>
    {scene.audioAssetId && <CaptionTimingEditor key={scene.id + ':' + scene.audioAssetId} scene={scene} />}
    <CaptionReview />
    <AiLabelSwitch />
  </>;
}
