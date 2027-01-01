import { FRAME_SIZE, type Project } from '@openheygen/contracts';
import { drawFrame, layerLetters, loadBrand, loadFrameFonts, loadFrameImages, sceneDuration, sceneInputHash, seenBySource, type StudioStore } from '@openheygen/studio-core';
import { exportProject, importProject, parseProjectFile } from '../projects/project-file.ts';
import { takeInputs } from '../common/projects.ts';
import { request, saveLease, type Lease } from './client.ts';

// Backups allocate fresh database IDs to avoid overwriting another person's files.
// Restore only the presenter references belonging to this shared revision.
export async function packageDraft(store:StudioStore,project:Project,lease?:Lease) {
  const blob = await exportProject(store,{...project,notes:[]},'share');
  if (blob.size>63*1024**2) throw Error('Reduce the media in this project to fit a 64 MB team upload.');
  const raw = await blob.text();
  const file = JSON.parse(raw) as {project:Project;avatars:{id:string}[]};
  const checked = parseProjectFile(raw);
  if (project.scenes.some((s,i)=>{
    const saved = checked.project.scenes[i]!;
    return s.avatarId!==saved.avatarId || s.audioAssetId!==saved.audioAssetId ||
      s.elements.some((layer,index)=>{
        const stored = saved.elements[index];
        return layer.type==='image' && layer.clipAssetId && (stored?.type!=='image' || layer.clipAssetId!==stored.clipAssetId);
      }) ||
      s.background.kind!==saved.background.kind || s.elements.length!==saved.elements.length || !!s.take!==!!saved.take;
  }) || !!project.music!==!!checked.project.music) throw Error('Some media is missing. Replace it in Studio before sharing.');
  if (lease) {
    const convert = (id:string) => lease.avatars[id] ?? id;
    await Promise.all(file.project.scenes.map(async scene=>{
      if (!scene.avatarId || convert(scene.avatarId)===scene.avatarId) return;
      // Backup import assigns fresh portrait IDs. Keep current takes usable when restoring shared IDs.
      const inputs = await takeInputs(scene);
      scene.avatarId=convert(scene.avatarId);
      if (inputs && scene.take) scene.take.inputHash=await sceneInputHash(
        seenBySource(scene,!scene.take.ignoresMotion),inputs.resolution,inputs.provider);
    }));
    file.avatars.forEach(a=>{ a.id=convert(a.id); });
    if (file.project.brandSnapshot) {
      const kit = file.project.brandSnapshot;
      if (lease.kit?.local===kit.id) kit.id=lease.kit.shared;
      kit.avatarIds = kit.avatarIds?.map(convert);
    }
  }
  const {width,height} = FRAME_SIZE[project.aspect];
  const scale = 480/Math.max(width,height);
  const canvas = Object.assign(document.createElement('canvas'),{width:Math.round(width*scale),height:Math.round(height*scale)});
  const context = canvas.getContext('2d');
  if (!context) throw Error('The browser could not paint the review. Close other tabs and try again.');
  await loadBrand(store,project.brandKitId,project.brandSnapshot);
  await loadFrameFonts(project.scenes.map(s=>s.script+s.elements.map(layerLetters).join('')).join(''));
  const {images,missing} = await loadFrameImages(project,store);
  if (missing.length) throw Error('One or more pictures could not be opened. Replace them before sharing.');
  const previews = project.scenes.map((scene,i)=>{
    drawFrame(context,project,i,sceneDuration(scene)/2,images);
    return canvas.toDataURL('image/jpeg',.8);
  });
  return {...file,previews};
}

export type Claim = {file:string;token:string;revision:number};
export async function checkout(store:StudioStore,userId:string,teamId:string,projectId:string,revision:number,signal:AbortSignal) {
  const grant = await request<Claim>('claim',{teamId,projectId,revision},signal);
  try {
    const source = parseProjectFile(grant.file).project;
    const {project,unconfirmed} = await importProject(store,grant.file);
    const avatars:Record<string,string> = {};
    project.scenes.forEach((s,i)=>{
      const original = source.scenes[i]?.avatarId;
      if (s.avatarId && original) avatars[s.avatarId]=original;
    });
    signal.throwIfAborted();
    const kit = source.brandSnapshot && project.brandSnapshot ?
      {local:project.brandSnapshot.id,shared:source.brandSnapshot.id} : undefined;
    saveLease({local:project.id,teamId,projectId,userId,revision:grant.revision,token:grant.token,avatars,kit});
    return {project,unconfirmed};
  } catch (e) {
    await request('release',{teamId,projectId,token:grant.token}).catch(()=>{});
    throw e;
  }
}
