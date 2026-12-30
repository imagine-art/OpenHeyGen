import { ExampleFile } from '../../modules/common/example-file.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Notice } from '@openheygen/ui-theme';
import { ArrowRight, FileAudio, Scissors, Upload } from 'lucide-react';
import { OpenEdit } from '../../modules/common/edits.tsx';
import { Output, useUrl } from '../../modules/common/files.tsx';
import { DraftBar, Example, type MediaDraft } from '../../modules/common/media-draft.tsx';
import { useToolDraft } from '../common/tool-draft.ts';
import { useApp } from '../../services.tsx';
import { useTask } from '../common/use-task.ts';
import { transcribeWords } from '../common/transcribe.ts';
import { importCaptions } from '../platform/caption-track.ts';
import { processAudio, processVideo, readSource } from './media.ts';
import { safePauses, speechReview } from './review.ts';
import { keepRanges, pauses, RATE, type Cut } from './speech.ts';
import './cleanup.css';
import { readUtf8 } from '../common/script-text.ts';

interface Recording { id?: string; name: string; blob: Blob }
interface Edits {
  file?: Recording;
  position: number;
  preview?: { muted: boolean; volume: number; rate: number };
  reviewOpen?: boolean;
  reviewScroll?: number;
  quiet: number;
  minimum: number;
  trim: boolean;
  reduction: number;
  normalize: boolean;
  ignored: Set<string>;
  speech: ReturnType<typeof speechReview>;
  manual: Cut[];
  start: string;
  end: string;
}
const defaults: Edits = {
  position: 0, quiet: -38, minimum: .65, trim: true, reduction: 18, normalize: true,
  ignored: new Set(), speech: speechReview([],0), manual: [], start: '0', end: '',
};
type Source = Awaited<ReturnType<typeof readSource>>;
type Result = Awaited<ReturnType<typeof processAudio>>;
type Save = (blob: Blob, name: string) => Promise<void>;
const time = (seconds: number) => seconds.toFixed(2) + 's';
const cutId = (cut: Cut) => [cut.label, cut.start, cut.end].join('-');

function Timeline({source, cuts, position, jump}: {source: Source; cuts: Cut[]; position: number; jump:(n:number)=>void}) {
  const seconds = source.media.seconds;
  const bars = useMemo(() => Array.from({length:160},(_,i) => {
    const size = source.energy.length / 160;
    const level = Math.max(0,...source.energy.slice(Math.floor(i*size),Math.ceil((i+1)*size)));
    return Math.max(.025,Math.min(1,Math.sqrt(level)*1.65));
  }),[source]);
  return <div className="sc-wave">
    <svg viewBox="0 0 800 96" preserveAspectRatio="none" aria-hidden="true">
      {bars.map((height,i)=><rect key={i} x={i*5} width={3} height={90*height} y={48-45*height} fill="#127fa7" rx="1"/>)}
      {cuts.map((cut,i)=><rect key={i} x={cut.start/seconds*800} width={(cut.end-cut.start)/seconds*800} height="96" fill="#ed696a77"/>)}
      <line x1={position/seconds*800} x2={position/seconds*800} y1={0} y2={96} stroke="#111" strokeWidth={3}/>
    </svg>
    <input type="range" min={0} max={seconds} value={position} step=".01" aria-label="Original position" onChange={e=>jump(Number(e.target.value))}/>
  </div>;
}

export function RecordingCleaner({file,apply,back}:{file:Recording;apply?:Save;back?:()=>void}) {
  // In Studio only the settings belong in this draft. The original remains a permissioned scene asset.
  const draft = useToolDraft('cleanup-recording-' + (file.id ?? file.name), defaults);
  if (!draft.ready) return <p role="status">Opening your edits…</p>;
  return <SourceEditor file={file} draft={draft} apply={apply} back={back}/>;
}

function SourceEditor({file,draft,apply,back}:{
  file: Recording; draft: MediaDraft<Edits>; apply?: Save; back?: () => void;
}) {
  const task = useTask();
  const [source,set] = useState<Source>();
  useEffect(()=>{void task.run(async ({signal})=>{
    const data = await readSource(file.blob,file.name,signal);
    signal.throwIfAborted(); set(data);
  });}, [file, task.run]);
  return <div className="sc-editor">
    <header><h2>{file.name}</h2>{back && source?.media.blob !== file.blob &&
      <Button disabled={draft.saving} onClick={back}>Choose another file</Button>}</header>
    {task.error && <Notice tone="danger">{task.error}</Notice>}
    {task.busy && <p role="status">Reading the original audio…</p>}
    {source?.media.blob === file.blob ? <Edit source={source} draft={draft} apply={apply} back={back}/> :
      <DraftBar draft={draft} locked={task.busy} embedded={!!apply} />}
  </div>;
}

function Edit({source,draft,apply,back}:{source:Source;draft:MediaDraft<Edits>;apply?:Save;back?:()=>void}) {
  const {store} = useApp();
  const task = useTask();
  const {media,samples,energy} = source;
  const original = useUrl(media.blob);
  const player = useRef<HTMLMediaElement|null>(null);
  const cleaned = useRef<HTMLAudioElement>(null);
  const panel = useRef<HTMLDetailsElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const locked = task.busy || draft.saving;
  const {quiet,minimum,trim,reduction,normalize,ignored,speech,manual,start,end} = draft.value;
  const [position,at] = useState(draft.value.position);
  const snapshot = (previous = draft.value): Edits => {
    const el = player.current;
    const position = el?.readyState ? el.currentTime : previous.position;
    const preview = el?.readyState ? {muted:el.muted,volume:el.volume,rate:el.playbackRate} : previous.preview;
    const reviewOpen = panel.current?.open ?? false;
    const reviewScroll = list.current?.scrollTop ?? 0;
    if (position === previous.position && reviewOpen === !!previous.reviewOpen && reviewScroll === (previous.reviewScroll ?? 0)
      && preview?.muted === previous.preview?.muted && preview?.volume === previous.preview?.volume
      && preview?.rate === previous.preview?.rate) return previous;
    return {...previous, position, preview, reviewOpen, reviewScroll};
  };
  const remember = () => draft.replace(snapshot);
  const group = useRef('');
  const edit = (patch: Partial<Edits>, key = '') => {
    const merge = key && group.current === key && !draft.canRedo && !draft.saved;
    group.current = key;
    if (!merge) remember();
    (merge ? draft.replace : draft.set)(prev=>({...prev,...patch}));
  };
  const [status,show] = useState('');
  const [rendered,output] = useState<Result>();
  const [movie,exported] = useState<Blob>();
  const [saved,save] = useState(false);
  const url = useUrl(rendered?.blob);
  const name = media.name.replace(/\.[^.]+$/, '') + ' cleaned.wav';
  const extra = useRef<HTMLInputElement>(null);
  // Every path, including undo and redo, invalidates a render whose audio settings changed.
  useEffect(() => {
    output(undefined); exported(undefined); save(false);
  }, [quiet,minimum,trim,reduction,normalize,ignored,speech,manual]);
  const jump = (second:number) => {
    if (player.current) player.current.currentTime = second;
    at(second);
  };
  const restorePlayer = () => {
    const el = player.current;
    if (!el?.readyState) return;
    const {preview,position} = draft.value;
    if (el.volume !== (preview?.volume ?? 1)) el.volume = preview?.volume ?? 1;
    if (el.muted !== (preview?.muted ?? false)) el.muted = preview?.muted ?? false;
    if (el.playbackRate !== (preview?.rate ?? 1)) el.playbackRate = preview?.rate ?? 1;
    if (el.paused && !el.seeking && Math.abs(el.currentTime-position) > .0005) jump(position);
  };
  useLayoutEffect(restorePlayer,[draft.value.position,draft.value.preview]);
  useLayoutEffect(()=>{
    if (list.current) list.current.scrollTop = draft.value.reviewScroll ?? 0;
  },[draft.value.reviewScroll]);
  const review = useMemo(() => [...(trim ? safePauses(pauses(energy,minimum,quiet), speech.rows) : []), ...speech.fill, ...speech.repeats, ...manual]
    .sort((a,b)=>a.start-b.start), [energy, minimum, quiet, trim, speech, manual]);
  const cuts = review.filter(c => !ignored.has(cutId(c)));
  let duration = 0;
  try { duration = keepRanges(cuts, samples.length).length / RATE; } catch { /* Show the inline validation below. */ }
  const choose = (cut:Cut) => {
    const id = cutId(cut), next = new Set(ignored);
    if (next.has(id)) next.delete(id); else next.add(id);
    edit({ignored:next});
  };
  const findWords = (file?:File) => void task.run(async ({signal}) => {
    if (file && (file.size > 1024 ** 2 || !/\.(vtt|srt)$/i.test(file.name))) throw Error('Choose timed SRT or VTT captions under 1 MB.');
    const rows = file ? importCaptions(await readUtf8(file), file.name,media.seconds)
      : (await transcribeWords(media,signal,show)).flatMap(({text,timestamp:[start,end]})=>
        start!==null && end!==null ? [{text,start,end}] : []);
    signal.throwIfAborted();
    const found = speechReview(rows, media.seconds);
    edit({speech:found, ignored:new Set([...ignored, ...found.repeats.map(cutId)])});
    show('');
  });
  const originalProps = {
    src:original || undefined, controls:true, onTimeUpdate:()=>at(player.current?.currentTime ?? 0),
    onPlay:()=>cleaned.current?.pause(),
    onLoadedMetadata:restorePlayer, onPause:remember, onSeeked:remember,
    onVolumeChange:remember, onRateChange:remember,
  };
  const renderVideo = (result:Result,mp4:boolean) => void task.run(async ({signal})=>{
    exported(undefined);
    const blob = await processVideo(media,result,mp4,signal,n=>show('Encoding video · '+ Math.round(n*100)+'%'));
    signal.throwIfAborted(); exported(blob); show('');
  });
  return <>
    <DraftBar draft={draft} embedded={!!apply} locked={locked} savedMessage="Draft saved in this browser."
      snapshot={snapshot} closeTo={apply ? undefined : '#/apps'}/>
    {back && <Button disabled={locked} onClick={()=>{remember();back();}}>Choose another file</Button>}
    <div className="sc-columns" onPointerUp={()=>{group.current='';}} onBlurCapture={()=>{group.current='';}}>
      <div>
        <h3>Original · {time(media.seconds)}</h3>
        {media.video ? <video ref={el=>{player.current=el;}} playsInline {...originalProps}/> : <audio ref={el=>{player.current=el;}} {...originalProps}/>}
        <Timeline source={source} cuts={cuts} position={position} jump={jump}/>
        <small>Red marks the parts to remove. Click the waveform to seek.</small>
        <fieldset disabled={locked}>
          <label><input type="checkbox" checked={trim} onChange={e=>edit({trim:e.target.checked})}/>Shorten long pauses</label>
          {trim && <>
            <label>Minimum pause · {minimum.toFixed(2)}s<input type="range" min=".3" max="2" step=".05" value={minimum} onChange={e=>edit({minimum:Number(e.target.value)},'minimum')}/></label>
            <label>Quiet level · {quiet} dB<input type="range" min="-60" max="-18" value={quiet} onChange={e=>edit({quiet:Number(e.target.value)},'quiet')}/></label>
          </>}
          <label>Background noise
            <select className="input" value={reduction} onChange={e=>edit({reduction:Number(e.target.value)})}>
              <option value={0}>Keep original</option><option value={9}>Light · 9 dB</option>
              <option value={18}>Balanced · 18 dB</option><option value={30}>Strong · 30 dB</option>
            </select>
          </label>
          <label><input type="checkbox" checked={normalize} onChange={e=>edit({normalize:e.target.checked})}/>Normalize peak volume</label>
          <details ref={panel} open={draft.value.reviewOpen ?? false} onToggle={remember}><summary>Find filler words and retakes</summary>
            <p>Use timed English subtitles with separate cues for “um”, “uh” or “you know”. Review repeated phrases of three or more words. Pause cuts avoid timed speech.</p>
            {!!speech.rows.length && <p>{speech.fill.length} filler cuts and {speech.repeats.length} possible retakes. Earlier takes are kept until you select them.</p>}
            <input ref={extra} hidden type="file" accept=".vtt,.srt" aria-label="Timed subtitles" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)findWords(file);}}/>
            <Button onClick={()=>extra.current?.click()}>Import subtitles</Button>
            <p>Automatic transcription needs a speech model, about 50 MB on first use. The recording stays here.</p>
            <Button onClick={()=>{if(confirm('Download the local speech model from Hugging Face? Only the model is requested. The recording stays on this device.'))findWords();}}>Transcribe locally</Button>
          </details>
        </fieldset>
      </div>
      <div>
        <h3>Review cuts · {cuts.length} selected</h3>
        <fieldset disabled={locked}>
          <div className="sc-cuts" ref={list}>
            {review.map((cut,i) => <div key={cutId(cut)+i}>
              <label><input type="checkbox" checked={!ignored.has(cutId(cut))} onChange={()=>choose(cut)}/>{cut.label}</label>
              <button type="button" onClick={()=>jump(cut.start)} title="Seek to this cut">{time(cut.start)} – {time(cut.end)}</button>
            </div>)}
            {!review.length && <small>No pauses or filler words marked. Adjust the threshold or cut a retake below.</small>}
          </div>
          {!!review.length && <div className="sc-row"><Button onClick={()=>edit({ignored:new Set()})}>Select all</Button><Button onClick={()=>edit({ignored:new Set(review.map(cutId))})}>Keep all</Button></div>}
          <div className="sc-row">
            <label>Start (s)<input className="input" type="number" step=".001" min="0" value={start} onChange={e=>edit({start:e.target.value},'start')}/></label>
            <label>End (s)<input className="input" type="number" step=".001" min="0" value={end} onChange={e=>edit({end:e.target.value},'end')}/></label>
          </div>
          <div className="sc-row">
            <Button onClick={()=>edit({start:(player.current?.currentTime ?? position).toFixed(3)})}>Set start here</Button>
            <Button onClick={()=>edit({end:String(Math.min(media.seconds,Number((player.current?.currentTime ?? position).toFixed(3))))})}>Set end here</Button>
            <Button disabled={!start||!end||Number(start)<0||Number(end)<=Number(start)||Number(end)>media.seconds}
              onClick={()=>edit({manual:[...manual,{label:'Retake '+(manual.length+1),start:Number(start),end:Number(end)}],start:'0',end:''})}>Add cut</Button>
          </div>
          <strong>{duration ? 'After cleanup · '+time(duration)+' · saves '+time(Math.max(0,media.seconds-duration)) : 'Keep at least 0.1 seconds of audio.'}</strong>
          <Button variant="primary" disabled={!duration} onClick={()=>void task.run(async({signal})=>{
            player.current?.pause(); show('Cleaning speech locally…');
            const result = await processAudio(samples,cuts,reduction,normalize,signal);
            signal.throwIfAborted();output(result);exported(undefined);save(false);show('');
          })}><Scissors size={16}/> Clean speech</Button>
        </fieldset>
        {rendered && url && <div className="sc-result">
          <h3>Cleaned · {time(rendered.seconds)}</h3>
          <audio ref={cleaned} src={url} aria-label="Cleaned audio" controls onPlay={()=>player.current?.pause()}/>
          <div className="sc-row">
            <a className="btn" href={url} download={name}>Download WAV</a>
            <Button disabled={locked||saved} onClick={()=>void task.run(async ()=>{
              if (apply) await apply(rendered.blob,name);
              else await store.addAsset({kind:'audio',blob:rendered.blob,name});
              save(true);
            })}>{apply ? 'Use cleaned recording' : saved ? 'Saved to Media' : 'Save to Media'}</Button>
          </div>
          {media.video && <>
            <div className="sc-row">{[false,true].map(mp4=><Button disabled={locked} key={String(mp4)} onClick={()=>renderVideo(rendered,mp4)}>Export {mp4?'MP4':'WebM'}</Button>)}</div>
            <small>Video uses the same cuts as the audio at 24 fps. Cuts can be visible.</small>
          </>}
          {movie && <Output blob={movie} title="Cleaned video"/>}
        </div>}
      </div>
    </div>
    {task.busy && <Button onClick={()=>{task.cancel();show('');}}>Cancel</Button>}
    {status && !task.error && <p role="status">{status}</p>}
    {task.error && <Notice tone="danger">{task.error}</Notice>}
  </>;
}

export default function Cleanup() {
  const draft = useToolDraft('cleanup', defaults);
  const [opened,open] = useState(false);
  const file = draft.value.file;
  const pick = (file:Recording) => {
    open(true);
    draft.set({...defaults,file});
  };
  const input = useRef<HTMLInputElement>(null);
  if (!draft.ready) return <p role="status">Opening your edits…</p>;
  return <>
    <input type="file" hidden accept="audio/*,video/webm,video/mp4,video/quicktime" aria-label="Audio or video" ref={input}
      onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)pick({name:file.name,blob:file});}}/>
    {file && opened ? <SourceEditor draft={draft} file={file} back={()=>open(false)}/> :
    <section className="sc-hero" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const file=e.dataTransfer.files[0];if(file)pick({name:file.name,blob:file});}}>
      <div>
        <nav><a href="#/">Home</a> → <a href="#/apps">Apps</a> → <span>Recording cleanup</span></nav>
        <h1>Trim pauses and quiet the background</h1>
        <p>Cut long pauses and retakes, review filler words and reduce background noise. Keep your original recording and export a cleaned copy on this device.</p>
        <button className="sc-start" onClick={()=>input.current?.click()}>Upload audio or video <ArrowRight size={18}/></button>
        <Example audio load={(blob,name)=>pick({blob,name})}/>
        {!file && (draft.canUndo || draft.canRedo || draft.error) && <DraftBar draft={draft}/>}
        {file && draft.error && <Notice tone="danger">{draft.error}</Notice>}
        <small>Drop a file up to 250 MB and five minutes here.</small>
        <ExampleFile load={(blob,name)=>pick({blob,name})}/>
        {file ? <div className="sc-row">
          <Button onClick={()=>open(true)}>{draft.saved ? 'Open saved draft' : 'Keep current recording'}</Button>
          <Button disabled={draft.saving} onClick={()=>{
            if (confirm('Delete the saved cleanup draft? Your original file stays untouched.')) void draft.clear();
          }}>{draft.saved ? 'Delete draft' : 'Discard edits and delete draft'}</Button>
          <small>{file.name}</small>
        </div> : <OpenEdit<Recording & {settings?:Partial<Edits>;position?:number}> id="cleanup" load={({settings,position,name,blob})=>{
          open(true);
          draft.set({...defaults,...settings,position:position ?? 0,file:{name,blob}});
        }}/>}
      </div>
      <button className="sc-art" aria-label="Choose a recording" onClick={()=>input.current?.click()}>
        <img src="./showcase/model-cinema.avif" alt=""/>
        <span className="sc-art-window"><span><FileAudio size={23}/>Recording cleanup <Upload size={17}/></span>
          {[0,1].map(row=><svg key={row} viewBox="0 0 320 60" aria-hidden="true">{Array.from({length:94},(_,i)=>{
            const h=(i%31 > 22 && !row ? .04 : Math.abs(Math.sin((i+2)*.21)*.5+.4)*(.5+.5*Math.cos(i*2)**2)) * 55;
            return <rect key={i} x={i*3.4} y={30-h/2} width="2.2" height={Math.max(1,h)} rx="1" fill={row?'#70eada':'#ddf9ff'}/>;
          })}</svg>)}
        </span>
      </button>
    </section>}
  </>;
}
