/** Adds what a backup holds. Nothing already in this browser is replaced, so restoring twice is safe. */
import type { Asset, AssetKind, Avatar, BrandEdition, BrandFont, BrandKit, ExportedVideo, FontRole, Project } from '@openheygen/contracts';
import type { Collection, StoredBoard, StudioStore } from '@openheygen/studio-core';
import { items, key, line, when, type Item } from '../../common/local.ts';
import { readTerms, termStore } from '../../glossary/terms.ts';
import { folderStore, readFolders } from '../../projects/folders.ts';
import { parseProjectData } from '../../projects/project-file.ts';
import { collections } from '../../videos/collections.tsx';
import { loadLiked, saveLiked } from '../../voices/tags.ts';
import { BACKUP_FORMAT, BACKUP_VERSION } from './create.ts';
import { damagedBackup, unpack } from './format.ts';

export interface Restored { added: number; kept: number; skipped: number }

const KINDS: readonly AssetKind[] = ['image', 'audio', 'video'];
/** Same rule as project files: no SVG or HTML can enter as a picture. */
const TYPES: Record<AssetKind, RegExp> = { image: /^image\/(png|jpeg|webp|gif|avif|bmp)$/, audio: /^(audio\/.*)?$/, video: /^(video\/.*)?$/ };

async function add<T extends { id: string }>(target: Collection<T>, value: T, total: Restored): Promise<void> {
  if (await target.get(value.id)) { total.kept++; return; }
  await target.put(value);
  total.added++;
}

function merge<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const ids = new Set(current.map((x) => x.id));
  return [...current, ...incoming.filter((x) => !ids.has(x.id))];
}

export async function restoreBackup(store: StudioStore, file: Blob): Promise<Restored> {
  const source = await unpack(file);
  const root = source.manifest as Item | null;
  if (root?.format !== BACKUP_FORMAT) throw damagedBackup();
  if (typeof root.version !== 'number' || root.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app. Reload the page to update, then try again.');
  const total: Restored = { added: 0, kept: 0, skipped: 0 };

  // Read every file slice first, so a damaged backup changes nothing.
  const assets: Asset[] = [];
  for (const raw of items(root.assets)) {
    const blob = source.take(raw.size, raw.type);
    const kind = KINDS.find((k) => k === raw.kind);
    if (!kind || !key(raw.id) || !TYPES[kind].test(blob.type)) { total.skipped++; continue; }
    const { size: _size, type: _type, consent: _consent, ...rest } = raw;
    assets.push({ ...(rest as unknown as Asset), id: key(raw.id), kind, name: line(raw.name, 1000), createdAt: when(raw.createdAt), blob });
  }
  const edition = (raw: Item): BrandEdition => {
    const fonts: Partial<Record<FontRole, BrandFont>> = {};
    for (const [role, font] of Object.entries((raw.fonts ?? {}) as Record<string, Item | null>)) {
      const { size, type, ...rest } = font ?? {};
      fonts[role as FontRole] = { ...(rest as unknown as BrandFont), ...(size === undefined ? {} : { file: source.take(size, type) }) };
    }
    return {
      ...(raw as unknown as BrandEdition), id: key(raw.id), name: line(raw.name, 200), fonts,
      colors: Array.isArray(raw.colors) ? raw.colors.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c)) : [],
    };
  };
  const kits: BrandKit[] = items(root.brandKits).map((raw) => ({ ...edition(raw), previous: items(raw.previous).map(edition), following: items(raw.following).map(edition) }));
  const projects = items(root.projects).map((entry) => ({ entry, brandSnapshot: items([entry.brandSnapshot]).map(edition)[0] }));
  source.finish();

  for (const asset of assets) await add(store.assets, asset, total);

  const avatars: Avatar[] = items(root.avatars).filter((a) => key(a.id) && key(a.photoAssetId)).map((a) => ({
    ...(a as unknown as Avatar), name: line(a.name, 200),
    // As with project files, permission is never taken from a file. The user confirms it again here.
    consent: { basis: 'permission', attestedAt: 0 },
  }));
  for (const avatar of avatars) await add(store.avatars, avatar, total);
  for (const kit of kits) if (kit.id) await add(store.brandKits, kit, total);

  const stubs = assets.map(({ id, kind }) => ({ id, kind, name: '', type: kind === 'image' ? 'image/png' : '', data: '' }));
  const people = avatars.map(({ id, name, photoAssetId }) => ({ id, name, photoAssetId }));
  for (const { entry, brandSnapshot } of projects) {
    let project: Project;
    const saved = entry.project as Item | null;
    try {
      const cast = new Set(items(saved?.scenes).map((s) => s.avatarId));
      project = parseProjectData({ format: 'talking-video-project', version: 1, project: entry.project, assets: stubs, avatars: people.filter((p) => cast.has(p.id)) }).project;
    } catch { total.skipped++; continue; }
    await add(store.projects, {
      ...project,
      ...(key(entry.folderId) ? { folderId: key(entry.folderId) } : {}),
      // A video keeps the brand it was made with, even after the kit itself is gone.
      brandKitId: brandSnapshot || kits.some((k) => k.id === entry.brandKitId) ? key(entry.brandKitId) || null : null,
      ...(brandSnapshot ? { brandSnapshot, brandVersion: brandSnapshot.revision ?? 1 } : {}),
      ...(entry.template === true ? { template: true } : {}),
      // Which template a version belongs to, and its number. Without them every version comes back as a separate "version 1".
      ...(key(saved?.templateSeries) ? { templateSeries: key(saved?.templateSeries) } : {}),
      ...(Number.isSafeInteger(saved?.templateRevision) && (saved?.templateRevision as number) > 0 ? { templateRevision: saved?.templateRevision as number } : {}),
      ...(when(entry.trashedAt) ? { trashedAt: when(entry.trashedAt) } : {}),
    }, total);
  }
  const have = new Set(assets.map((a) => a.id));
  for (const raw of items(root.exports)) {
    if (!key(raw.id) || !have.has(key(raw.assetId))) { total.skipped++; continue; }
    await add(store.exports, { ...(raw as unknown as ExportedVideo), title: line(raw.title, 1000) }, total);
  }
  for (const raw of items(root.storyboards)) {
    if (!key(raw.id)) { total.skipped++; continue; }
    await add(store.storyboards, { ...(raw as unknown as StoredBoard), title: line(raw.title, 1000), createdAt: when(raw.createdAt) }, total);
  }

  // These lists are checked again every time they are read.
  const lists = (root.lists ?? {}) as Item;
  folderStore.set(readFolders(merge(folderStore.get(), readFolders(lists.folders))));
  termStore.set(readTerms(merge(termStore.get(), readTerms(lists.terms))));
  collections.set(merge(collections.get(), items(lists.collections) as never));
  const liked = Array.isArray(lists.liked) ? lists.liked.filter((v): v is string => typeof v === 'string') : [];
  saveLiked([...new Set([...loadLiked(), ...liked])]);
  return total;
}
