import type { Project, Scene, SceneTake, TextElement } from '@openheygen/contracts';
import type { StudioStore } from '@openheygen/studio-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, move, resize } from './geometry.ts';
import { type EditorState, openProject } from './state.ts';

const text = (id: string): TextElement => ({ id, name: id, type: 'text', text: id, color: '#000', size: 40, weight: 600, align: 'left', x: 0, y: 0, w: 0.5, h: 0.1, from: 0, to: 1 });
const scene = (id: string, script = ''): Scene => ({ id, script, avatarId: null, voice: null, audioAssetId: null, motionPrompt: '', background: { kind: 'color', color: '#fff' }, layout: { mode: 'full', radius: 0, x: 0.5, y: 0.5, scale: 1 }, elements: [text(`${id}-t`)], take: null });
const project = (): Project => ({ schemaVersion: 1, id: 'p', title: 'T', aspect: '16:9', scenes: [scene('a'), scene('b')], captions: { enabled: true, styleId: 'x', y: 0.8 }, music: null, brandKitId: null, createdAt: 1, updatedAt: 1 });
const take = (inputHash: string): SceneTake => ({ inputHash, segments: [], words: [], durationSec: 1, createdAt: 1, talkingPhotoProviderId: null });

function memoryStore() {
  const rows = new Map<string, Project>([['p', project()]]);
  const store = { projects: {
    get: async (id: string) => rows.get(id), put: async (p: Project) => { rows.set(p.id, p); }, remove: async (id: string) => { rows.delete(id); }, list: async () => [...rows.values()],
  }, subscribe: () => () => {} } as unknown as StudioStore;
  return { store, rows };
}
let rows: Map<string, Project>; let store: StudioStore; let state: EditorState;
const current = () => state.getSnapshot();
beforeEach(async () => { ({ rows, store } = memoryStore()); state = (await openProject(store, 'p'))!; });

describe('history', () => {
  it('saves a drag as one undo step and clears timing on recording replacement', async () => {
    const first = { durationSec: 1, ranges: [{ start: 0.1, end: 0.8 }] };
    const second = { durationSec: 1, ranges: [{ start: 0.2, end: 0.8 }] };
    state.updateScene('a', { audioAssetId: 'voice', script: 'Hi.', take: take('paid') });
    state.updateScene('a', { captionTiming: first }, { key: 'drag', hold: true });
    state.updateScene('a', { captionTiming: second }, { key: 'drag', hold: true });
    await state.flush();
    expect((await openProject(store, 'p'))!.getSnapshot().project.scenes[0]!.captionTiming).toEqual(second);
    state.undo();
    expect(current().project.scenes[0]!.captionTiming).toBeNull();
    state.redo();
    state.updateScene('a', { audioAssetId: 'another' });
    expect(current().project.scenes[0]!.captionTiming).toBeNull();
    state.undo();
    expect(current().project.scenes[0]!).toMatchObject({ captionTiming: second, take: { inputHash: 'paid' } });
  });
  it('merges typing into one step, and starts a new step after a pause', () => {
    vi.useFakeTimers();
    try {
      for (const s of ['H', 'He', 'Hey']) state.updateScene('a', { script: s }, { key: 'script:a' });
      vi.advanceTimersByTime(1500);
      state.updateScene('a', { script: 'Hey you' }, { key: 'script:a' });
      state.undo(); expect(current().project.scenes[0]!.script).toBe('Hey');
      state.undo(); expect(current().project.scenes[0]!.script).toBe('');
      expect(current().canUndo).toBe(false);
      state.redo(); state.redo(); expect(current().project.scenes[0]!.script).toBe('Hey you');
      expect(current().canRedo).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it('drops redo after a new edit, and ignores edits that change nothing', () => {
    state.updateScene('a', { script: 'one' }); state.undo(); state.updateScene('a', { script: 'two' });
    expect(current().canRedo).toBe(false);
    state.moveScene('a', -1);
    state.undo(); expect(current().canUndo).toBe(false);
  });
  it('never loses a paid take to undo', () => {
    const before = current().project.scenes[0]!;
    state.updateScene('a', { background: { kind: 'color', color: '#000' } });
    state.setTake('a', before, take('h1'));
    state.undo(); expect(current().project.scenes[0]!).toMatchObject({ background: { color: '#fff' }, take: { inputHash: 'h1' } });
  });
  it('gives each script its own take back on undo', () => {
    state.setTake('a', current().project.scenes[0]!, take('old'));
    state.updateScene('a', { script: 'new' });
    state.setTake('a', current().project.scenes[0]!, take('new'));
    state.undo(); expect(current().project.scenes[0]!.take!.inputHash).toBe('old');
    state.redo(); expect(current().project.scenes[0]!.take!.inputHash).toBe('new');
  });
});

describe('scenes and selection', () => {
  it('selects a neighbour when the selected scene goes, and keeps the last scene', () => {
    state.select('b'); state.removeScene('b'); expect(current().sceneId).toBe('a');
    state.removeScene('a'); expect(current().project.scenes).toHaveLength(1);
  });
  it('clears the selection when the element is gone after undo', () => {
    state.addElements('a', [text('n')]); expect(current().elementId).toBe('n');
    state.undo(); expect(current().elementId).toBeNull();
  });
  it('moves a layer in the paint order, and ignores places that do not exist', () => {
    state.addElements('a', [text('n'), text('m')]); const ids = () => current().project.scenes[0]!.elements.map((e) => e.id);
    state.moveElement('a', 'm', 0); expect(ids()).toEqual(['m', 'a-t', 'n']); state.undo(); expect(ids()).toEqual(['a-t', 'n', 'm']);
    state.moveElement('a', 'm', 3); state.undo(); expect(ids()).toEqual(['a-t']);
  });
  it('keeps notes in undo, and deletes them with their scene', () => {
    const note = { id: 'n', sceneId: 'b', text: 'Check', createdAt: 1, done: false };
    state.setNotes((notes) => [...notes, note]); state.setNotes((notes) => notes.map((n) => ({ ...n, done: true }))); state.undo(); expect(current().project.notes).toEqual([note]);
    state.removeScene('b'); expect(current().project.notes).toEqual([]); state.undo(); expect(current().project.notes).toEqual([note]);
  });
  it('inserts after the given scene', () => {
    state.addScene(scene('c'), 'a'); expect(current().project.scenes.map((s) => s.id)).toEqual(['a', 'c', 'b']);
  });
});

describe('saving', () => {
  it('saves, then reports saved', async () => {
    state.updateScene('a', { script: 'hi' }); expect(current().save).toBe('unsaved');
    await state.flush(); expect(current().save).toBe('saved'); expect(rows.get('p')!.scenes[0]!.script).toBe('hi');
    expect(rows.get('p')!.updatedAt).toBeGreaterThan(1);
  });
  it('checks for external edits on an explicit save with no pending edits', async () => {
    const other = (await openProject(store, 'p'))!;
    other.updateScene('a', { script: 'theirs' });
    await other.flush();

    await state.saveNow();
    expect(current().conflict).toBe('newer');
    expect(rows.get('p')!.scenes[0]!.script).toBe('theirs');
  });

  it('does not overwrite a newer copy from another tab', async () => {
    const other = (await openProject(store, 'p'))!;
    other.updateScene('a', { script: 'theirs' }); await other.flush();
    state.updateScene('a', { script: 'mine' }); await state.flush();
    expect(current().conflict).toBe('newer'); expect(rows.get('p')!.scenes[0]!.script).toBe('theirs');
    await state.keepMine();
    expect(current().conflict).toBeNull(); expect(rows.get('p')!.scenes[0]!.script).toBe('mine');
    other.updateScene('b', { script: 'x' }); await other.flush();
    expect(other.getSnapshot().conflict).toBe('newer');
    expect(await other.loadLatest()).toBe(true); expect(other.getSnapshot().project.scenes[0]!.script).toBe('mine');
  });
  it('does not bring back a project deleted elsewhere', async () => {
    rows.delete('p'); state.updateScene('a', { script: 'mine' }); await state.flush();
    expect(current().conflict).toBe('deleted'); expect(rows.has('p')).toBe(false);
  });
  it('stops saving once abandoned', async () => {
    state.updateScene('a', { script: 'x' }); await state.abandon(); rows.delete('p'); await state.flush(); expect(rows.has('p')).toBe(false);
  });
  it('reports a failed save and recovers', async () => {
    const put = store.projects.put; store.projects.put = async () => { throw new Error('full'); };
    state.updateScene('a', { script: 'x' }); await state.flush(); expect(current().save).toBe('failed');
    store.projects.put = put; await state.flush(); expect(current().save).toBe('saved');
  });
});

describe('geometry', () => {
  it('shows the same second as the exported captions after audio resampling', () => {
    expect(clock(3.999954648)).toBe('0:04');
    expect(clock(3.999)).toBe('0:03');
    expect(clock(59.99998)).toBe('1:00');
  });
  const box = { x: 0.2, y: 0.2, w: 0.4, h: 0.2 };
  it('snaps the middle of a box to the middle of the frame', () => {
    expect(move(box, 0.095, 0, 0.01, 0.01)).toEqual({ box: { ...box, x: 0.3 }, guideX: true, guideY: false });
  });
  it('keeps part of the box on the frame', () => { const { box: b } = move(box, 5, -5); expect(b.x).toBeLessThan(1); expect(b.y + b.h).toBeGreaterThan(0); });
  it('holds the opposite corner still', () => {
    const b = resize(box, 'nw', 0.1, 0.1); expect(b.x + b.w).toBeCloseTo(0.6); expect(b.y + b.h).toBeCloseTo(0.4);
    expect(resize(box, 'e', -9, 0)).toMatchObject({ x: 0.2, w: 0.02 });
  });
  it('keeps the shape at an edge too, around the middle of the other side', () => { const b = resize(box, 'e', 0.4, 0, true); expect(b.w / b.h).toBeCloseTo(2); expect(b.x).toBeCloseTo(box.x); expect(b.y + b.h / 2).toBeCloseTo(box.y + box.h / 2); });
  it('gets smaller and bigger with one arrow key and keeps the shape', () => {
    for (const [dx, dy, w, h] of [[-0.1, 0, 0.3, 0.15], [0.1, 0, 0.5, 0.25], [0, -0.1, 0.2, 0.1], [0, 0.1, 0.6, 0.3]] as const) {
      const b = resize(box, 'se', dx, dy, true); expect(b.w).toBeCloseTo(w); expect(b.h).toBeCloseTo(h);
    }
    const least = resize(box, 'se', -9, 0, true); expect(least.h).toBeCloseTo(0.02); expect(least.w).toBeCloseTo(0.04);
  });
  it('keeps the shape when asked', () => { const b = resize(box, 'se', 0.4, 0, true); expect(b.w / b.h).toBeCloseTo(2); });
});

it('groups typing with its cue edits in history, then reloads both from storage', async () => {
  state.updateScene('a', { script: 'One two' });
  state.updateElement('a', 'a-t', { cue: { start: 1, end: null }, from: 0.5 });
  const changed = () => current().project.scenes[0]!;
  state.updateScene('a', { script: 'New One two' }, { key: 'script:a', caret: 4 });
  state.updateScene('a', { script: 'New words One two' }, { key: 'script:a', caret: 10 });
  expect(changed().elements[0]?.cue?.start).toBe(3);
  state.undo();
  expect(changed().script).toBe('One two'); expect(changed().elements[0]?.cue?.start).toBe(1);
  state.redo();
  expect(changed().script).toBe('New words One two'); expect(changed().elements[0]?.cue?.start).toBe(3);
  await state.flush();
  const reopened = await openProject(store, 'p');
  expect(reopened!.getSnapshot().project.scenes[0]).toEqual(changed());
});

describe('project clipboard',()=>{
  it('pastes independent scene and layer IDs, preserves self links and supports undo',()=>{
    state.updateScene('a',s=>({...s,script:'Before',interactions:[{label:'Again',target:'a'},{label:'Next',target:'b'}]}));
    expect(state.copy('a')).toBe(true);
    state.updateScene('a',s=>({...s,script:'Changed'}));
    expect(state.paste('b')).toBe(true);
    const pasted=current().project.scenes.at(-1)!;
    expect(pasted.script).toBe('Before');
    expect(['a','b']).not.toContain(pasted.id);
    expect(pasted.elements[0]!.id).not.toBe('a-t');
    expect(pasted.interactions?.map(i=>i.target)).toEqual([pasted.id,'b']);
    state.undo();
    expect(current().project.scenes).toHaveLength(2);
    expect(current().sceneId).toBe('b');
    state.redo();
    expect(current().project.scenes).toHaveLength(3);
  });
  it('pastes a layer across scenes without modifying the original or retaining the clipboard on a reload',async()=>{
    expect(state.copy('a','a-t')).toBe(true);
    expect(state.paste('missing')).toBe(false);
    expect(state.paste('b')).toBe(true);
    expect(current().project.scenes[0]!.elements).toHaveLength(1);
    const target=current().project.scenes[1]!.elements;
    expect(target).toHaveLength(2);
    expect(target[1]!.id).not.toBe('a-t');
    expect(current().elementId).toBe(target[1]!.id);
    expect(await state.loadLatest()).toBeTruthy();
    expect(state.paste('a')).toBe(false);
    expect(current().clipKind).toBeUndefined();
  });
});

it('keeps a late result on the matching undo step without replacing a different take',()=>{
  const first=current().project.scenes[0]!;
  state.updateScene('a',{script:'New words'});
  state.setTake('a',current().project.scenes[0]!,take('new'));
  state.setTake('a',first,take('late'));
  expect(current().project.scenes[0]?.take?.inputHash).toBe('new');
  state.undo();
  expect(current().project.scenes[0]?.take?.inputHash).toBe('late');
  state.redo();
  expect(current().project.scenes[0]?.take?.inputHash).toBe('new');
});

it('a caption edit during recording preparation keeps the finished audio take',()=>{
  state.updateScene('a',{audioAssetId:'recording'});
  const first=current().project.scenes[0]!;
  state.updateScene('a',{script:'Corrected captions'});
  state.setTake('a',first,take('ready'));
  expect(current().project.scenes[0]).toMatchObject({script:'Corrected captions',take:{inputHash:'ready'}});
});

it('cleans up replaced or removed music, recordings, and image elements on close without loading all assets',async()=>{
  // @ts-expect-error fake-indexeddb/auto has no exports typing
  await import('fake-indexeddb/auto');
  const { openStore } = await import('@openheygen/studio-core');
  const db=await openStore('editor-cleanup-'+crypto.randomUUID());
  const now=Date.now();
  const music={id:'m-1',kind:'audio' as const,name:'old-music',blob:new Blob(['m']),createdAt:now};
  const rec={id:'r-1',kind:'audio' as const,name:'old-rec',blob:new Blob(['r']),createdAt:now};
  const img={id:'i-1',kind:'image' as const,name:'old-img',blob:new Blob(['i']),createdAt:now};
  const shared={id:'s-1',kind:'image' as const,name:'shared-img',blob:new Blob(['s']),createdAt:now};
  await Promise.all([music,rec,img,shared].map(a=>db.assets.put(a)));

  const seeded:Project={
    ...current().project,
    music:{assetId:music.id,name:'old-music',volume:0.3},
    scenes:[
      {...current().project.scenes[0]!,audioAssetId:rec.id,elements:[
        {id:'el-1',type:'image',assetId:img.id,name:'old',x:0,y:0,w:1,h:1,opacity:1,from:0,to:5},
        {id:'el-shared',type:'image',assetId:shared.id,name:'shared',x:0,y:0,w:1,h:1,opacity:1,from:0,to:5},
      ]},
      {...current().project.scenes[1]!,elements:[
        {id:'el-2',type:'image',assetId:shared.id,name:'shared-2',x:0,y:0,w:1,h:1,opacity:1,from:0,to:5},
      ]},
    ],
  };
  await db.projects.put(seeded);
  const editor=await openProject(db,seeded.id);
  expect(editor).not.toBeNull();
  vi.stubGlobal('document',{addEventListener:()=>{},removeEventListener:()=>{},visibilityState:'visible'});
  vi.stubGlobal('addEventListener',()=>{});
  vi.stubGlobal('removeEventListener',()=>{});
  const detach=editor!.attach();

  const listSpy=vi.spyOn(db.assets,'list');
  editor!.update(p=>({...p,music:null}));
  editor!.updateScene('a',{audioAssetId:null});
  editor!.removeElement('a','el-1');
  editor!.removeElement('a','el-shared');
  await editor!.flush();
  detach();
  vi.unstubAllGlobals();
  await openProject(db,seeded.id);

  expect(listSpy).not.toHaveBeenCalled();
  expect(await db.assets.get(music.id)).toBeUndefined();
  expect(await db.assets.get(rec.id)).toBeUndefined();
  expect(await db.assets.get(img.id)).toBeUndefined();
  expect(await db.assets.get(shared.id)).toBeDefined();
});

it('cleans up replaced music, recordings, and image elements while keeping replacements and shared assets',async()=>{
  // @ts-expect-error fake-indexeddb/auto has no exports typing
  await import('fake-indexeddb/auto');
  const { openStore } = await import('@openheygen/studio-core');
  const db=await openStore('editor-replace-'+crypto.randomUUID());
  const now=Date.now();
  const oldMusic={id:'m-old',kind:'audio' as const,name:'old-music',blob:new Blob(['m1']),createdAt:now};
  const newMusic={id:'m-new',kind:'audio' as const,name:'new-music',blob:new Blob(['m2']),createdAt:now};
  const oldRec={id:'r-old',kind:'audio' as const,name:'old-rec',blob:new Blob(['r1']),createdAt:now};
  const newRec={id:'r-new',kind:'audio' as const,name:'new-rec',blob:new Blob(['r2']),createdAt:now};
  const oldImg={id:'i-old',kind:'image' as const,name:'old-img',blob:new Blob(['i1']),createdAt:now};
  const newImg={id:'i-new',kind:'image' as const,name:'new-img',blob:new Blob(['i2']),createdAt:now};
  const shared={id:'s-keep',kind:'image' as const,name:'shared-img',blob:new Blob(['s']),createdAt:now};
  await Promise.all([oldMusic,newMusic,oldRec,newRec,oldImg,newImg,shared].map(a=>db.assets.put(a)));

  const seeded:Project={
    ...current().project,
    music:{assetId:oldMusic.id,name:'old-music',volume:0.3},
    scenes:[
      {...current().project.scenes[0]!,audioAssetId:oldRec.id,elements:[
        {id:'el-1',type:'image',assetId:oldImg.id,name:'old',x:0,y:0,w:1,h:1,opacity:1,from:0,to:5},
        {id:'el-shared',type:'image',assetId:shared.id,name:'shared',x:0,y:0,w:1,h:1,opacity:1,from:0,to:5},
      ]},
      {...current().project.scenes[1]!,elements:[
        {id:'el-2',type:'image',assetId:shared.id,name:'shared-2',x:0,y:0,w:1,h:1,opacity:1,from:0,to:5},
      ]},
    ],
  };
  await db.projects.put(seeded);
  const editor=await openProject(db,seeded.id);
  expect(editor).not.toBeNull();
  vi.stubGlobal('document',{addEventListener:()=>{},removeEventListener:()=>{},visibilityState:'visible'});
  vi.stubGlobal('addEventListener',()=>{});
  vi.stubGlobal('removeEventListener',()=>{});
  const detach=editor!.attach();

  editor!.update(p=>({...p,music:{assetId:newMusic.id,name:'new-music',volume:0.4}}));
  editor!.updateScene('a',{audioAssetId:newRec.id});
  editor!.updateElement('a','el-1',{assetId:newImg.id});
  editor!.removeElement('a','el-shared');
  await editor!.flush();
  detach();
  vi.unstubAllGlobals();
  await openProject(db,seeded.id);

  expect(await db.assets.get(oldMusic.id)).toBeUndefined();
  expect(await db.assets.get(newMusic.id)).toBeDefined();
  expect(await db.assets.get(oldRec.id)).toBeUndefined();
  expect(await db.assets.get(newRec.id)).toBeDefined();
  expect(await db.assets.get(oldImg.id)).toBeUndefined();
  expect(await db.assets.get(newImg.id)).toBeDefined();
  expect(await db.assets.get(shared.id)).toBeDefined();
});

it('preserves an asset removed, flushed, and restored via undo before closing',async()=>{
  // @ts-expect-error fake-indexeddb/auto has no exports typing
  await import('fake-indexeddb/auto');
  const { openStore } = await import('@openheygen/studio-core');
  const db=await openStore('editor-undo-'+crypto.randomUUID());
  const music={id:'m-undo',kind:'audio' as const,name:'undo-music',blob:new Blob(['m']),createdAt:Date.now()};
  await db.assets.put(music);

  const seeded:Project={
    ...current().project,
    music:{assetId:music.id,name:'undo-music',volume:0.3},
  };
  await db.projects.put(seeded);
  const editor=await openProject(db,seeded.id);
  expect(editor).not.toBeNull();
  vi.stubGlobal('document',{addEventListener:()=>{},removeEventListener:()=>{},visibilityState:'visible'});
  vi.stubGlobal('addEventListener',()=>{});
  vi.stubGlobal('removeEventListener',()=>{});
  const detach=editor!.attach();

  editor!.update(p=>({...p,music:null}));
  await editor!.flush();
  editor!.undo();
  await editor!.flush();
  detach();
  vi.unstubAllGlobals();
  await openProject(db,seeded.id);

  expect(await db.assets.get(music.id)).toBeDefined();
});
