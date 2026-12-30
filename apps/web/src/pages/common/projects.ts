import { changeProject, nextRevision } from '../../lib/project-change.ts';
import { projectAssetIds, removeUnusedAssets, withOriginals } from '../../lib/project-assets.ts';
import { startBrand } from '../brand/policy.ts';
import { brandFiles } from '../brand/kits.ts';
import type { Aspect, ExportedVideo, Project, Scene, VoiceChoice } from '@openheygen/contracts';
import { createProject, createScene, hasConsent, isSilentScene, takeResolution, type StudioStore } from '@openheygen/studio-core';
import { go } from '../../router.ts';
import type { Settings } from '../../settings.ts';

export { projectAssetIds, removeUnusedAssets };

export interface Draft { title?: string; aspect?: Aspect; scripts?: string[]; avatarId?: string | null; voice?: VoiceChoice | null }
export function draftProject({ title = 'Untitled Video', aspect = '16:9', scripts = [], avatarId = null, voice = null }: Draft): Project {
  return { ...createProject(aspect, title), scenes: (scripts.length ? scripts : ['']).map((script) => ({ ...createScene(), script, avatarId, voice })) };
}
/** A presenter saved in a draft can be deleted or lose permission in another tab. */
export async function openDraft(store: StudioStore, draft: Draft, start?: 'audio' | 'captions'): Promise<void> {
  const avatar = draft.avatarId && await store.avatars.get(draft.avatarId);
  const avatarId = avatar && hasConsent(avatar) ? avatar.id : null;
  await openNew(store, draftProject({ ...draft, avatarId }), start);
}

export async function openNew(store: StudioStore, project: Project, start?: 'audio' | 'captions'): Promise<void> {
  await store.projects.put(await startBrand(store, project));
  go('studio/' + project.id + (start ? '?start=' + start : ''));
}
export function duplicateProject(project: Project): Project {
  if (project.trashedAt) throw new Error('This project is in the trash. Restore it first, then duplicate it.');
  const now = Date.now();
  return { ...structuredClone(project), id: crypto.randomUUID(), title: `Copy of ${project.title}`, createdAt: now, updatedAt: now };
}
export function templateCopy(project:Project, title=project.title):Project {
 const copy=duplicateProject(project);
 return {...copy, title, template:true, folderId:null, notes:[], scenes:copy.scenes.map(s=>({...s,take:null}))};
}
/**
 * After a video is deleted. A saved video holds on to the recordings it was made with, because their
 * permission is checked on every download. Without its project, those recordings go with it.
 */
export async function removeVideoFiles(store: StudioStore, video: ExportedVideo): Promise<void> {
  const project = await store.projects.get(video.projectId);
  const recordings = project ? [] : await withOriginals(store, video.permissions?.recordings ?? []);
  await removeUnusedAssets(store, [video.assetId, ...recordings]);
}
/** Changes where projects are kept, or their name. Reads each one again first, so newer edits from the studio are not lost. */
export async function patchProjects(store: StudioStore, ids: string[], patch: Partial<Pick<Project, 'title' | 'folderId' | 'trashedAt' | 'updatedAt'>>): Promise<void> {
  for (const id of new Set(ids)) await changeProject(store, id, p => {
    if (!p) return;
    return { ...p, ...patch, updatedAt: nextRevision(p.updatedAt, patch.updatedAt) };
  });
}
/** Only for projects that are in the trash. Exported videos stay. */
export async function deleteForEver(store: StudioStore, ids: string[]): Promise<void> {
  for (const id of ids) {
    let candidates: string[] | undefined;
    await changeProject(store, id, p => {
      if (!p?.trashedAt) return;
      candidates = projectAssetIds(p);
      return null;
    });
    if (candidates) await removeUnusedAssets(store, candidates, id);
  }
}
export interface TakeInputs { resolution: Settings['resolution']; provider: string }
/** The settings a take was made with, or null when the scene has changed since. */
export async function takeInputs(scene: Scene): Promise<TakeInputs | null> {
  if (!scene.take) return null;
  const resolution = await takeResolution(scene);
  return resolution && { resolution, provider: scene.take.talkingPhotoProviderId ?? '' };
}
/** Explicitly timed scenes need no narration. All others need a current take. */
export async function isReady(p: Project): Promise<boolean> {
  return p.scenes.length > 0 && (await Promise.all(p.scenes.map(s => isSilentScene(s) || takeInputs(s)))).every(Boolean);
}
