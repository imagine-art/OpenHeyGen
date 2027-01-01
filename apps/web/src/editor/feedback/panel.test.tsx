// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { Project } from '@openheygen/contracts';
import { createProject, createScene } from '@openheygen/studio-core';
import { FeedbackInbox } from './panel.tsx';
it('resolves only visible selected feedback and jumps to the correct scene',()=>{
  const one={...createScene(),id:'one'},two={...createScene(),id:'two'};
  const initial={...createProject(),scenes:[one,two],notes:[
    {id:'a',sceneId:'one',text:'Change title',createdAt:1,done:false},
    {id:'b',sceneId:'two',text:'Fix subtitle',author:'Reviewer',createdAt:2,done:false},
  ]};
  const choose=vi.fn(), host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  function Host(){
    const [project,setProject]=useState<Project>(initial);
    return <FeedbackInbox project={project} selectScene={choose} changeNotes={change=>setProject(p=>({...p,notes:change(p.notes ?? [])}))}/>;
  }
  const button=(name:string)=>[...host.querySelectorAll('button')].find(button=>button.textContent===name)!;
  const pick=(name:string,value:string)=>{
    const control=[...host.querySelectorAll('label')].find(label=>label.textContent?.startsWith(name))!.querySelector('select')!;
    act(()=>{control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));});
  };
  act(()=>root.render(<Host/>));
  act(()=>button('Select visible').click());
  pick('Scene','one');
  pick('Kind','note');
  act(()=>button('Resolve selected').click());
  expect(host.querySelector('[role=status]')?.textContent).toContain('1 open');
  pick('Scene','all');
  pick('Kind','comment');
  expect(host.textContent).toContain('Fix subtitle');
  act(()=>button('Scene 2').click());
  expect(choose).toHaveBeenCalledWith('two');
  act(()=>root.unmount());host.remove();
});
