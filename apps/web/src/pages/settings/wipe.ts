import { clear } from 'idb-keyval';
import { clearLocalVoices } from '../../lib/voice/local.ts';
import { clearMediaDrafts } from '../../modules/common/edits.tsx';
import { clearToolDrafts } from '../common/tool-draft.ts';
import type { StudioStore } from '@openheygen/studio-core';

const PREFIX = 'ov.';
export async function wipeAll(store: StudioStore): Promise<void> {
  // Keys go first: if deleting files fails half-way, no secret is left behind.
  for (const area of [localStorage, sessionStorage]) for (const key of Object.keys(area)) if (key.startsWith(PREFIX)) area.removeItem(key);
  localStorage.removeItem('voice-defaults-v1');
  // A bare clear() empties the shared key-value store: Model studio drafts and results, and saved template choices.
  await Promise.all([clearToolDrafts(), clearMediaDrafts(), clearLocalVoices(), clear()]);
  for (const collection of [store.projects, store.storyboards, store.exports, store.avatars, store.brandKits, store.assets, store.jobs]) for (const { id } of await collection.list()) await collection.remove(id);
}
