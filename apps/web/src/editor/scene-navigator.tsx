import type { Scene, SceneNote } from '@openheygen/contracts';
import type { SceneProblem } from '@openheygen/studio-core';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { Popover } from './menu.tsx';

interface Props {
  scenes: Scene[];
  notes?: SceneNote[];
  problems: Map<string, SceneProblem[]>;
  selected: string;
  onSelect(id: string): void;
}

export function matchingScenes(scenes: Scene[], notes: SceneNote[], problems: Props['problems'], query: string, onlyProblems: boolean) {
  const terms = query.normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/u).filter(Boolean);
  const notesByScene = new Map<string, string[]>();
  for (const note of notes) {
    const list = notesByScene.get(note.sceneId) ?? [];
    list.push(note.text);
    notesByScene.set(note.sceneId, list);
  }
  return scenes.flatMap((scene, i) => {
    const warnings = problems.get(scene.id) ?? [];
    const haystack = [`Scene ${i + 1}`, scene.script, ...(notesByScene.get(scene.id) ?? []), ...warnings.map(w => w.message)].join(' ').normalize('NFKC').toLocaleLowerCase();
    return (!onlyProblems || warnings.length > 0) && terms.every(term => haystack.includes(term)) ? [{ scene, number: i + 1, warnings }] : [];
  });
}

export function SceneNavigatorResults({ scenes, notes = [], problems, selected, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const matches = matchingScenes(scenes, notes, problems, query, onlyProblems);
  return <div className="ed-form">
    <label>Find a scene <input type="search" value={query} placeholder="Scene, script, note or issue" onChange={e => setQuery(e.currentTarget.value)} /></label>
    <label><input type="checkbox" checked={onlyProblems} onChange={e => setOnlyProblems(e.currentTarget.checked)} /> Scenes with issues only</label>
    <p className="small muted" role="status">{matches.length} of {scenes.length} scenes</p>
    <ol className="ed-scene-results">
      {matches.map(({ scene, number, warnings }) => <li key={scene.id}>
        <button type="button" className="ed-item" aria-current={scene.id === selected} onClick={() => onSelect(scene.id)}>
          <span><strong>Scene {number}</strong>{scene.id === selected ? ' (current)' : ''}<br />
            {scene.script.trim().slice(0, 160) || 'No script'}
            {warnings.length > 0 && <><br /><span className="small">{warnings.map(w => w.message).join(' · ')}</span></>}
          </span>
        </button>
      </li>)}
    </ol>
    {matches.length === 0 && <p>No matching scenes.</p>}
  </div>;
}

export function SceneNavigator(props: Props) {
  return <Popover label="Find a scene" className="ed-chip" width={360} trigger={<Search size={16} />}>
    {close => <SceneNavigatorResults {...props} onSelect={id => { close(); props.onSelect(id); }} />}
  </Popover>;
}
