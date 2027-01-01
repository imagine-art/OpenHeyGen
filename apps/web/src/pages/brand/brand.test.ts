import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { brandFont, createProject, loadBrand, openStore } from '@openheygen/studio-core';
import type { BrandKit } from '@openheygen/contracts';
import { exportProject, importProject, parseProjectFile } from '../projects/project-file.ts';
import { removeUnusedAssets } from '../common/projects.ts';
import { changeKit, editKit, newKit, pinBrand } from './kits.ts';
import { exportKit, importKit } from './archive.ts';
import { readBrand } from './site.ts';

test('reads explicit site data only and suggests same-site styles and approved assets',()=>{
  const data=readBrand(`<title>Map</title><link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="https://other.example/page.css">
    <img src="https://user:secret@invalid.example/logo.jpg"><img src="/mark.png" alt="Logo">
    <video src="/reel.mp4"></video><img src="file:///private"><script>fetch('/leak')</script>`,
    'https://studio.example',['.a{color:rgb(15, 16, 17); font-family:Georgia;}']);
  expect(data.styles).toEqual(['https://studio.example/theme.css']);
  expect(data.images).toEqual(['https://studio.example/reel.mp4']);
  expect(data.picture).toBe('https://studio.example/mark.png');
  expect(data.colors[0]).toBe('#0f1011');
  expect(data.fonts).toEqual(['Georgia']);
});

test('undo, redo and a branched edit keep old versions and their files alive',async()=>{
  const store=await openStore('brand-revision');
  const pic=await store.addAsset({kind:'image',name:'Badge',blob:new Blob(['photo'],{type:'image/png'})});
  const kit = {...newKit('Map',['#ffffff']),logoAssetId:pic.id};
  await store.brandKits.put(kit);
  await changeKit(store,kit.id,{logoAssetId:null});
  await removeUnusedAssets(store,[pic.id]);
  expect(await store.assets.get(pic.id)).toBeDefined();
  await changeKit(store,kit.id,'undo');
  expect((await store.brandKits.get(kit.id))!.logoAssetId).toBe(pic.id);
  await changeKit(store,kit.id,'redo');
  expect((await store.brandKits.get(kit.id))!.logoAssetId).toBeNull();
  await changeKit(store,kit.id,'undo');
  await changeKit(store,kit.id,{name:'Tree'});
  expect(await store.brandKits.get(kit.id)).toMatchObject({revision:3,name:'Tree',following:[]});
});

test('a project file keeps the language of each chosen voice', async () => {
  const store = await openStore('voice-language-file');
  const project = createProject();
  project.scenes[0]!.voice = { providerId: 'cloud', voiceId: 'es-1', name: 'Lucia', speed: 1, volume: 1, language: 'Spanish' };
  const text = await (await exportProject(store, project)).text();
  expect(parseProjectFile(text).project.scenes[0]!.voice?.language).toBe('Spanish');
});

test('a saved project freezes the kit and restores its own font even after the kit is replaced', async()=>{
  const store=await openStore('brand-copy');
  const kit:BrandKit = {...newKit('Map',['#112233']),fonts:{Title:{id:'font',name:'Georgia'}}};
  const project = pinBrand(createProject(),kit);
  await store.brandKits.put(editKit(kit,{colors:['#aabbcc'],fonts:{Title:{id:'future',name:'Verdana'}}}));
  const text=await (await exportProject(store,project)).text();
  const copy=(await importProject(store,text)).project;
  expect(copy.brandSnapshot?.colors).toEqual(['#112233']);
  expect(copy.brandSnapshot?.id).not.toBe(project.brandSnapshot?.id);
  await loadBrand(store,copy.brandKitId,copy.brandSnapshot);
  await loadBrand(store,kit.id);
  expect(brandFont(copy.brandSnapshot!.id,'Title','sans-serif')).toContain('Georgia');
  expect(brandFont(kit.id,'Title','sans-serif')).toContain('Verdana');
  const broken=JSON.parse(text);
  broken.project.brandSnapshot.logoAssetId='missing';
  expect(()=>parseProjectFile(JSON.stringify(broken))).toThrow(/missing/);
});

test('the whole kit archive restores independent media, motions and fonts, while a project shares only used media',async()=>{
  const store=await openStore('brand-zip');
  const logo=await store.addAsset({kind:'image',name:'Logo',blob:new Blob(['logo'],{type:'image/png'})});
  const clip=await store.addAsset({kind:'video',name:'Clip',blob:new Blob(['clip'],{type:'video/mp4'})});
  const kit:BrandKit = {...newKit('Map',['#112233']),logoAssetId:logo.id,assetIds:[clip.id],fonts:{Body:{name:'Georgia',id:'b'}},
    motions:[{id:'m',kind:'Opening',title:'Map',subtitle:'',enter:'slide',exit:'fade',ms:300}]};
  const signal=new AbortController().signal;
  const backup=await exportKit(store,kit,signal);
  const copy = (await store.brandKits.get(await importKit(store,backup,signal)))!;
  expect(copy.logoAssetId).not.toBe(logo.id);
  expect(await (await store.assets.get(copy.assetIds![0]!))!.blob.text()).toBe('clip');
  expect(copy.motions).toEqual(kit.motions);
  expect(copy.fonts?.Body?.name).toBe('Georgia');
  const shared = await (await exportProject(store,pinBrand(createProject(),kit))).text();
  expect(shared).not.toContain(clip.id);
  expect(shared).not.toContain(logo.id);
});
