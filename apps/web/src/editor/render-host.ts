/** Loaded only by the local runner in its isolated browser, with no account, provider or studio credentials. */
import type { BrandKit, Consent } from '@openheygen/contracts';
import { exportFormats, hasConsent, openStore, renderProject, setPronouncer, speechLanguage, type ExportFormat } from '@openheygen/studio-core';
import { download } from '../pages/common/format.ts';
import { MAX_FILE_BYTES, parseProjectData, toBlob } from '../pages/projects/project-file.ts';
import { FORMAT, fontRoles, renderPlan } from './render-file.ts';

async function render(file: File, mode: string, status: HTMLElement) {
  if (file.size>MAX_FILE_BYTES) throw Error('Choose a render file under 350 MB.');
  const {render:meta,backup}=JSON.parse(await file.text());
  if (meta?.format!==FORMAT || !['webm','mp4'].includes(meta?.plan?.format) || !Array.isArray(meta.permissions)
     || !Array.isArray(meta.fonts) || !Array.isArray(meta.pronunciation))
    throw Error('Choose a render file saved from the Studio export dialog.');
  const format:ExportFormat=meta.plan.format;
  if (mode!=='plan' && mode!==format) throw Error('The file extension must match the selected Studio format ('+format+').');
  if (!exportFormats().includes(format)) throw Error('This browser cannot record '+format+'. Choose a supported Studio format.');
  const {project,assets,avatars}=parseProjectData(backup);
  const permission=(kind:string,id:string):Consent=>{
    const c=meta.permissions.find((v:unknown)=>typeof v==='object' && v && 'id' in v && 'kind' in v && v.id===id && v.kind===kind);
    if (!c || !hasConsent({consent:c}) || !Number.isFinite(c.attestedAt)) throw Error('A permission record is missing. Confirm it in Studio and prepare a new file.');
    return {basis:c.basis,attestedAt:c.attestedAt};
  };
  const store=await openStore('private-render-'+crypto.randomUUID());
  for (const avatar of avatars)
    await store.avatars.put({...avatar,createdAt:0,consent:permission('avatar',avatar.id)});
  const recordings=new Set(project.scenes.map(s=>s.audioAssetId));
  for (const asset of assets) {
    const {id,kind,name}=asset;
    await store.assets.put({id,kind,name,blob:toBlob(asset),createdAt:0,...(recordings.has(id)&&{consent:permission('recording',id)})});
  }
  if (meta.fonts.length) {
    const kit:BrandKit={id:'render',name:'Render',createdAt:0,colors:[],logoAssetId:null,fonts:{}};
    for (const role of fontRoles) {
      const f=meta.fonts.find((entry:{role:string})=>entry.role===role);
      if (f && typeof f.id==='string' && typeof f.name==='string')
        kit.fonts![role]={id:f.id,name:f.name,...(typeof f.data==='string' && {file:toBlob({data:f.data,type:'application/octet-stream'})})};
    }
    await store.brandKits.put(kit);
    project.brandKitId=kit.id;
  }
  const readings=new Map<string,string>();
  project.scenes.forEach((s,i)=>{
    const text=meta.pronunciation[i];
    if (typeof text==='string') readings.set(JSON.stringify([s.script,speechLanguage(s),s.voice?.providerId]),text);
  });
  setPronouncer((text,language,provider)=>readings.get(JSON.stringify([text,language,provider])) ?? text);
  const plan=await renderPlan(store,project,format);
  if (JSON.stringify(plan)!==JSON.stringify(meta.plan))
    throw Error('The scene timing or fonts differ from the saved plan. Check installed fonts and prepare a fresh render file.');
  status.dataset.plan=JSON.stringify(plan);
  if (mode!=='plan') {
    const result=await renderProject({store,project,format,signal:new AbortController().signal,
      onProgress:n=>{status.dataset.progress=String(Math.round(n*100));}});
    if (result.blob.size===0 || !result.mimeType.startsWith('video/'+format)) throw Error('The browser produced an unexpected video format.');
    download(result.blob,'studio.'+format);
  }
  status.dataset.state='done';
}

export function openRenderer(mode:string) {
  const input=document.createElement('input'),status=document.createElement('output');
  input.type='file';
  input.onchange=()=>{
    const file=input.files?.[0];
    if (!file) return;
    input.disabled=true;
    void render(file,mode,status).catch(e=>{
      status.textContent=e instanceof Error ? e.message : 'This render could not be completed.';
      status.dataset.state='failed';
    });
  };
  document.body.replaceChildren(input,status);
}
