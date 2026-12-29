/** The bottom card: playback and scenes in order. */
import { createScene, isSilentScene } from '@openheygen/studio-core';
import { Slider } from '@openheygen/ui-theme';
import { ChevronDown, GitBranch, Music2, Pause, Play, Plus, TriangleAlert, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MenuItem } from './menu.tsx';
import { PROBLEM_LABEL, useEditor, usePlayer } from './context.tsx';
import { percent } from './controls.tsx';
import { Thumb } from './frames.tsx';
import { stamp } from './geometry.ts';
import { Popover } from './menu.tsx';
import { SceneNavigator } from './scene-navigator.tsx';
import { PREVIEW_RATES } from './position.ts';
import type { EditorState } from './state.ts';

/** A new scene keeps the presenter and look of the one before it, but not its words or recording. */
export function addSceneAfter(state: EditorState, id: string): void {
  const previous = state.getSnapshot().project.scenes.find((s) => s.id === id)!;
  const { avatarId, voice, background, layout } = previous;
  state.addScene({ ...createScene(), avatarId, voice, background, layout, ...(isSilentScene(previous) && { silentDurationSec: previous.silentDurationSec }) }, id);
}

function PlayButton() {
  const { player, setView } = useEditor(); const active = usePlayer(player, (s) => s.playing || s.loading); const loading = usePlayer(player, (s) => s.loading);
  return <button type="button" className="ed-play" aria-label={active ? 'Pause' : 'Play preview'} title={active ? 'Pause (space)' : 'Play preview (space). Narration starts after generation. Clip audio and music can play now.'} aria-busy={loading}
    onClick={() => { if (!active) setView('canvas'); player.toggle(); }}>{active ? <Pause size={18} /> : <Play size={18} />}</button>;
}
function Time() {
  const { player, timeline, sceneIndex } = useEditor(); const sec = usePlayer(player, (s) => Math.floor(s.time + (timeline.sceneStarts[sceneIndex] ?? 0)));
  return <span className="ed-clocks"><b>{stamp(sec)}</b> / {stamp(timeline.duration)}</span>;
}

function Seek() {
  const { player, timeline, sceneIndex } = useEditor();
  const seconds = usePlayer(player, s => s.time + timeline.sceneStarts[sceneIndex]!);
  return <input className="ed-seek" type="range" aria-label="Preview position in seconds"
    min={0} max={timeline.duration} step={0.01} value={seconds} onChange={e => player.scrub(e.currentTarget.valueAsNumber)} />;
}

function Speed() {
  const { player } = useEditor();
  const speed = usePlayer(player, (s) => s.rate);
  return <Popover menu label={`Preview speed, ${speed}x`} width={140} className="ed-chip ed-speed" trigger={<>{speed}x<ChevronDown size={14} /></>}>
    {(close) => PREVIEW_RATES.map((rate) => <MenuItem key={rate} checked={speed === rate} onClick={() => { close(); player.setRate(rate); }}>{rate}x</MenuItem>)}
  </Popover>;
}
function Volume() {
  const { player } = useEditor(); const volume = usePlayer(player, (s) => s.volume); const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return <Popover label={`Preview volume, ${percent(volume)}`} className="ed-chip" width={230} trigger={<Icon size={14} />}>{() => <div className="ed-form">
    <Slider label="Preview volume" min={0} max={1} step={0.05} value={volume} format={percent} onChange={(v) => player.setVolume(v)} />
    <p className="small muted">Only changes what you hear here. The exported video stays the same.</p>
  </div>}</Popover>;
}

/** Shows how far into the selected scene the picture on the canvas is. */
function Playhead({ length }: { length: number }) {
  const { player } = useEditor(); const at = usePlayer(player, (s) => Math.round((s.time / length) * 200) / 200);
  return <i className="ed-playhead" style={{ left: `${Math.min(1, Math.max(0, at)) * 100}%` }} aria-hidden="true" />;
}

const SHAPE = { '16:9': 'wide', '9:16': 'tall', '1:1': 'even' } as const;
export function Strip() {
  const { state, position, project, live, timeline, scene, images, problems, openTool } = useEditor();
  const [open, setOpen] = useState(position.initial.open);
  useEffect(() => { position.update({ open }); }, [position, open]);
  const lane = useRef<HTMLDivElement>(null);
  useEffect(() => { lane.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [scene.id, open]);
  const order = new Map(project.scenes.map((s, i) => [s.id, i + 1]));
  const interactions = (s: typeof scene) => {
    const details = s.quiz ? ['Quiz'] : [];
    for (const action of s.interactions ?? []) {
      const n = order.get(action.target);
      details.push(action.url !== undefined ? 'Web link' : n ? 'Jump to scene ' + n : 'Missing destination');
    }
    return details.join('. ');
  };
  const lengthOf = (i: number) => (timeline.sceneStarts[i + 1] ?? timeline.duration) - timeline.sceneStarts[i]!;
  return <section className={`ed-strip ${open ? '' : 'shut'}`} aria-label="Scenes">
    <div className="ed-transport"><PlayButton /><Time /><Seek /><Speed /><Volume /><SceneNavigator scenes={project.scenes} notes={project.notes} problems={problems} selected={scene.id} onSelect={id => state.select(id)} />
      <button type="button" className="ed-fold" aria-label={open ? 'Hide the scenes' : 'Show the scenes'} title={open ? 'Hide the scenes' : 'Show the scenes'} aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={16} /></button></div>
    {open ? <div className="ed-scenes"><div ref={lane} className="ed-lane">
      <ol>{project.scenes.map((s, i) => { const found = problems.get(s.id)?.[0]; const actions = interactions(s); const seconds = lengthOf(i); const estimated = !live.scenes[i]?.take && !isSilentScene(s); const length = `${seconds.toFixed(1)}s`; return <li key={s.id}>
        <button type="button" data-scene-id={s.id} className={`ed-tile ${SHAPE[project.aspect]}`} aria-current={s.id === scene.id} aria-label={`Scene ${i + 1}, ${estimated ? 'about ' : ''}${seconds.toFixed(1)} seconds${actions ? `. ${actions}` : ''}${found ? `. ${found.message}` : ''}`} title={[actions,found?.message ?? (estimated ? 'The length is an estimate until this scene is generated.' : '')].filter(Boolean).join('. ') || undefined} onClick={() => state.select(s.id)}>
          <Thumb project={live} index={i} images={images} width={278} /><span className="ed-num">{i + 1}</span>{actions && <span className="ed-flow" aria-hidden="true"><GitBranch size={12}/></span>}{found ? <span className="ed-warn"><TriangleAlert size={10} /><span>{PROBLEM_LABEL[found.code]}</span></span> : <span className="ed-len">{estimated ? `~${length}` : length}</span>}</button>
        {s.id === scene.id ? <Playhead length={seconds} /> : null}</li>; })}</ol>
      {project.music ? <button type="button" className="ed-music" aria-label={`Music: ${project.music.name}`} title={project.music.name} onClick={() => openTool('music')}><span><Music2 size={12} aria-hidden="true" /><span>{project.music.name}</span></span></button> : null}
    </div><button type="button" className="ed-add" aria-label="Add a scene" title="Add a scene" onClick={() => addSceneAfter(state, project.scenes.at(-1)!.id)}><Plus size={24} /></button></div> : null}
  </section>;
}
