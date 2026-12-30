import type { BrandEdition, BrandKit, Project } from '@openheygen/contracts';
import type { StudioStore } from '@openheygen/studio-core';
import { brandFiles } from '../../lib/project-assets.ts';

export { brandFiles };

export const newKit = (name: string, colors: string[]): BrandKit =>
  ({ id: crypto.randomUUID(), name, colors: [...colors], logoAssetId: null, createdAt: Date.now(), revision: 1 });

export function edition({ previous, following, lastRevision, ...value }: BrandKit): BrandEdition {
  return { ...value, revision: value.revision ?? 1 };
}
export const copyKit = (kit: BrandKit): BrandKit => ({
  ...structuredClone(edition(kit)), ...newKit(('Copy of ' + kit.name).slice(0, 80), kit.colors),
  logoAssetId: kit.logoAssetId, updatedAt:Date.now()
});

export function pinBrand(project: Project, kit: BrandKit | null): Project {
  if (!kit) return { ...project, brandKitId: null, brandSnapshot: undefined, brandVersion: undefined };
  // The snapshot id also isolates the font cache from other revisions on screen.
  return { ...project, brandKitId: kit.id, brandVersion: kit.revision ?? 1,
    brandSnapshot: { ...structuredClone(edition(kit)), id: crypto.randomUUID() } };
}
type Patch = Partial<BrandEdition> | ((now: BrandKit) => Partial<BrandEdition>);
export type Edit = Patch | 'undo' | 'redo';
export function editKit(kit: BrandKit, edit: Edit): BrandKit {
  const current = edition(kit);
  const previous = kit.previous ?? [], following = kit.following ?? [];
  const lastRevision = kit.lastRevision ?? current.revision!;
  if (edit === 'undo') {
    const target = previous.at(-1);
    if (!target) return kit;
    return { ...target, previous: previous.slice(0, -1), following: [...following,current], lastRevision };
  }
  if (edit === 'redo') {
    const target = following.at(-1);
    if (!target) return kit;
    return { ...target, previous: [...previous,current], following: following.slice(0,-1), lastRevision };
  }
  return {
    ...current, ...(typeof edit === 'function' ? edit(kit) : edit),
    id: kit.id, createdAt: kit.createdAt, updatedAt: Date.now(), revision:lastRevision+1, lastRevision:lastRevision+1,
    previous: [...previous,current].slice(-30), following: []
  };
}
export async function changeKit(store: StudioStore, id: string, edit: Edit) {
  async function update() {
    const kit = await store.brandKits.get(id);
    if (!kit) throw Error('This kit was deleted. Return to Brand Systems and choose another.');
    const next = editKit(kit, edit);
    await store.brandKits.put(next);
    const retained = new Set(brandFiles(next));
    const unused = brandFiles(kit).filter(file => !retained.has(file));
    if (unused.length) {
      const { removeUnusedAssets } = await import('../common/projects.ts');
      await removeUnusedAssets(store, unused);
    }
  }
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request('brand:' + id, update);
  return update();
}
