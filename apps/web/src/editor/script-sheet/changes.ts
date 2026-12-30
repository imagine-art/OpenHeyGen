/** Works out what a reviewer changed, and puts the chosen changes into the project. */
import type { Project } from '@openheygen/contracts';
import { SCRIPT_LIMIT, TEXT_LIMIT } from '../find-replace/match.ts';
import type { EditorState } from '../state.ts';
import { passages, plain, type Passage, type SheetRow } from './rows.ts';

export interface SheetChange extends Passage {
  /** What the reviewer wrote. */
  next: string;
  /** Needs a decision: the text here is not the original in the sheet, or the reviewer left it empty. */
  check: 'edited' | 'empty' | null;
  /** This makes a finished scene out of date. */
  redo: boolean;
}
export interface Review { changes: SheetChange[]; /** Rows whose scene or layer is no longer in the project. */ gone: number; /** Rows that a reviewer added. */ added: number; /** Edits that the spreadsheet app damaged. They are never applied. */ damaged: { scene: number; part: string; why: NonNullable<SheetRow['damage']> }[] }

export function reviewSheet(project: Project, rows: readonly SheetRow[]): Review {
  const places = new Map(passages(project).map((passage) => [passage.id, passage]));
  const scenes = new Map(project.scenes.map((scene) => [scene.id, scene]));
  const seen = new Set<string>();
  const changes = new Map<string, SheetChange>();
  const damaged: Review['damaged'] = [];
  let gone = 0; let added = 0;
  for (const row of rows) {
    if (!row.id) { added++; continue; }
    if (seen.has(row.id)) throw new Error(`Two rows have the same ID (scene ${row.scene || 'unknown'}, ${row.part || 'unknown part'}). Keep one of them and import the sheet again.`);
    seen.add(row.id);
    const place = places.get(row.id);
    if (!place) { gone++; continue; }
    const next = plain(row.text); const now = plain(place.text);
    // Only what the reviewer touched counts. An old sheet must not bring back text that was changed here later.
    if (next === plain(row.original) || next === now) continue;
    if (row.damage) { damaged.push({ scene: place.scene, part: place.part, why: row.damage }); continue; }
    const limit = place.elementId ? TEXT_LIMIT : SCRIPT_LIMIT;
    if (next.length > limit) throw new Error(`The new text for scene ${place.scene} is too long. Use up to ${limit.toLocaleString('en')} characters.`);
    const scene = scenes.get(place.sceneId)!;
    changes.set(row.id, { ...place, next, check: !next ? 'empty' : now !== plain(row.original) ? 'edited' : null, redo: !place.elementId && !!scene.take && !scene.audioAssetId });
  }
  if (gone && gone === seen.size) throw new Error('This sheet belongs to another project. Open that project and import it there.');
  // In the order of the video, however the reviewer sorted the sheet.
  return { changes: [...places.keys()].flatMap((id) => changes.get(id) ?? []), gone, added, damaged };
}

/** One undo step. It goes through updateScene, so layers that are timed to words move with the script. Returns how many texts changed. */
export function applyChanges(state: EditorState, chosen: readonly SheetChange[]): number {
  const key = `script-sheet-${crypto.randomUUID()}`;
  for (const sceneId of new Set(chosen.map((change) => change.sceneId))) {
    const texts = new Map(chosen.filter((change) => change.sceneId === sceneId).map((change) => [change.elementId, change.next]));
    state.updateScene(sceneId, (scene) => ({
      ...scene, script: texts.get(null) ?? scene.script,
      elements: scene.elements.map((element) => (element.type === 'text' && texts.has(element.id) ? { ...element, text: texts.get(element.id)! } : element)),
    }), { key, hold: true });
  }
  return chosen.length;
}
