import { useRef, useState, useEffect, useLayoutEffect, useMemo } from 'react';
import { Button, Notice } from '@openheygen/ui-theme';
import { FileVideo, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { captionColors, type Cue } from '../../modules/clipping/segments.ts';
import { inspect, useUrl, useRender, type Media } from '../../modules/common/files.tsx';
import { DraftBar, Example, useVideoInput, type MediaDraft } from '../../modules/common/media-draft.tsx';
import { convert } from '../../modules/common/convert.ts';
import { useToolDraft } from '../common/tool-draft.ts';
import { subtitles } from '../translate/timed.ts';
import { handVideo } from '../translate/transfer.ts';
import { canDivide, divide, combine } from '../translate/dubbing.ts';
import { download, fileName } from '../common/format.ts';
import { useTask } from '../common/use-task.ts';
import { Heading } from './tools.tsx';
import { CaptionTranscription } from './caption-transcribe.tsx';
import { captionFrames, captionIssue, captionSize, fonts, importCaptions, linePaint, newCaptions, savedLook,
  type CaptionSession, type CaptionLine } from './caption-track.ts';
import './caption-tool.css';
import { readUtf8 } from '../common/script-text.ts';

export { captionIssue };

export function CaptionTool() {
  const draft = useToolDraft('captions', newCaptions(null));
  const [choosing,choose] = useState(false);
  const media = choosing ? null : draft.value.media;
  const url = useUrl(media?.blob);
  const open = (media: Media, rows?: CaptionLine[]) => {
    (draft.value.media || draft.canUndo || draft.canRedo ? draft.set : draft.replace)(newCaptions(media, rows));
    choose(false);
  };
  const f = useVideoInput(open);
  if (!draft.ready || (media && !url)) return <p role="status">Opening captions…</p>;
  return (
    <>
      {f.input}
      {media ? (
        <CaptionEditor key={url} media={media} url={url} draft={draft} changeVideo={()=>choose(true)} />
      ) : (
        <section className="hp-split ht-split">
          <Heading title="Add captions to a video">
            Turn speech or a transcript into subtitles you can edit and download, or put them directly on your video.
          </Heading>
          <div className="hp-box ht-card">
            <button className="hp-drop" onClick={f.choose} {...f.drop}>
              <FileVideo />
              <b>Upload a video</b>MP4, MOV or WebM up to 512 MB
            </button>
            <Button onClick={f.library}>Choose from library</Button>
            {choosing && <Button onClick={()=>choose(false)}>Keep current video</Button>}
            <Example load={async (blob, name) => {
              const clip = await inspect(blob, name);
              open(clip, [
                { start: 0, end: 1.65, text: 'Take a quiet moment.' },
                { start: 1.65, end: clip.seconds, text: 'Listen to the waves, and breathe in the fresh sea air.' },
              ]);
            }}/>
            <small>
              Download SRT or WebVTT, or burn captions directly into an MP4 or WebM. Automatic transcription needs a
              model download.
            </small>
            {!choosing && (draft.canUndo || draft.canRedo || draft.error) && <DraftBar draft={draft}/>}
          </div>
        </section>
      )}
    </>
  );
}
function CaptionEditor({ media, url, draft, changeVideo }: {
  media: Media; url: string; draft: MediaDraft<CaptionSession>; changeVideo: () => void;
}) {
  const { rows, look, muted, native, aspect } = draft.value;
  const { style, height } = look;
  const [now, seek] = useState(draft.value.now),
    [playing, setPlaying] = useState(false),
    [failed, fail] = useState(false);
  const video = useRef<HTMLVideoElement>(null),
    list = useRef<HTMLDivElement>(null),
    overlay = useRef<HTMLCanvasElement>(null);
  const revision = useMemo(() => ({rows, look, aspect}), [rows, look, aspect]);
  const importTask = useTask(),
    transcription = useTask(), preset = useTask(), saved = savedLook.use(),
    job = useRender('Captioned video', revision);
  const issue = captionIssue(rows, media.seconds);
  const locked = job.busy || importTask.busy || transcription.busy || draft.saving;
  const size = captionSize(media, aspect);
  const paint = useMemo(() => linePaint(rows, look), [rows, look]);
  const snapshot = (current = draft.value): CaptionSession => {
    const el = video.current;
    const time = el?.readyState ? el.currentTime : now;
    const volume = el?.readyState ? el.volume : current.volume;
    const muted = el?.readyState ? el.muted : current.muted;
    const rate = el?.readyState ? el.playbackRate : current.rate;
    const scroll = list.current?.scrollTop ?? 0;
    return time === current.now && scroll === current.scroll && volume === current.volume
      && muted === current.muted && rate === current.rate
      ? current : {...current,now:time,scroll,volume,muted,rate};
  };
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = draft.value.scroll;
  }, [draft.value.scroll]);
  useLayoutEffect(() => {
    const el = video.current;
    if (!el?.readyState) return;
    if (el.volume !== draft.value.volume) el.volume = draft.value.volume;
    if (el.playbackRate !== (draft.value.rate ?? 1)) el.playbackRate = draft.value.rate ?? 1;
    if (el.paused && !el.seeking && Math.abs(el.currentTime - draft.value.now) > .0005) {
      el.currentTime = draft.value.now;
      seek(draft.value.now);
    }
  }, [draft.value.now,draft.value.volume,draft.value.rate]);
  const player = (patch: Partial<Pick<CaptionSession, 'native' | 'muted' | 'volume' | 'rate' | 'customize' | 'advanced'>>) =>
    draft.replace(current => ({ ...current, ...patch }));
  const rememberTime = (time: number) => {
    seek(time);
    draft.replace(current => current.now === time ? current : { ...current, now: time });
  };
  const group = useRef('');
  const update = (patch: Partial<CaptionSession>, key = '') => {
    const commit = key && key === group.current && !draft.canRedo && !draft.saved ? draft.replace : draft.set;
    group.current = key;
    if (commit === draft.set) draft.replace(snapshot);
    commit(current => ({ ...current, ...patch }));
  };
  const set = (rows: CaptionLine[]) => update({ rows });
  const appearance = (fields: Partial<typeof look>, key = '') => update({ look: { ...look, ...fields } }, key);
  const change = (i: number, patch: Partial<Cue>) => {
    const { start, end, text } = rows[i]!;
    update({ rows: rows.with(i, { start, end, text, ...patch }) }, i + '-' + Object.keys(patch)[0]);
  };
  const insertion = (time: number) => {
    if (rows.length >= 1000 || rows.some(row => row.start <= time && time < row.end)) return;
    // A transcript imported from plain text can contain sub-millisecond boundaries.
    const previous = rows.findLast(row => row.end <= time);
    const start = Math.max(previous?.end ?? 0, Math.floor(time * 1000) / 1000);
    const end = Math.min(start + 2, media.seconds, rows.find(row => row.start > time)?.start ?? Infinity);
    if (Math.round(end * 1000) > Math.round(start * 1000)) return {start, end, text:''};
  };
  useEffect(() => {
    const ctx = overlay.current?.getContext('2d');
    const el = video.current;
    if (!ctx || !el) return;
    let frame = 0;
    const draw = () => {
      ctx.clearRect(0, 0, size.width, size.height);
      paint(ctx, playing ? el.currentTime : now);
      if (playing) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [paint, playing, now, size.width, size.height]);
  const save = (ext: 'srt' | 'vtt' | 'txt') =>
    download(
      new Blob([ext === 'txt' ? rows.map(r => r.text).join('\n') : subtitles(rows, ext === 'vtt')],
        { type: ext === 'txt' ? 'text/plain' : ext === 'vtt' ? 'text/vtt' : 'application/x-subrip' }),
      fileName(media.name.replace(/\.[^.]+$/, ''), ext),
    );
  return (
    <section className="hp-split ht-split ht-captions" onBlurCapture={() => { group.current = ''; }}
      onPointerUp={() => { group.current = ''; }}>
      <div>
        <Heading title="Edit captions">
          {media.name} · {media.seconds.toFixed(2)} seconds
        </Heading>
        <DraftBar draft={draft} locked={locked} snapshot={snapshot} closeTo="#/tool"/>
        <div className="ht-player" style={{ maxWidth: Math.min(600, (400 * size.width) / size.height) }}>
          <video
            ref={video}
            src={url}
            style={{ aspectRatio: size.width + '/' + size.height, objectFit: 'cover' }}
            playsInline
            controls={native}
            muted={muted}
            onLoadedMetadata={e => {
              e.currentTarget.currentTime = draft.value.now;
              e.currentTarget.volume = draft.value.volume;
              e.currentTarget.playbackRate = draft.value.rate ?? 1;
            }}
            onRateChange={e => {
              const rate = e.currentTarget.playbackRate;
              if (rate !== (draft.value.rate ?? 1)) player({rate});
            }}
            onError={() => fail(true)}
            onVolumeChange={e => {
              const { muted: next, volume } = e.currentTarget;
              if (muted !== next || draft.value.volume !== volume) player({ muted: next, volume });
            }}
            onPlay={() => setPlaying(true)}
            onPause={e => { setPlaying(false); rememberTime(e.currentTarget.currentTime); }}
            onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
            onSeeked={(e) => rememberTime(e.currentTarget.currentTime)}
          />
          <canvas aria-hidden="true" ref={overlay} {...size} />
        </div>
        {failed && <Notice tone="danger">This video could not play. Change video and try another file.</Notice>}
        {!native && (
          <div className="ht-transport">
            <Button aria-label={playing ? 'Pause preview' : 'Play preview'} onClick={() => {
              if (playing) video.current?.pause();
              else void video.current?.play().catch(() => player({ native: true }));
            }}>
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </Button>
            <output>{now.toFixed(2)} s</output>
            <input type="range" aria-label="Video position" value={now} min={0} max={media.seconds} step=".001"
              onChange={e => { const t=e.target.valueAsNumber; seek(t); video.current!.currentTime=t; }} />
            <Button aria-label={muted ? 'Unmute preview' : 'Mute preview'} onClick={() => player({ muted: !muted })}>
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </Button>
          </div>
        )}
        <div className="ht-actions">
          <Button onClick={() => player({native: !native})}>{native ? 'Caption controls' : 'Browser controls'}</Button>
          <Button disabled={locked} onClick={() => { draft.replace(snapshot()); changeVideo(); }}>
            Change video
          </Button>
        </div>
        <CaptionTranscription media={media} task={transcription} locked={locked} onCues={set}
          language={draft.value.language} onLanguage={language => update({language})}
          advanced={draft.value.advanced ?? false} onAdvanced={advanced => player({advanced})}/>
      </div>
      <div className="hp-box ht-card">
        <fieldset disabled={locked}>
          <label>
            Import SRT, VTT or text
            <input
              type="file"
              accept=".srt,.vtt,.txt,.md"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f)
                  void importTask.run(async ({ signal }) => {
                    if (f.size > 2000000) throw Error('Choose subtitles up to 2 MB.');
                    const data = importCaptions(await readUtf8(f), f.name, media.seconds);
                    signal.throwIfAborted();
                    set(data);
                  });
              }}
            />
          </label>
          <div className="ht-pair">
            <label>
              Caption style
              <select value={style} onChange={e => {
                const index = Number(e.target.value);
                appearance({ style: index, color: captionColors[index - 1]! });
              }}>
                {['Subtle Gray', 'Shadow Mint', 'Subtle Cyan', 'Stamp Red', 'Retro Gold'].map((name, i) => (
                  <option value={i + 1} key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Video format
              <select value={aspect} onChange={e => update({ aspect: e.target.value as typeof aspect })}>
                <option value="original">Keep original size</option>
                <option value="9:16">9:16 Tall</option>
                <option value="1:1">1:1 Square</option>
                <option value="16:9">16:9 Wide</option>
              </select>
            </label>
          </div>
          {aspect !== 'original' && <small>Video fills the frame with a center crop. Output is {size.width} × {size.height}.</small>}
          <label>
            Caption position · {height}% down
            <input type="range" aria-label="Caption position" min="12" max="92" value={height}
              onChange={e => appearance({ height: e.target.valueAsNumber }, 'height')} />
          </label>
          <details className="ht-caption-look" open={draft.value.customize}
            onToggle={e => {
              if (e.currentTarget.open !== draft.value.customize) player({customize: e.currentTarget.open});
            }}>
            <summary>Font, color and animation</summary>
            <div className="ht-pair">
              <label>Font
                <select value={look.font} onChange={e => appearance({ font: e.target.value })}>
                  {fonts.map((font, i) => <option key={font} value={font}>
                    {['Sans serif', 'Serif', 'Monospace', 'Handwriting'][i]}
                  </option>)}
                </select>
              </label>
              <label>Text color
                <input type="color" value={look.color} onChange={e => appearance({ color: e.target.value }, 'color')}/>
              </label>
            </div>
            <label>Text size · {Math.round(look.scale * 100)}%
              <input type="range" min=".6" max="2" step=".05" aria-label="Text size" value={look.scale}
                onChange={e => appearance({ scale: e.target.valueAsNumber }, 'scale')}/>
            </label>
            <label className="pg-choice">
              <input type="checkbox" checked={look.wordMode} onChange={e => appearance({ wordMode: e.target.checked })}/>
              Show one word at a time
            </label>
            {look.wordMode && <small>Words use speech timing when available. Edited or imported lines use even spacing.</small>}
            <div className="ht-actions">
              <Button onClick={() => void preset.run(async () => savedLook.set(look))}>Save my style</Button>
              {saved && (JSON.stringify(saved) === JSON.stringify(look) ?
                <small role="status">Style saved in this browser</small> :
                <Button onClick={() => update({ look: saved })}>Apply my style</Button>)}
            </div>
            {preset.error && <Notice tone="danger">{preset.error}</Notice>}
          </details>
          <div className="ht-cues" ref={list}>
            {rows.map((c, i) => (
              <article key={i} data-active={c.start <= now && now < c.end}>
                <div className="ht-pair">
                  {(['start', 'end'] as const).map((k) => (
                    <label key={k}>
                      {k === 'start' ? 'Start' : 'End'} (s)
                      <input
                        aria-label={k + ' ' + (i + 1)}
                        type="number"
                        min="0"
                        step=".001"
                        value={Number.isFinite(c[k]) ? c[k] : ''}
                        onChange={(e) => change(i, { [k]: e.target.valueAsNumber })}
                      />
                    </label>
                  ))}
                </div>
                {c.review?.length ? <small>Check the recording for “{c.review.join('”, “')}”.</small> : null}
                <textarea
                  rows={2}
                  aria-label={'Caption ' + (i + 1)}
                  value={c.text}
                  dir="auto"
                  maxLength={1000}
                  onChange={(e) => change(i, { text: e.target.value })}
                />
                <div className="ht-actions">
                  <Button
                    disabled={!Number.isFinite(c.start) || c.start < 0 || c.start >= media.seconds}
                    onClick={() => {
                      video.current!.currentTime = c.start;
                    }}
                  >
                    Seek
                  </Button>
                  <Button
                    disabled={rows.length >= 1000 || !(c.end - c.start >= 0.2) || !canDivide(c.text)}
                    onClick={() => set(divide(rows.with(i, { start: c.start, end: c.end, text: c.text }), i))}
                  >
                    Split
                  </Button>
                  <Button
                    disabled={i + 1 === rows.length || !(c.end <= rows[i + 1]!.start)}
                    onClick={() => set(combine(rows.with(i, { start: c.start, end: c.end, text: c.text }), i))}
                  >
                    Merge next
                  </Button>
                  <Button onClick={() => set(rows.filter((r) => r !== c))}>Delete</Button>
                </div>
              </article>
            ))}
          </div>
          <Button
            disabled={!insertion(now)}
            onClick={() => {
              video.current?.pause();
              const cue = insertion(video.current?.currentTime ?? now);
              if (!cue) return;
              const next = [...rows, cue].sort((a, b) => a.start - b.start);
              set(next);
              requestAnimationFrame(() => list.current?.querySelectorAll('textarea')[next.indexOf(cue)]?.focus());
            }}
          >
            Add caption at playhead
          </Button>
          {issue && <Notice tone="warn">{issue}</Notice>}
          {importTask.error && <Notice tone="danger">{importTask.error}</Notice>}
          {size.width * size.height > 3840 * 2160 &&
            <Notice tone="warn">Choose a smaller video format above to export a video up to 4K.</Notice>}
          <div className="ht-actions">
            {[false, true].map((mp4) => (
              <button
                className={mp4 ? 'hg-btn-cyan' : 'hg-btn-soft'}
                disabled={!rows.length || !!issue || size.width * size.height > 3840 * 2160}
                key={String(mp4)}
                onClick={() =>
                  void job.render((signal, tick) =>
                    convert(media, { ...size, mp4, paint, paintTimes:captionFrames(rows,look.wordMode) }, signal, tick),
                  )
                }
              >
                Export {mp4 ? 'MP4' : 'WebM'}
              </button>
            ))}
          </div>
          <div className="ht-actions">
            {(['srt', 'vtt', 'txt'] as const).map(ext =>
              <Button key={ext} disabled={!rows.length || !!issue} onClick={() => save(ext)}>
                Download {ext.toUpperCase()}
              </Button>)}
            <Button disabled={!rows.length || !!issue || rows.length > 1000} onClick={async () => {
              if (await draft.save(snapshot())) handVideo(media, undefined, subtitles(rows, true));
            }}>Save and translate captions</Button>
          </div>
          <small>
            Video exports include styling. SRT and VTT keep the text and timing. TXT contains just the words.
            Check timing on plain text imports. Try WebM if MP4 export fails.
          </small>
        </fieldset>
        {job.status}
      </div>
    </section>
  );
}
