import { expect, test } from 'vitest';
import type { TextElement } from '@openheygen/contracts';
import { draftProject } from '../common/projects.ts';
import { reviewedCopy, translationLines } from './copy.ts';
import { bounded, invalidRegion, paintRegions, type Region } from './regions.ts';

const box:Region={left:18,top:15,width:200,height:80,from:1,until:2,text:'Hola',source:'Hello',fill:'#000000',ink:'#ffffff'};

test('clamp a dragged box to actual pixels and the imported duration',()=>{
  const media={width:160,height:90,seconds:1.8};
  const rect=bounded({...box,left:18.3,top:14.75},media);
  expect(rect).toMatchObject({left:18,top:15,width:142,height:75,from:1,until:1.8});
  expect(invalidRegion(rect)).toBe(false);
  expect(invalidRegion({...box,text:' '})).toBe(true);
  expect(invalidRegion({...box,from:2})).toBe(true);
});

test('timed titles draw nothing before or after the selected interval',()=>{
  const paint=paintRegions([box]);
  const ctx={drawImage:()=>{throw Error('Paint escaped its time range');}} as unknown as CanvasRenderingContext2D;
  paint(ctx,.9999);
  paint(ctx,2);
});

test('project translation leaves unselected text and the original project alone',()=>{
  const project=draftProject({title:'Walk',scripts:['Here we are.']});
  const note:TextElement={id:'sign',type:'text',name:'Sign',text:'Left',size:26,weight:600,color:'#135',align:'left',
    x:.2,y:.2,w:.4,h:.1,from:.1,to:.8};
  project.scenes[0]!.elements=[note,{...note,text:'Venue',id:'venue',x:.6}];
  const lines=translationLines(project,true,['venue']);
  expect(lines.map(l=>l.text)).toEqual(['Here we are.','Left']);
  const copy=reviewedCopy(project,'Spanish',lines,['Aquí estamos.','Izquierda'],null);
  expect(copy.scenes[0]!.elements[0]).toMatchObject({text:'Izquierda'});
  expect(copy.scenes[0]!.elements[1]).toMatchObject({text:'Venue',x:.6,from:.1,to:.8});
  expect(project.scenes[0]!.elements[0]).toMatchObject({text:'Left'});
});

test('a chart offers its title and names, and keeps its numbers',()=>{
  const project=draftProject({title:'Chart',scripts:['Here we are.']});
  project.scenes[0]!.elements=[{id:'c',type:'chart',name:'Chart',chart:'columns',title:'Visitors',rows:[{label:'2024',value:3},{label:'Spring',value:5},{label:'Q1',value:6},{label:'年',value:7}],
    color:'#257de0',ink:'#191919',x:0,y:0,w:1,h:1,from:0,to:1}];
  const lines=translationLines(project,true);
  expect(lines.map(l=>l.text)).toEqual(['Here we are.','Visitors','Spring','年']);
  const copy=reviewedCopy(project,'Spanish',lines,['Aquí estamos.','Visitantes','Primavera','Año'],null);
  expect(copy.scenes[0]!.elements[0]).toMatchObject({title:'Visitantes',rows:[{label:'2024',value:3},{label:'Primavera',value:5},{label:'Q1',value:6},{label:'Año',value:7}]});
  expect(project.scenes[0]!.elements[0]).toMatchObject({title:'Visitors'});
});
