import { FRAME_SIZE, type BrandKit, type Consent, type Project } from '@openheygen/contracts';
import { brandFont, buildTimeline, FRAME_FONT_FAMILY, hasConsent, layerFont, layerLetters, layerTiming, loadBrand, loadFrameFonts, renderProblems, spokenText, type ExportFormat, type StudioStore } from '@openheygen/studio-core';
import { projectAssetIds } from '../pages/common/projects.ts';
import { exportProject, MAX_FILE_BYTES, toBase64 } from '../pages/projects/project-file.ts';

export const FORMAT = 'openheygen-render-1';
export const fontRoles = ['Title','Body','Label'] as const;
async function fonts(kit?: BrandKit) {
  const faces=[];
  for (const role of fontRoles) {
    const face=kit?.fonts?.[role];
    if (face) faces.push({role,id:face.id,name:face.name,
      ...(face.file && {data:(await toBase64(face.file)).join(''),type:face.file.type})});
  }
  return faces;
}

/** The same measurements and timeline must be available before recording in a second browser. */
export async function renderPlan(store: StudioStore, project: Project, format: ExportFormat) {
  const problems=await renderProblems(project,store);
  if (problems.length) throw Error(problems.join(' '));
  const {duration,clips,sceneStarts}=buildTimeline(project);
  await Promise.all([loadBrand(store,project.brandKitId,project.brandSnapshot),loadFrameFonts(project.scenes.map(s=>s.script).join(' '))]);
  const families=new Set([FRAME_FONT_FAMILY]);
  if (project.captions.enabled && project.captions.burnIn!==false)
    families.add(brandFont(project.brandSnapshot?.id ?? project.brandKitId,'Label',FRAME_FONT_FAMILY));
  for (const scene of project.scenes) for (const layer of scene.elements)
    if (layer.type==='text') families.add(layerFont(project.brandSnapshot?.id ?? project.brandKitId,layer));
    else if (layer.type==='chart') families.add(brandFont(project.brandSnapshot?.id ?? project.brandKitId,'Body',FRAME_FONT_FAMILY));
  const ctx=document.createElement('canvas').getContext('2d');
  if (!ctx) throw Error('Cannot check fonts in this browser.');
  // Load and measure a sample from the project's actual writing systems, without logging its text.
  const glyphs=new Set<string>();
  for (const scene of project.scenes) {
    const lines=[scene.script,...scene.elements.map(layerLetters)];
    for (const line of lines) for (const c of line) {
      if (glyphs.size>=96) break;
      if (c.codePointAt(0)!>127) glyphs.add(c);
    }
    if (glyphs.size>=96) break;
  }
  const metrics=[];
  for (const family of families) {
    const text='Studio 0123 sample'+Array.from(glyphs).join('');
    const font='600 40px '+family;
    await document.fonts.load(font,text);
    ctx.font=font;
    metrics.push({family,width:Math.round(ctx.measureText(text).width*10)/10});
  }
  return {
    format,...FRAME_SIZE[project.aspect],rate:30,duration,sceneStarts,metrics,
    spans:clips.map(c=>({scene:c.sceneIndex,start:c.start,end:c.start+c.duration,
      narration:Boolean(c.segment?.audioAssetId),video:Boolean(c.segment?.videoAssetId)})),
    layers:project.scenes.flatMap((scene,index)=>{
      const start=sceneStarts[index]!, length=(sceneStarts[index+1]??duration)-start;
      return scene.elements.filter(layer=>!layer.hidden).map(layer=>{
        const when=layerTiming(scene,layer);
        const clip=layer.type==='image' ? layer.video : undefined;
        return {scene:index,type:layer.type,start:start+when.from*length,end:start+when.to*length,
          ...(clip && {sourceStart:clip.inSec,sourceEnd:clip.outSec,loop:clip.loop,volume:clip.volume})};
      });
    }),
    backgroundAudio:!!project.music,backgroundVolume:project.music?.volume??0,
    volumes:project.scenes.map(s=>s.voice?.volume??1),
  };
}

export async function renderFile(store: StudioStore, project: Project, format: ExportFormat) {
  const plan=await renderPlan(store,project,format);
  const permissions:Array<{kind:string;id:string;basis:Consent['basis'];attestedAt:number}>=[];
  const add=(kind:string,id:string,consent?:Consent)=>{
    if (!consent || !hasConsent({consent})) throw Error('Confirm the media permissions before preparing this render.');
    permissions.push({kind,id,basis:consent.basis,attestedAt:consent.attestedAt});
  };
  for (const id of new Set(project.scenes.map(s=>s.avatarId))) if (id) add('avatar',id,(await store.avatars.get(id))?.consent);
  for (const id of new Set(project.scenes.map(s=>s.audioAssetId))) if (id) add('recording',id,(await store.assets.get(id))?.consent);
  for (const id of projectAssetIds(project)) if (!await store.assets.get(id))
    throw Error('A file used in this project is missing. Replace it before preparing the render.');
  const kit=project.brandSnapshot ?? (project.brandKitId ? await store.brandKits.get(project.brandKitId) : undefined);
  const meta={format:FORMAT,plan,permissions,fonts:await fonts(kit),pronunciation:project.scenes.map(spokenText)};
  const backup=await exportProject(store,project);
  const file=new Blob(['{"render":',JSON.stringify(meta),',"backup":',backup,'}'],{type:'application/json'});
  if (file.size>MAX_FILE_BYTES) throw Error('This render file exceeds 350 MB. Use the browser export or split it into shorter videos.');
  return file;
}
