/** Pictures for drawFrame, and small painted frames for thumbnails. */
import { FRAME_SIZE, type Avatar, type Project, type Scene } from '@openheygen/contracts';
import { assetKey, avatarKey, drawFrame, FrameVideo, layerTiming, visibleLayers, videoAt, isTakeCurrent, loadBrand, loadFrameFonts, sceneDuration, type FrameImages, type StudioStore } from '@openheygen/studio-core';
import { useApp } from '../services.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';

async function decode(store: StudioStore, assetId: string): Promise<HTMLImageElement | null> {
  const asset = await store.assets.get(assetId);
  if (!asset) return null;
  const url = URL.createObjectURL(asset.blob); const img = new Image(); img.src = url;
  try { await img.decode(); return img; } catch { return null; } finally { URL.revokeObjectURL(url); }
}
/** Pictures stay decoded while the studio is open. The object changes whenever one arrives, which triggers a repaint. */
export function useFrameImages(store: StudioStore, project: Project, avatars: Avatar[]): FrameImages {
  const cache = useRef(new Map<string, HTMLImageElement | null>());
  const [version, setVersion] = useState(0);
  const byKey = useMemo(() => {
    const photos = new Map(avatars.map((a) => [a.id, a.photoAssetId])); const keys = new Map<string, string>();
    project.scenes.forEach((s, i) => {
      const photo = photos.get(s.avatarId ?? ''); if (photo) keys.set(avatarKey(i), photo);
      if (s.background.kind === 'image') keys.set(assetKey(s.background.assetId), s.background.assetId);
      for (const e of s.elements) if (e.type === 'image') keys.set(assetKey(e.assetId), e.assetId);
    });
    return keys;
  }, [project.scenes, avatars]);
  useEffect(() => {
    for (const id of new Set(byKey.values())) if (!cache.current.has(id)) {
      cache.current.set(id, null);
      void decode(store, id).then((img) => { cache.current.set(id, img); if (img) setVersion((v) => v + 1); });
    }
  }, [store, byKey]);
  const text = useMemo(() => [...new Set(project.scenes.flatMap((s) => [s.script, ...s.elements.map((e) => (e.type === 'text' ? e.text : ''))]).join(''))].join(''), [project.scenes]);
  useEffect(() => { let live = true; void Promise.all([loadFrameFonts(text),loadBrand(store,project.brandKitId,project.brandSnapshot).catch(()=>undefined)]).then(() => { if (live) setVersion((v) => v + 1); }); return () => { live = false; }; }, [text,store,project.brandKitId,project.brandSnapshot]);
  return useMemo(() => ({ get: (key) => cache.current.get(byKey.get(key) ?? '') ?? undefined }), [byKey, version]);
}

const known = new WeakMap<Scene, boolean>();
/** The project without out-of-date takes, the same view of it that preview uses, so timings agree. */
export function useLiveProject(project: Project): Project {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true; const open = project.scenes.filter((s) => s.take && !known.has(s));
    if (open.length) void Promise.all(open.map(async (s) => { known.set(s, await isTakeCurrent(s)); })).then(() => { if (live) setVersion((v) => v + 1); });
    return () => { live = false; };
  }, [project.scenes]);
  return useMemo(() => (project.scenes.some((s) => s.take && known.get(s) === false) ? { ...project, scenes: project.scenes.map((s) => (known.get(s) === false ? { ...s, take: null } : s)) } : project), [project, version]);
}

// The stored poster is always the first frame. Refresh it from the source when a cut moves.
export function useVideoFrames(scene: Scene | undefined, at: number, posters: FrameImages, width: number): FrameImages {
  const {store} = useApp();
  const [still, set] = useState<{ scene: Scene; at: number; frames: Map<string, HTMLCanvasElement> }>();
  useEffect(() => {
    if (!scene || at < 0 || !scene.elements.some(e => e.type === 'image' && e.clipAssetId)) return;
    let cancelled = false;
    let current: FrameVideo | undefined;
    const timer = setTimeout(async () => {
      const frames = new Map<string, HTMLCanvasElement>();
      for (const layer of visibleLayers(scene, at)) {
        if (layer.type !== 'image' || !layer.clipAssetId) continue;
        try {
          const asset = await store.assets.get(layer.clipAssetId);
          if (cancelled) return;
          if (!asset) continue;
          const elapsed = at - layerTiming(scene, layer).from * sceneDuration(scene);
          const {offset} = videoAt(layer.video, elapsed);
          const video = current = new FrameVideo(asset.blob);
          if (!await video.seek(offset) || cancelled) continue;
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, width / Math.max(video.el.videoWidth,video.el.videoHeight));
          canvas.width = Math.max(1, Math.round(video.el.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.el.videoHeight * scale));
          canvas.getContext('2d')?.drawImage(video.el, 0, 0, canvas.width, canvas.height);
          frames.set('clip:' + layer.id, canvas);
        } catch { /* The poster remains available. Export reports missing or damaged assets. */ }
        finally { current?.destroy(); current = undefined; }
      }
      if (!cancelled) set({scene,at,frames});
    },80);
    return () => {cancelled = true; clearTimeout(timer); current?.destroy(); current = undefined;};
  },[scene,at,store,width]);
  return useMemo(() => still && still.scene===scene && still.at===at
    ? {get:key=>still.frames.get(key) ?? posters.get(key)} : posters, [scene,at,posters,still]);
}

/** One painted frame. Decorative: the button around it carries the name. */
export function Thumb({ project, index, images, width = 160 }: { project: Project; index: number; images: FrameImages; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width: w, height: h } = FRAME_SIZE[project.aspect]; const scene = project.scenes[index];
  const at = scene ? sceneDuration(scene) / 2 : 0;
  const frames = useVideoFrames(scene, at, images, width);
  useEffect(() => {
    // Wait for a pause in typing or dragging: every thumbnail is a full repaint.
    const t = setTimeout(() => { const ctx = ref.current?.getContext('2d'); if (ctx) drawFrame(ctx, project, index, at, frames); }, 80);
    return () => clearTimeout(t);
  }, [scene, project.captions, project.aspect, project.aiLabel, project.brandWatermark, index, at, frames]);
  return <canvas ref={ref} className="ed-thumb" width={width} height={Math.round((width * h) / w)} aria-hidden="true" />;
}
