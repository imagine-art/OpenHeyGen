import type { Project, VoiceChoice } from '@openheygen/contracts';
import { checkReferences, references, hasConsent, rebaseCues, layerTexts, withLayerTexts, type StudioStore } from '@openheygen/studio-core';
import Mustache from 'mustache';
import { z } from 'zod';
import { duplicateProject, templateCopy } from '../common/projects.ts';
import { pinBrand } from '../brand/kits.ts';

export type Edition = Project & { templateSeries?:string; templateRevision?:number };
export type Inputs = {
  values: Record<string,string>;
  pictures: Record<string,string>;
  avatar?:string;
  voice?:VoiceChoice;
  removeMusic?:boolean;
  removeAudio?:boolean;
};
export const blank: Inputs = {values:{},pictures:{}};
export const series = (p: Edition) => p.templateSeries || p.id;
export const revision = (p:Edition) => p.templateRevision || 1;
export function versions(all:Edition[], project:Edition) {
  return all.filter(p=>p.template && !p.trashedAt && series(p)===series(project))
    .sort((a,b)=>revision(b)-revision(a) || b.createdAt-a.createdAt);
}

// Translate only named brackets into generated Mustache slots. Scripts, text and
// replacements are always data. Neither template directives nor property paths run.
const field = /\[(?:(text|script|number|date):)?([\p{L}\p{N}_][\p{L}\p{N} _-]{0,79})\]/giu;
const validators = {
  text:z.string().trim().min(1).max(400),
  script:z.string().trim().min(1).max(4000),
  number:z.string().trim().regex(/^-?\d+(?:\.\d+)?$/),
  date:z.iso.date(),
};
type Kind = keyof typeof validators;
type Slot = {key:string;label:string;kind:Kind};
const slot = (kind:string|undefined,name:string):Slot => ({
  key:'value:'+name.trim().toLowerCase(), label:name.trim(), kind:(kind?.toLowerCase() || 'text') as Kind,
});
export function fields(project:Project) {
  const slots=new Map<string,Slot>();
  for (const scene of project.scenes) {
    for (const text of [scene.script,...scene.elements.flatMap(layerTexts)]) {
      for (const match of text.matchAll(field)) {
        const next=slot(match[1],match[2]!);
        const old=slots.get(next.key);
        if (old && old.kind!==next.kind) throw Error('Use the same type for every occurrence of '+old.label+'.');
        slots.set(next.key,next);
      }
    }
  }
  return [...slots.values()];
}
export function fieldErrors(slots: Slot[], inputs:Inputs) {
  return slots.filter(s=>!validators[s.kind].safeParse(inputs.values[s.key]).success);
}
export function fill(project:Project, inputs:Inputs) {
  function render(source:string) {
    const chunks:Record<string,string> = Object.create(null);
    let next = 0, offset = 0;
    const part = (text:string) => {
      const name = 'p'+next++;
      chunks[name] = text;
      return '{{&'+name+'}}';
    };
    let pattern = '';
    for (const match of source.matchAll(field)) {
      const {key}=slot(match[1],match[2]!);
      pattern += part(source.slice(offset,match.index)) + part(inputs.values[key]?.trim() || match[0]);
      offset=match.index+match[0].length;
    }
    return pattern ? Mustache.render(pattern+part(source.slice(offset)),chunks) : source;
  }
  return {...project,music:inputs.removeMusic?null:project.music,scenes:project.scenes.map((scene,index)=>{
    const bg=inputs.pictures['background:'+index];
    const script=render(scene.script);
    const audioAssetId=inputs.removeAudio || script!==scene.script || inputs.voice ? null : scene.audioAssetId;
    return rebaseCues(scene,{
      ...scene,script,take:null,
      avatarId:inputs.avatar===undefined?scene.avatarId:inputs.avatar||null,
      voice:inputs.voice??scene.voice,
      audioAssetId,captionTiming:audioAssetId ? scene.captionTiming : null,
      background:bg?{kind:'image',assetId:bg}:scene.background,
      elements:scene.elements.map((e,i)=>{
        if (e.type==='text' || e.type==='chart') return withLayerTexts(e,layerTexts(e).map(render));
        const replacement=inputs.pictures['image:'+index+':'+i];
        return e.type==='image' && replacement ? {...e,assetId:replacement,clipAssetId:null,video:undefined}:e;
      }),
    });
  })};
}

/** Check references again at the point of use. Another tab can revoke permission or remove a file. */
export async function validateTemplate(store:StudioStore, project:Project, final=true) {
  if (!project.scenes.length) throw Error('This template has no scenes. Choose a different version.');
  if (project.brandKitId && !project.brandSnapshot && !await store.brandKits.get(project.brandKitId)) {
    throw Error('The saved brand is missing. Save a new version from a project with an available brand.');
  }
  async function media(id:string,kind:'image'|'audio'|'video',name:string) {
    const asset=await store.assets.get(id);
    if (!asset?.blob.size || asset.kind!==kind) throw Error(name+' is missing. Replace or remove it first.');
    return asset;
  }
  if (project.music) await media(project.music.assetId,'audio','Music');
  for (const [index,scene] of project.scenes.entries()) {
    const name='Scene '+(index+1)+' · ';
    if (scene.avatarId) {
      const avatar=await store.avatars.get(scene.avatarId);
      if (!avatar || !hasConsent(avatar)) throw Error(name+'choose an approved presenter or remove it.');
      await media(avatar.photoAssetId,'image',name+'presenter photo');
    }
    if (scene.audioAssetId && !hasConsent(await media(scene.audioAssetId,'audio',name+'voice recording'))) {
      throw Error(name+'remove the recording or confirm permission first.');
    }
    if (scene.background.kind==='image') await media(scene.background.assetId,'image',name+'background');
    for (const el of scene.elements) {
      if (el.type==='image') {
        await media(el.assetId,'image',name+el.name);
        if (el.clipAssetId) await media(el.clipAssetId,'video',name+el.name+' clip');
      }
      if (el.type==='text' && el.text.length>20000) throw Error(name+'shorten the text in '+el.name+'.');
    }
    if (scene.script.length>200000) throw Error(name+'shorten the narration.');
  }
  if (final) await checkReferences(store,references(project));
}

export function makeCopy(template:Edition, inputs:Inputs) {
  const missing=fieldErrors(fields(template),inputs);
  if (missing.length) throw Error('Check the value for '+missing[0]!.label+'.');
  const {templateSeries,templateRevision,...project}=template;
  return {...duplicateProject(fill(project,inputs)),template:false,folderId:null,notes:[]};
}

export async function saveRevision(store:StudioStore, source:Project, previous?:Edition):Promise<Edition> {
  const save=async()=>{
    const editions=previous ? versions(await store.projects.list(),previous) : [];
    if (previous && !editions.some(p=>p.id===previous.id)) throw Error('This version was deleted. Reopen the template list.');
    let snapshot:Edition = templateCopy(source,previous?.title ?? source.title);
    fields(snapshot);
    await validateTemplate(store,snapshot);
    if (snapshot.brandKitId && !snapshot.brandSnapshot) {
      const kit=await store.brandKits.get(snapshot.brandKitId);
      if (kit) snapshot=pinBrand(snapshot,kit);
    }
    snapshot.templateSeries=previous?series(previous):snapshot.id;
    snapshot.templateRevision=editions[0]?revision(editions[0])+1:1;
    await store.projects.put(snapshot);
    return snapshot;
  };
  if (previous && typeof navigator!=='undefined' && navigator.locks) return navigator.locks.request('template:'+series(previous),save);
  return save();
}

const saved = z.object({
  values:z.record(z.string(),z.string()),pictures:z.record(z.string(),z.string()),
  avatar:z.string().optional(),removeMusic:z.boolean().optional(),removeAudio:z.boolean().optional(),
  voice:z.object({providerId:z.string(),voiceId:z.string(),name:z.string(),speed:z.number().positive(),volume:z.number().min(0)}).optional(),
});
export function restoreChoices(value:unknown):Inputs {
  const result=saved.safeParse(value);
  if (!result.success) throw Error('No saved choices for this version. Fill the fields and save them here first.');
  return result.data;
}
