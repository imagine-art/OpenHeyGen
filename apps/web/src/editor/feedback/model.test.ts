import { describe, expect, it } from 'vitest';
import type { SceneNote } from '@openheygen/contracts';
import { createProject, createScene } from '@openheygen/studio-core';
import { feedbackThreads, filterThreads, resolveRoots } from './model.ts';
import { feedbackCsv } from './export.ts';
const notes: SceneNote[] = [
  {id:'a',sceneId:'one',text:'Fix the title',author:'Reviewer',createdAt:1,done:false},
  {id:'b',sceneId:'one',text:'=Please check',author:'Editor',replyTo:'a',createdAt:2,done:false},
  {id:'c',sceneId:'two',text:'سلام',createdAt:3,done:true},
  {id:'d',sceneId:'two',text:'Orphan',author:'Other',replyTo:'a',createdAt:4,done:false},
];
const project={...createProject(),scenes:[{...createScene(),id:'two'},{...createScene(),id:'one'}],notes};
describe('Feedback inbox',()=>{
  it('orders by current scene and retains only same-scene replies',()=>{
    const threads=feedbackThreads(project);
    expect(threads.map(t=>[t.sceneNumber,t.root.id,t.replies.map(r=>r.id)])).toEqual([[1,'c',[]],[2,'a',['b']]]);
  });
  it('searches replies and Unicode and combines filters',()=>{
    const threads=feedbackThreads(project);
    expect(filterThreads(threads,'open','comment','editor check').map(t=>t.root.id)).toEqual(['a']);
    expect(filterThreads(threads,'resolved','note','سلام').map(t=>t.root.id)).toEqual(['c']);
    expect(filterThreads(threads,'open','all','سلام')).toEqual([]);
  });
  it('resolves selected thread roots without changing replies or other scenes',()=>{
    const result=resolveRoots(notes,new Set(['a','b']),true);
    expect(result[0]?.done).toBe(true);
    expect(result[1]).toBe(notes[1]);
    expect(result[2]).toBe(notes[2]);
    expect(notes[0]?.done).toBe(false);
    expect(resolveRoots(result,new Set(['a']),true)).toBe(result);
  });
  it('exports selected roots and replies safely, with no hidden or orphan text',()=>{
    const csv=feedbackCsv(filterThreads(feedbackThreads(project),'open','comment',''));
    expect(csv).toContain('"\'=Please check"');
    expect(csv).toContain('"reply"');
    expect(csv).not.toContain('سلام');
    expect(csv).not.toContain('Orphan');
  });
});
