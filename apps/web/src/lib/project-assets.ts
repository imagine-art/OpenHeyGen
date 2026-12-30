import { workflowAssets } from './workflow-assets.ts';
import type { BrandKit, Project } from '@openheygen/contracts';
import { references, type StudioStore } from '@openheygen/studio-core';

export function brandFiles(kit: BrandKit) {
  return [...new Set([kit, ...kit.previous ?? [], ...kit.following ?? []].flatMap(k =>
    [...k.logoAssetId ? [k.logoAssetId] : [], ...k.assetIds ?? [], ...k.logoAssetIds ?? []]))];
}

export function projectAssetIds(p: Project): string[] {
  const ids = [p.music?.assetId, ...p.scenes.flatMap((s) => [
    s.audioAssetId, s.background.kind === 'image' ? s.background.assetId : null,
    ...s.elements.flatMap((e) => (e.type === 'image' ? [e.assetId,e.clipAssetId] : [])),
    ...(s.take?.segments.flatMap((t) => [t.audioAssetId, t.videoAssetId]) ?? []),
  ])];
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}
/** A cleaned recording may be used only while the recording it was made from is still there. */
export async function withOriginals(store: StudioStore, recordings: string[]): Promise<Set<string>> {
  const all = new Set(recordings);
  for (const id of all) { const from = (await store.assets.get(id))?.consent?.derivedFrom; if (from) all.add(from); }
  return all;
}
/**
 * Projects share assets after a copy, so an asset goes only when nothing points at it.
 * With a project id, earlier versions of its recordings, voices and scenes go too, even though no scene names them any more.
 */
export async function removeUnusedAssets(store: StudioStore, candidates: string[], projectId?: string): Promise<void> {
  const [projects, avatars, kits, videos] = await Promise.all([store.projects.list(), store.avatars.list(), store.brandKits.list(), store.exports.list()]);
  const made = projectId ? await store.ownedAssetIds(projectId) : [];
  const recordings = await withOriginals(store, [...projects.flatMap((p) => references(p).recordings), ...videos.flatMap((v) => v.permissions?.recordings ?? [])]);
  const used = new Set([...workflowAssets(), ...projects.flatMap(projectAssetIds), ...projects.flatMap(p => p.brandSnapshot ? brandFiles(p.brandSnapshot) : []), ...avatars.map((a) => a.photoAssetId), ...kits.flatMap(brandFiles), ...videos.map((v) => v.assetId), ...recordings]);
  for (const id of new Set([...candidates, ...made])) if (!used.has(id)) await store.assets.remove(id);
}
