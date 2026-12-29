import type { Asset, MusicTrack } from '@openheygen/contracts';
import { Button, Modal, Slider } from '@openheygen/ui-theme';
import { Music2, Pause, Play, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTask, messageOf } from '../../pages/common/use-task.ts';
import { SearchBox } from '../../pages/common/ui.tsx';
import { checkAudio } from '../../pages/common/check-audio.ts';
import { useApp } from '../../services.tsx';
import { FileButton, percent } from '../controls.tsx';
import { useEditor } from '../context.tsx';
import { clock } from '../geometry.ts';
import { playSound, stopSound, stopSoundFor, usePlaying } from '../sound.ts';
import { searchSounds, soundFile, soundLibrary, type Sound } from '../sfx/library.ts';

export default function MusicPanel() {
  const { store } = useApp();
  const { state, project, assets, timeline, sceneIndex, player } = useEditor();
  const { music } = project;
  const [query, search] = useState('');
  const [kind, filter] = useState('');
  const [file, upload] = useState<File>();
  const task = useTask();
  const tracks = useMemo(() => soundLibrary(assets ?? [], new Set(project.scenes.map(s=>s.audioAssetId)), music?.assetId),
    [assets, project.scenes, music?.assetId]);
  const found = useMemo(() => searchSounds(tracks, kind, query), [tracks, kind, query]);
  const selected = tracks.find(a => a.id === music?.assetId);
  const use = ({ id, name, sound }: Asset) => {
    stopSound();
    state.update(p => ({ ...p, music: { assetId:id, name, volume:p.music?.volume ?? .3, loop:sound?.kind !== 'effect' } }));
  };
  const apply = (track: Sound) => task.run(async () => {
    if (track.asset && !track.asset.sound && !confirm('Do you have permission to use this audio in your video?')) return;
    use(track.asset ?? await store.addAsset({
      kind:'audio', name:track.name, blob:soundFile(track), sound:{ kind:track.kind, rights:track.rights },
    }));
  });
  const edit = (patch: Partial<MusicTrack>, key?:string) =>
    state.update(p => p.music ? { ...p, music:{ ...p.music, ...patch } } : p, key ? { key:'music:'+key } : {});
  const end = Math.max(0, Math.floor((timeline.duration - .01) * 100) / 100);
  return <>
    <p className="small muted">Add a backing track or a timed effect. Try a glass ping at the playhead.</p>
    <FileButton accept="audio/*" icon={<Music2 size={16} />} onFiles={async ([f])=>{ if(f) { await checkAudio(f); upload(f); } }}>Upload music</FileButton>
    {file && <ConfirmSound file={file} close={()=>upload(undefined)} select={use} />}
    <a className="btn btn-block" href="#/creative/music">Create original music</a>
    {music && <div className="ed-stack">
      <strong className="ed-clip">{music.name}</strong>
      {assets && !selected && <p className="small ed-bad">This sound is unavailable. Choose another track or remove it.</p>}
      {selected && <small className="muted">{selected.rights}</small>}
      <Slider label="Volume" min={0} max={1} step={.05} value={music.volume} format={percent} onChange={volume=>edit({volume}, 'volume')} />
      <Slider label="Starts at" min={0} max={Math.max(end, .01)} step={.01} value={Math.min(end,music.startSec ?? 0)}
        format={s=>s.toFixed(2)+' s'} onChange={startSec=>edit({startSec}, 'start')} />
      {(music.startSec ?? 0) > end && <p className="small ed-bad">The sound starts after this video ends. Choose an earlier start.</p>}
      <Button block onClick={()=>edit({startSec:Math.min(end,(timeline.sceneStarts[sceneIndex] ?? 0)+player.getSnapshot().time)})}>
        Start at playhead
      </Button>
      <label className="ed-switch"><span>Repeat to end</span>
        <input type="checkbox" checked={music.loop ?? true} onChange={e=>edit({loop:e.target.checked})} />
      </label>
      <Button block className="btn-danger" onClick={() => { stopSound(); state.update(p=>({ ...p, music:null })); }}>
        <Trash2 size={15} />Remove music
      </Button>
    </div>}
    <label className="ed-switch"><span>Match voice levels</span>
      <input type="checkbox" checked={project.matchLevels ?? false} onChange={e=>state.update(p=>({ ...p, matchLevels:e.target.checked }))} />
    </label>
    <p className="small muted">Evens out loud and quiet voices between scenes, in the preview and the exported video.</p>
    <SearchBox label="Search sounds" value={query} onChange={search} />
    <select className="input" aria-label="Sound type" value={kind} onChange={e=>filter(e.target.value)}>
      <option value="">All sounds</option><option value="music">Music</option><option value="effect">Effects</option>
    </select>
    {task.error && <p role="alert" className="small ed-bad">{task.error}</p>}
    {found.length ? <ul className="ed-tracks">{found.map(track => <Track key={track.id} track={track}
      busy={task.busy} chosen={track.id === music?.assetId} volume={music?.volume ?? .3}
      onUse={()=>void apply(track)} />)}</ul> : <p className="small muted">No matches. Clear the search or add a track above.</p>}
    <p className="small muted">Choosing a sound replaces the backing track. The mix gets quieter during speech.</p>
  </>;
}

function ConfirmSound({ file, close, select }: {file:File; close:()=>void; select:(asset:Asset)=>void}) {
  const {store} = useApp();
  const [kind,choose] = useState<'music'|'effect'>('music');
  const [credit,setCredit] = useState('');
  const [confirmed,agree] = useState(false);
  const task = useTask();
  return <Modal title="Add a sound" open onClose={close}>
    <div className="ed-stack">
      <strong>{file.name}</strong>
      <label className="field">Category
        <select className="input" value={kind} onChange={e=>choose(e.target.value === 'effect' ? 'effect' : 'music')}>
          <option value="music">Music</option><option value="effect">Effect</option>
        </select>
      </label>
      <label className="field">Creator and license, if needed
        <input className="input" maxLength={160} value={credit} onChange={e=>setCredit(e.target.value)} />
      </label>
      <label><input type="checkbox" checked={confirmed} onChange={e=>agree(e.target.checked)} /> I made this audio or have permission to use it in videos.</label>
      {task.error && <p role="alert">{task.error}</p>}
      <Button variant="primary" disabled={!confirmed || task.busy} onClick={()=>void task.run(async ()=>{
        const sound = {kind, rights:credit.trim() || 'Usage confirmed by uploader.'};
        select(await store.addAsset({kind:'audio', blob:file, name:file.name, sound}));
        close();
      })}>Save and use</Button>
    </div>
  </Modal>;
}

function Track({ track, chosen, busy, volume, onUse }: { track: Sound; chosen: boolean; busy:boolean; volume:number; onUse:()=>void }) {
  const {toast} = useApp();
  const key = 'music:'+track.id;
  const playing = usePlaying(key);
  useEffect(()=>()=>stopSoundFor(key), [key]);
  return <li className={chosen ? 'on' : ''}>
    <button type="button" className="ed-mini" aria-label={(playing ? 'Stop ' : 'Play ')+track.name}
      onClick={()=>playing ? stopSound() : void playSound(key, soundFile(track), volume || .3).catch((e:unknown)=>toast(messageOf(e)))}>
      {playing ? <Pause size={15} /> : <Play size={15} />}
    </button>
    <button type="button" className="ed-track" aria-pressed={chosen} disabled={busy || chosen} onClick={onUse}>
      <b>{track.name}</b>
      <span>{track.kind === 'effect' ? 'Effect' : 'Music'}{track.asset?.durationSec ? ' · '+clock(track.asset.durationSec) : ''}{chosen ? ' · In use' : ''}</span>
      <span style={{overflowWrap:'anywhere'}}>{track.rights}</span>
    </button>
  </li>;
}
