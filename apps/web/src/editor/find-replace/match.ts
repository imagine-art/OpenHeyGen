/** Plain-text search across scripts. What the user types is never treated as a pattern. */
import type { SceneElement } from '@openheygen/contracts';
import { layerTexts } from '@openheygen/studio-core';

export interface SearchOptions { matchCase: boolean; wholeWord: boolean }
export interface Hit { sceneId: string; scene: number; count: number; preview: string }

/** Letters, marks and digits of any script, so whole-word search also works outside English. */
const WORD = '[\\p{L}\\p{M}\\p{N}_]';
/** The same limits a project file allows. */
export const SCRIPT_LIMIT = 200_000;
export const TEXT_LIMIT = 20_000;

export function pattern(find: string, { matchCase, wholeWord }: SearchOptions): RegExp | null {
  if (!find) return null;
  const literal = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const source = wholeWord ? `(?<!${WORD})${literal}(?!${WORD})` : literal;
  return new RegExp(source, matchCase ? 'gu' : 'giu');
}

export interface Places { script: boolean; screen: boolean }
export interface Searchable { id: string; script: string; elements?: readonly SceneElement[] }

/** The pieces of one scene that hold words: what is spoken, and what is written on screen. */
function texts(scene: Searchable, places: Places): string[] {
  const written = places.screen ? (scene.elements ?? []).flatMap(layerTexts).filter(Boolean) : [];
  return places.script ? [scene.script, ...written] : written;
}

export function findHits(scenes: readonly Searchable[], find: string, options: SearchOptions, places: Places = { script: true, screen: true }): Hit[] {
  const search = pattern(find, options);
  if (!search) return [];
  return scenes.flatMap((scene, index) => {
    let count = 0;
    let preview = '';
    for (const text of texts(scene, places)) {
      const found = [...text.matchAll(search)];
      count += found.length;
      if (preview || !found.length) continue;
      const start = Math.max(0, found[0]!.index - 30);
      preview = (start ? '…' : '') + text.slice(start, found[0]!.index + find.length + 30).replace(/\s+/g, ' ');
    }
    return count ? [{ sceneId: scene.id, scene: index + 1, count, preview }] : [];
  });
}

export function replaceIn(script: string, find: string, replacement: string, options: SearchOptions): string {
  const search = pattern(find, options);
  // A function, so that "$&" and friends in the replacement stay as typed.
  return search ? script.replace(search, () => replacement) : script;
}
