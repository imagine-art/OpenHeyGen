import {Button,Modal,Notice} from '@openheygen/ui-theme';
import {useState} from 'react';
import {createPortal} from 'react-dom';
import {useApp} from '../../services.tsx';
import {useTask} from '../common/use-task.ts';
import {ConsentFields,consentFrom,NO_CONSENT} from './consent.tsx';
import {moveFavorite} from './library.tsx';
import {starterPhoto,type Starter} from './starters.ts';
import './starter-portrait.css';

/** Asks for permission, then saves a bundled portrait in the avatar library. */
export function StarterPortrait({person,onPick,close}:{person:Starter;onPick:(id:string)=>void;close:()=>void}){
 const [draft,edit]=useState(NO_CONSENT);
 const {store}=useApp(), task=useTask();
 const consent=consentFrom(draft);
 const save=()=>task.run(async({signal})=>{
   if(!consent||consent.basis!=='synthetic')return;
   const blob=await starterPhoto(person,signal);
   signal.throwIfAborted();
   const asset=await store.addAsset({kind:'image',name:person.name,blob});
   const id=crypto.randomUUID();
   try{
    signal.throwIfAborted();
    await store.avatars.put({id,starterId:person.id,photoAssetId:asset.id,name:person.name,consent,createdAt:Date.now()});
   }catch(error){await store.assets.remove(asset.id);throw error}
   // The portrait is saved by now. A full browser store must not report that it failed.
   try{moveFavorite('starter-'+person.id,id)}catch{}
   onPick(id);close();
 });
 return createPortal(<Modal title={'Save the portrait of '+person.name} open onClose={()=>{if(!task.busy)close()}}>
 <div className="hg-starter"><img src={person.photo} alt={person.name}/>
 <p>This sample portrait shows a fictional presenter. Confirm permission before saving it in your avatar library.</p>
 <ConsentFields value={draft} onChange={edit} only="synthetic"/>
 {task.error&&<Notice tone="danger">{task.error}</Notice>}
 <Button variant="primary" disabled={!consent||task.busy} onClick={()=>void save()}>Save and use avatar</Button>
 </div></Modal>,document.body);
}
