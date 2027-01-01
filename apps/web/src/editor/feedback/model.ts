import type { Project, SceneNote } from '@openheygen/contracts';

export type Filter = 'all' | 'open' | 'resolved';
export type Kind = 'all' | 'comment' | 'note';
export interface Thread { sceneNumber: number; root: SceneNote; replies: SceneNote[]; kind: Exclude<Kind,'all'>; }

export function feedbackThreads(project: Pick<Project,'scenes' | 'notes'>): Thread[] {
  const sceneNumbers = new Map(project.scenes.map((scene, i) => [scene.id, i+1]));
  const notes = (project.notes ?? []).filter(n => sceneNumbers.has(n.sceneId));
  const roots = notes.filter(n => !n.replyTo);
  const children = new Map<string, SceneNote[]>();
  const rootById = new Map(roots.map(n=>[n.id,n]));
  for (const note of notes) {
    if (!note.replyTo) continue;
    const root = rootById.get(note.replyTo);
    if (!root || root.sceneId !== note.sceneId || !root.author || !note.author) continue;
    const group = children.get(note.replyTo) ?? [];
    group.push(note); children.set(note.replyTo, group);
  }
  return roots.map(root=>({sceneNumber:sceneNumbers.get(root.sceneId)!, root, replies:children.get(root.id) ?? [], kind: (root.author ? 'comment' : 'note') as Thread['kind']}))
    .sort((a,b)=>a.sceneNumber-b.sceneNumber || a.root.createdAt-b.root.createdAt);
}
export function filterThreads(threads: Thread[], status: Filter, kind: Kind, query: string) {
  const terms = query.normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/u).filter(Boolean);
  return threads.filter(thread => {
    if (status === 'open' && thread.root.done || status === 'resolved' && !thread.root.done || kind !== 'all' && thread.kind !== kind) return false;
    const words = [`scene ${thread.sceneNumber}`, ...[thread.root,...thread.replies].flatMap(n=>[n.author ?? '', n.text])].join(' ').normalize('NFKC').toLocaleLowerCase();
    return terms.every(t=>words.includes(t));
  });
}
/** Only thread roots are resolvable; replies retain their original data. */
export function resolveRoots(notes: SceneNote[], ids: ReadonlySet<string>, done: boolean) {
  const updated = notes.map(note => !note.replyTo && ids.has(note.id) && note.done !== done ? {...note, done} : note);
  return updated.every((n,i)=>n===notes[i]) ? notes : updated;
}
