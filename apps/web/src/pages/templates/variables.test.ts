import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { openStore } from '@openheygen/studio-core';
import { draftProject } from '../common/projects.ts';
import { templates } from '../templates-data.ts';
import { projectFromTemplate } from './build.ts';
import { blank, fields, makeCopy, saveRevision, validateTemplate, versions } from './variables.ts';

test('built-in layouts require every named value and share it between script and title',()=>{
  for (const t of templates) {
    const source=projectFromTemplate(t);
    const slots=fields(source);
    expect(slots.length).toBeGreaterThan(0);
    expect(()=>makeCopy(source,blank)).toThrow(/Check/);
    const values=Object.fromEntries(slots.map(v=>[v.key,'Apricots & cream']));
    const copy=makeCopy(source,{...blank,values});
    expect(copy.id).not.toBe(source.id);
    expect(copy.scenes.flatMap(s=>[s.script,...s.elements.flatMap(e=>e.type==='text'?[e.text]:[])]).join(' ')).not.toMatch(/\[[^\]]+\]/);
    expect(fields(source)).toEqual(slots);
  }
});

test('placeholders are data, including prototype names, and are never evaluated recursively',()=>{
  const source=draftProject({scripts:['[__proto__] / [constructor] / {{#admin}} [Name] {{/admin}}']});
  const copy=makeCopy(source,{...blank,values:{
    'value:__proto__':'Safe', 'value:constructor':'ok', 'value:name':'[constructor] <b>{{name}}</b>',
  }});
  expect(copy.scenes[0]?.script).toBe('Safe / ok / {{#admin}} [constructor] <b>{{name}}</b> {{/admin}}');
});

test('reject conflicting types, invalid dates and invalid numbers',()=>{
  expect(()=>fields(draftProject({scripts:['[name] [date:Name]']}))).toThrow(/same type/);
  const p=draftProject({scripts:['[date:opening] [number:total] [script:intro]']});
  const values={'value:opening':'2027-02-29','value:total':'20','value:intro':'Welcome.'};
  expect(()=>makeCopy(p,{...blank,values})).toThrow(/opening/);
  values['value:opening']='2027-03-01';
  expect(()=>makeCopy(p,{...blank,values:{...values,'value:total':'NaN'}})).toThrow(/total/);
  expect(makeCopy(p,{...blank,values}).scenes[0]?.script).toBe('2027-03-01 20 Welcome.');
});

test('versions are immutable snapshots with permission and file checks before reuse',async()=>{
  const store=await openStore('template-series');
  const source=draftProject({scripts:['First']});
  const one=await saveRevision(store,source);
  source.scenes[0]!.script='Second';
  const two=await saveRevision(store,source,one);
  expect(versions(await store.projects.list(),one).map(p=>[p.templateRevision,p.scenes[0]!.script])).toEqual([[2,'Second'],[1,'First']]);
  const copy=makeCopy(two,{...blank,avatar:'absent'});
  await expect(validateTemplate(store,copy)).rejects.toThrow(/approved presenter/);
  copy.scenes[0]!.avatarId=null;
  copy.scenes[0]!.background={kind:'image',assetId:'missing'};
  await expect(validateTemplate(store,copy)).rejects.toThrow(/background is missing/);
  expect(two.scenes[0]!.background.kind).toBe('color');
  expect(copy).not.toHaveProperty('templateSeries');
  await store.projects.remove(two.id);
  await expect(saveRevision(store,source,two)).rejects.toThrow(/deleted/);
});

test.each(['नाम','নাম','பெயர்','ชื่อ','نام','نام\u200cخانوادگی','क्\u200dष'])('a field named [%s] is asked for and filled',(name)=>{
  const source=draftProject({scripts:['Hello ['+name+'] welcome']});
  expect(fields(source)).toEqual([{key:'value:'+name,label:name,kind:'text'}]);
  expect(()=>makeCopy(source,blank)).toThrow(/Check/);
  expect(makeCopy(source,{...blank,values:{['value:'+name]:'Asha'}}).scenes[0]?.script).toBe('Hello Asha welcome');
});
