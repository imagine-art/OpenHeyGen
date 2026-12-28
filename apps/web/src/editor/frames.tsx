/** Pictures for drawFrame, and small painted frames for thumbnails. */
import { FRAME_SIZE, type Avatar, type Project, type Scene } from '@openheygen/contracts';
import { assetKey, avatarKey, drawFrame, isTakeCurrent, loadFrameFonts, type FrameImages, type StudioStore } from '@openheygen/studio-core';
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
  useEffect(() => { let live = true; void loadFrameFonts(text).then(() => { if (live) setVersion((v) => v + 1); }); return () => { live = false; }; }, [text]);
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

/** One painted frame. Decorative: the button around it carries the name. */
export function Thumb({ project, index, images, width = 160 }: { project: Project; index: number; images: FrameImages; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width: w, height: h } = FRAME_SIZE[project.aspect]; const scene = project.scenes[index];
  useEffect(() => {
    // Wait for a pause in typing or dragging: every thumbnail is a full repaint.
    const t = setTimeout(() => { const ctx = ref.current?.getContext('2d'); if (ctx) drawFrame(ctx, project, index, 0.01, images, { still: true }); }, 80);
    return () => clearTimeout(t);
  }, [scene, project.captions, project.aspect, index, images]);
  return <canvas ref={ref} className="ed-thumb" width={width} height={Math.round((width * h) / w)} aria-hidden="true" />;
}
