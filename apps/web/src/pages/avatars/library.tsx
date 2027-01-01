import type { Avatar } from '@openheygen/contracts';
import { Notice } from '@openheygen/ui-theme';
import Fuse from 'fuse.js';
import { Star } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { watchReview } from '../../modules/remix/grants.ts';
import { useApp } from '../../services.tsx';
import { key, localValue } from '../common/local.ts';
import { messageOf } from '../common/use-task.ts';
import { reviewLook, type LookReview } from './appearance.ts';
import './library.css';

const favorites = localValue('ov.avatar.favorites', raw => Array.isArray(raw) ? raw.map(key).filter(Boolean) : []);

export function useLookReview(avatar: Avatar) {
  const { store } = useApp();
  const key = JSON.stringify([avatar.id, avatar.photoAssetId, avatar.createdAt, avatar.consent.attestedAt]);
  const [state, set] = useState<{key: string; review?: LookReview; error?: string}>();
  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    void reviewLook(store, avatar).then(review => {
      if (!active) return;
      set({key, review});
      stop = watchReview(store, review, () => {
        stop?.();
        set({key, error: 'A portrait or its permission changed. Reopen the look to review it.'});
      });
    }).catch(error => { if (active) set({key, error: messageOf(error)}); });
    return () => { active = false; stop?.(); };
  }, [store, key]);
  return state?.key === key ? state : undefined;
}

/** Do not mount the editor, webcam or provider connection before approval.
 * Unmounting also aborts active generation when a parent look is withdrawn. */
export function LookEditor({avatar, close, children}: {
  avatar: Avatar; close: () => void; children: (review: LookReview) => ReactNode;
}) {
  const state = useLookReview(avatar);
  if (!state) return <p role="status">Checking portrait permissions…</p>;
  if (!state.review?.editable) return <Notice tone="warn">
    {state.error || 'Allow edited versions of this portrait first.'}{' '}
    <a href="#/avatars" onClick={close}>Avatars → Permissions</a>
  </Notice>;
  return children(state.review);
}

export function searchPeople<T extends { name: string; id: string }>(people: T[], query: string) {
  if (!query.trim()) return people;
  return new Fuse(people, {keys: ['name', 'voice.name'], threshold: .3, ignoreLocation: true, ignoreDiacritics: true})
    .search(query.trim()).map(match => match.item);
}

export function useFavorites() {
  const saved = favorites.use();
  const [only, setOnly] = useState(false);
  return {
    matches: (item: { id: string }) => !only || saved.includes(item.id),
    only, setOnly,
    filter: <button type="button" className="ppl-pill" aria-pressed={only} onClick={() => setOnly(!only)}>
      <Star size={15} fill={only ? 'currentColor' : 'none'} /> Favorites
    </button>,
  };
}

/** A bundled portrait gets a new ID when it is saved, so its star has to move with it. */
export function moveFavorite(from: string, to: string) {
  const ids = favorites.get();
  if (ids.includes(from)) favorites.set(ids.map(id => id === from ? to : id));
}

export function Favorite({ person }: { person: { id: string; name: string } }) {
  const active = favorites.use().includes(person.id);
  const { toast } = useApp();
  return <button type="button" className="avatar-star" aria-pressed={active} aria-label={'Favorite ' + person.name}
    onClick={() => {
      try {
        const ids = new Set(favorites.get());
        if (ids.has(person.id)) ids.delete(person.id);
        else ids.add(person.id);
        favorites.set([...ids]);
      } catch (error) { toast(messageOf(error)); }
    }}>
    <Star size={17} fill={active ? 'currentColor' : 'none'} />
  </button>;
}
