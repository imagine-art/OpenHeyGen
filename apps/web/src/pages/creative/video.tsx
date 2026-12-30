import { useEffect, useState, useRef } from 'react'
import type { Asset } from '@openheygen/contracts'
import { permitted } from '@openheygen/studio-core'
import { Button, Notice } from '@openheygen/ui-theme'
import {
  Crop,
  Hourglass,
  Plus,
  ChevronDown,
  RectangleHorizontal,
  RectangleVertical,
  Square,
  WandSparkles,
  VolumeX,
  type LucideIcon,
} from 'lucide-react'
import { Drop, Item } from './drop.tsx'
import { useApp, useCollection } from '../../services.tsx'
import { progressText, useTask } from '../common/use-task.ts'
import { cleanPicture } from '../common/photo.ts'
import { runMedia } from '../../lib/media.ts'
import { readExamplePhoto, saveShot, ShotResult } from './local-video-result.tsx'
import { useMotionInput, type PhotoEdits } from './motion-input.ts'

const shapes = { '16:9': RectangleHorizontal, '9:16': RectangleVertical, '1:1': Square }
function Choice({
  name,
  value,
  options,
  icon: Icon,
  set,
}: {
  name: string
  value: string
  options: string[]
  icon: LucideIcon
  set: (v: string) => void
}) {
  return (
    <Drop
      label={name + ': ' + value}
      className="cr-choice"
      trigger={
        <>
          <Icon size={12} />
          {value}
          <ChevronDown size={10} />
        </>
      }
    >
      {(close) =>
        options.map((option) => (
          <Item
            key={option}
            name={option}
            on={value === option}
            onClick={() => {
              set(option)
              close()
            }}
          />
        ))
      }
    </Drop>
  )
}
export function VideoCard({
  id,
  text,
  onText,
  model,
  onModel,
  requireImage = false,
  onBusy,
  selectedPicture,
  edits,
}: {
  id: string
  text: string
  onText: (s: string) => void
  model: number
  onModel: (n: number) => void
  requireImage?: boolean
  onBusy?: (busy: boolean) => void
  selectedPicture?: Asset
  edits?: PhotoEdits
}) {
  const app = useApp(),
    task = useTask(),
    upload = useRef<HTMLInputElement>(null)
  const [options, setOptions] = useState({ resolution: '720p', duration: '5s', ratio: '16:9' })
  const { resolution, duration, ratio } = edits?.value ?? options
  const { frame: reference, preview, choose, prepare, rights, approve } = useMotionInput(edits, onText)
  const [video, save] = useState<Asset>(),
    [link, saveLink] = useState<string>()
  const runner = app.providers.find(p => p.imageRunner?.provider === 'fal')
  const credentials = app.credentialsFor(runner?.manifest.id ?? '')
  const ready = !!credentials.token && credentials.enabled === 'yes'
  useEffect(() => { onBusy?.(task.busy) }, [task.busy, onBusy])
  useEffect(() => {
    if (!model && reference) choose()
  }, [model])
  const images = useCollection('assets')?.filter((asset) => asset.kind === 'image') ?? []
  const avatars = useCollection('avatars')
  const useImage = (asset?: Blob, id?: string) =>
    task.run(async ({ signal }) => {
      const image = await cleanPicture(asset ?? await readExamplePhoto(signal), { maxSide: 1600 })
      signal.throwIfAborted()
      choose({ blob: image, sourceId: id, preparedForLocal: false }, !asset)
      if (!model) onModel(1)
    })
  const generate = () =>
    task.run(async ({ signal, onProgress }) => {
      const prompt = text.trim()
      if (!ready) throw Error('Connect your fal account to the desktop studio first.')
      const source = model ? await prepare(app.store, false, signal) : undefined
      save(undefined)
      saveLink(undefined)
      const { url, done } = await runMedia(
        model ? 'animate' : 'film',
        {
          prompt,
          ratio,
          resolution: model && resolution === '480p' ? '580p' : resolution,
          frames: 16 * parseInt(duration, 10) + 1,
          ...(source ? { source } : {}),
        },
        signal,
        (note) => onProgress({ phase: 'running', note }),
      )
      signal.throwIfAborted()
      saveLink(url)
      onProgress({ phase: 'downloading' })
      const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (!response.ok) throw Error('Download was blocked. Open the provider file to save it manually.')
      const blob = await response.blob()
      if (!blob.type.startsWith('video/'))
        throw Error('The result is not a video. Open the provider link to inspect it.')
      const aspect = ratio === '9:16' || ratio === '1:1' ? ratio : '16:9'
      save(await saveShot(app.store, blob, prompt, aspect, parseInt(duration, 10), signal))
      done()
    })
  return (
    <div className="cr-card">
      <p className="cr-about">
        Wan 2.2 · Your fal account pays for each clip. Your description and any first frame go to fal.
        {!ready && <> Open <strong>Start with provider</strong> on your computer and choose fal.{' '}
          <a href="#/settings?stage=image">Connect your account</a></>}
      </p>
      <input
        disabled={task.busy}
        hidden
        ref={upload}
        aria-label="First frame file"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void useImage(f)
        }}
      />
      <div className="cr-adds" inert={task.busy}>
        <Drop
          label="Add first frame"
          className="cr-add"
          width={280}
          align="start"
          trigger={
            <>
              <i>
                <Plus size={14} />
              </i>
              <span>
                <b>{model ? 'First frame' : 'Add reference'}</b>
              </span>
            </>
          }
        >
          {(close) => (
            <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
              <Item
                name="Upload"
                note="JPEG, PNG or WebP"
                onClick={() => {
                  close()
                  upload.current?.click()
                }}
              />
              {avatars?.map((a) => {
                const image = images.find((asset) => asset.id === a.photoAssetId)
                return permitted(a, 'share') && image ? (
                  <Item
                    key={a.id}
                    name={a.name}
                    note="Avatar"
                    onClick={() => {
                      close()
                      void useImage(image.blob, image.id)
                    }}
                  />
                ) : null
              })}
              {avatars && images.filter(asset => !avatars.some(a => a.photoAssetId === asset.id)).map((asset) => (
                <Item
                  key={asset.id}
                  name={asset.name}
                  note="Media library"
                  onClick={() => {
                    close()
                    void useImage(asset.blob, asset.id)
                  }}
                />
              ))}
            </div>
          )}
        </Drop>
        {selectedPicture && <Button onClick={() => void useImage(selectedPicture.blob, selectedPicture.id)}>Use selected picture</Button>}
        {requireImage && !reference && <Button onClick={() => void useImage()}>Use example photo</Button>}
        {model && reference ? (
          <>
            <img
              width="64"
              height="54"
              style={{ objectFit: 'cover', borderRadius: 10 }}
              src={preview || undefined}
              alt="First frame"
            />
            <button
              onClick={() => {
                choose()
                if (!requireImage) onModel(0)
              }}
            >
              Remove
            </button>
          </>
        ) : null}
      </div>
      {model && reference && !edits?.blocked ? (
        <label>
          <input type="checkbox" disabled={task.busy} checked={rights} onChange={(e) => approve(e.target.checked)} /> I own this
          image or have permission to animate and upload it, including consent from everyone shown.
        </label>
      ) : null}
      <label htmlFor={id}>Describe your shot</label>
      <textarea
        disabled={task.busy}
        id={id}
        maxLength={2000}
        placeholder="e.g., A paper boat drifts down a rainy street, camera low and close to the water."
        value={text}
        onChange={(e) => onText(e.target.value)}
      />
      <div className="cr-foot">
        <fieldset disabled={task.busy} style={{display:'contents'}}>
        <Choice
          name="Length"
          icon={Hourglass}
          value={duration}
          options={['3s', '5s', '8s', '10s']}
          set={duration => edits ? edits.patch({ duration }) : setOptions({ ...options, duration })}
        />
        <Choice
          name="Resolution"
          icon={WandSparkles}
          value={model && resolution === '480p' ? '580p' : resolution}
          options={model ? ['580p', '720p'] : ['480p', '580p', '720p']}
          set={resolution => edits ? edits.patch({ resolution }) : setOptions({ ...options, resolution })}
        />
        <Choice
          name="Shape"
          icon={shapes[ratio as keyof typeof shapes]}
          value={ratio}
          options={Object.keys(shapes)}
          set={ratio => edits ? edits.patch({ ratio: ratio as keyof typeof shapes }) : setOptions({ ...options, ratio })}
        />
        </fieldset>
        <span className="cr-choice" title="Wan 2.2 produces silent video">
          <VolumeX size={12} />
          Audio off
        </span>
        <button
          className="cr-go"
          disabled={!task.busy && (!ready || !text.trim() || (!!model && (!reference || !rights)))}
          onClick={task.busy ? task.cancel : () => void generate()}
        >
          {task.busy ? 'Cancel' : 'Generate'}
        </button>
      </div>
      <p className="small muted">
        {task.busy ? progressText(task.progress, 'Preparing…') : 'You will confirm charges before sending.'}
      </p>
      {task.error ? <p role="alert">{task.error}</p> : null}
      {task.warning && <Notice tone="warn">{task.warning}</Notice>}
      {video ? (
        <ShotResult asset={video} busy={task.busy}/>
      ) : link ? (
        <a href={link} target="_blank" rel="noreferrer">
          Open provider file ↗
        </a>
      ) : null}
    </div>
  )
}
