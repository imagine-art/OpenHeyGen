import {checkPermission} from '@openheygen/studio-core';
import { Button, Slider, Notice } from '@openheygen/ui-theme';
import { useEffect, useId, useState } from 'react';
import { LocalVideo } from '../../pages/creative/local-video.tsx';
import { saveShot } from '../../pages/creative/local-video-result.tsx';
import '../../pages/creative/creative.css';
import { runMedia } from '../../lib/media.ts';
import { useApp, useAssetUrl } from '../../services.tsx';
import { useTask } from '../../pages/common/use-task.ts';
import { saveLook } from '../../pages/avatars/appearance.ts';
import {LocalCutout} from './cutout.tsx';
import {Fold} from '../controls.tsx';
import { useEditor } from '../context.tsx';
import { videoLayer, dataUrl } from '../video-layer.ts';

export function VideoGenerator() {
  const id = useId();
  const { page, scene, sceneIndex, project, state, element } = useEditor();
  const { store, toast } = useApp();
  const [prompt, write] = useState('');
  const [paid, select] = useState(false);
  const [busy, setBusy] = useState(false);
  const selectedPicture = element?.type === 'image' && !element.clipAssetId ? element.assetId : undefined;
  return <div className="ed-stack">
    <p>Make a silent clip for this scene from a description or a photo.</p>
    <label className="field">
      Make the clip with
      <select className="input" value={paid ? 'paid' : 'local'} onChange={e=>select(e.target.value==='paid')} disabled={busy}>
        <option value="local">This computer · Free model</option>
        <option value="paid">fal · Paid, needs your key</option>
      </select>
    </label>
    {paid ? <StudioMedia mode="video" onBusy={setBusy}/> : <>
      <Button disabled={busy} onClick={()=>write('A folded paper sailboat glides across a pond in the morning light.')}>Try a paper boat example</Button>
      <LocalVideo id={id} active={page==='video'} text={prompt} onText={write} onBusy={setBusy}
        aspect={project.aspect} selectedPicture={selectedPicture} insert={async (asset,signal)=>{
          if (!await store.assets.get(asset.id)) throw Error('This clip was removed. Generate it again.');
          const clip=await videoLayer(store,project,asset.name,asset.blob,asset.id);
          if(signal.aborted) { await store.assets.remove(clip.assetId); return; }
          state.addElements(scene.id,[clip]);
          toast('Added to scene ' + (sceneIndex + 1));
        }}/>
    </>}
  </div>;
}
export function ImageEditor() {
  return <StudioMedia mode="edit" />;
}
export function Cutout() {
  const {page}=useEditor();
  if(page!=='remove')return null;
  return <div className="ed-stack">
    <LocalCutout/>
    <Fold title="Advanced · Paid removal"><StudioMedia mode="remove"/></Fold>
  </div>;
}

function StudioMedia({ mode,onBusy }: { mode: 'video' | 'edit' | 'remove'; onBusy?:(busy:boolean)=>void }) {
  const { scene, sceneIndex, project, state, element, avatars } = useEditor();
  const app = useApp();
  const { store, toast } = app;
  const task = useTask();
  const [prompt, setPrompt] = useState('');
  const [strength, setStrength] = useState(0.55);
  const [status, setStatus] = useState('');
  const [link, setLink] = useState('');
  const [animate, setAnimate] = useState(false);
  const [approved, approve] = useState<string>();
  useEffect(()=>{onBusy?.(task.busy);},[onBusy,task.busy]);
  const edit = mode === 'edit',
    video = mode === 'video';
  const layer = element?.type === 'image' && !element.clipAssetId ? element : null;
  const avatar = mode === 'remove' && !layer ? avatars.find((a) => a.id === scene.avatarId) : null;
  const id = layer?.assetId ?? avatar?.photoAssetId;
  const photo = useAssetUrl(id);
  const local = app.bound('image');
  const runner = app.providers.find(p=>p.imageRunner?.provider==='fal');
  const configured = edit ? !!local?.adapter.image?.edit : !!runner && app.isReady(runner);
  const run = () =>
    task.run(async (ctx) => {
      setStatus('Preparing…');
      setLink('');
      if (video && animate && (!id || approved !== id))
        throw Error('Confirm permission to animate the selected picture.');
      if (id && (!video || animate)) {
        const people = avatar ? [avatar] : (await store.avatars.list()).filter(a=>a.photoAssetId===id);
        for (const person of people) await checkPermission(store,person,'derive');
      }
      const source = id && (!video || animate) ? await store.assets.get(id) : null;
      if ((!video || animate) && !source) throw new Error('Select a picture first.');
      const image = source ? await dataUrl(source.blob) : '';
      let blob: Blob;
      let done = () => {};
      if (edit) {
        const adapter = local?.adapter.image;
        if (!adapter?.edit || !local)
          throw new Error('Select a local image source with editing support in AI Sources.');
        setStatus('Editing locally…');
        blob = (
          await adapter.edit(
            { prompt, aspect: project.aspect, image, strength },
            { ...ctx, credentials: local.credentials },
          )
        ).image;
      } else {
        const paid = await runMedia(
          video ? (animate ? 'animate' : 'film') : 'remove',
          video ? { prompt, source: image, ratio: project.aspect, frames:81 } : { source: image },
          ctx.signal,
          setStatus,
        );
        const { url } = paid;
        done = paid.done;
        setLink(url);
        setStatus('Downloading…');
        const response = await fetch(url, { signal: ctx.signal, credentials: 'omit' });
        if (!response.ok) throw new Error('Download failed. Open the result below.');
        blob = await response.blob();
      }
      ctx.signal.throwIfAborted();
      if (video) {
        const asset = await saveShot(store,blob,prompt,project.aspect,5,ctx.signal);
        done();
        const clip = await videoLayer(store, project, asset.name, blob,asset.id);
        ctx.signal.throwIfAborted();
        state.addElements(scene.id, [clip]);
      } else {
        const check = await createImageBitmap(blob);
        check.close();
        if (layer) {
          const asset = await store.addAsset({ kind: 'image', name: edit ? 'Edited picture' : 'Cutout', blob });
          done();
          ctx.signal.throwIfAborted();
          const current = state.getSnapshot().project.scenes.find(s=>s.id===scene.id)?.elements.find(e=>e.id===layer.id);
          if (current?.type!=='image' || current.assetId!==id || current.clipAssetId)
            throw Error('The original layer changed. Your result is in Media. Choose it there to add it.');
          state.updateElement(scene.id, layer.id, { assetId: asset.id });
        } else if (avatar) {
          const copy = await saveLook(store,avatar,avatar.name.slice(0,70)+' · Cutout',blob);
          done();
          ctx.signal.throwIfAborted();
          if (state.getSnapshot().project.scenes.find(s=>s.id===scene.id)?.avatarId!==avatar.id)
            throw Error('The presenter changed. Your cutout is saved in Avatars.');
          state.updateScene(scene.id, { avatarId: copy.id });
        }
      }
      toast('Added to scene ' + (sceneIndex + 1));
    });
  return (
    <div className="ed-stack">
      {video && (
        <label className="field">
          Source
          <select
            className="input"
            value={animate ? 'image' : 'text'}
            onChange={(e) => setAnimate(e.target.value === 'image')}
          >
            <option value="text">From a prompt</option>
            <option value="image">From a picture</option>
          </select>
        </label>
      )}
      {(!video || animate) &&
        (photo ? (
          <div className="ed-draft">
            <img alt={layer?.name ?? avatar?.name} src={photo} />
            <p>{layer?.name ?? avatar?.name}</p>
          </div>
        ) : (
          <p className="small">Select a picture on the canvas{mode === 'remove' ? ' or choose an avatar' : ''}.</p>
        ))}
      {mode !== 'remove' && (
        <label className="field">
          {video ? 'Describe the clip' : 'Describe the finished picture'}
          <textarea className="input" maxLength={2000} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </label>
      )}
      {video && animate && id && <label>
        <input type="checkbox" disabled={task.busy} checked={approved===id}
          onChange={e=>approve(e.target.checked?id:undefined)}/>
        I have permission to upload and animate this picture and everyone in it.
      </label>}
      {edit && (
        <Slider
          label="Change strength"
          value={strength}
          min={0.05}
          max={1}
          step={0.05}
          onChange={setStrength}
          format={(n) => Math.round(n * 100) + '%'}
        />
      )}
      <p className="small muted">
        {edit
          ? 'Local image editing uses your selected checkpoint at no provider charge. The result is fitted to the scene aspect ratio.'
          : 'A paid media provider receives the selected inputs after confirmation. Check your provider dashboard for current rates. Cancelling can still incur charges.'}{' '}
        {video ? 'The clip lasts about five seconds. Select it to adjust timing in Media.' : ''}
      </p>
      {!configured && <a className="ed-link" href="#/settings?stage=image">
        {edit ? 'Choose an image model that can edit pictures' : 'Set up your fal key on this computer'}
      </a>}
      {task.busy ? (
        <>
          <p role="status">{status}</p>
          <Button onClick={task.cancel}>Cancel</Button>
        </>
      ) : (
        <Button
          block
          variant="primary"
          disabled={!configured || ((!video || animate) && !id) || (mode !== 'remove' && !prompt.trim()) || (video && animate && approved!==id)}
          onClick={run}
        >
          {video ? 'Make clip' : edit ? 'Edit picture' : 'Remove background'}
        </Button>
      )}
      {task.error && <Notice tone="danger">{task.error}</Notice>}
      {task.warning && <Notice tone="warn">{task.warning}</Notice>}
      {link && (
        <a className="ed-link" href={link} target="_blank" rel="noreferrer">
          Open original result
        </a>
      )}
    </div>
  );
}
