/** Links use stable step identifiers. Changing order can break a link but can never redirect it. */
export type Input = 'image' | 'audio';
export type Kind = 'pixel' | 'pixel-scale' | 'title' | 'image' | 'edit' | 'tone' | 'upscale' | 'speech' | 'normalize' | 'video';
interface Tool {
  label: string;
  inputs: Input[];
  output: Input | 'video';
  field?: string;
  text?: string;
  options?: string[];
  range?: [string, number, number, number, number];
}
export const tools: Record<Kind, Tool> = {
  title: { label: 'Title card', inputs: [], output: 'image', field: 'Headline', text: 'A pause by the sea', options: ['Twilight', 'Lagoon', 'Apricot'] },
  pixel: { label: 'Pixel art', inputs: [], output: 'image', field: 'Pixel prompt', text: 'green apple with a leaf', range: ['Variation',0,100,1,42] },
  'pixel-scale': { label: 'Pixel enlargement', inputs: ['image'], output: 'image', options: ['512', '1024', '2048'] },
  image: { label: 'Generate image', inputs: [], output: 'image', field: 'Image prompt', text: 'Blue ceramic teapot on a sunlit kitchen table, natural morning light, watercolor' },
  edit: { label: 'Edit image', inputs: ['image'], output: 'image', field: 'Change to make', text: 'A red ceramic teapot in the same scene, warm sunlight', range: ['Strength', 0.1, 1, 0.05, 0.55] },
  tone: { label: 'Color filter', inputs: ['image'], output: 'image', options: ['Monochrome', 'Warm', 'Vibrant'] },
  upscale: { label: 'Resize image', inputs: ['image'], output: 'image', options: ['1080p', '4K'] },
  speech: { label: 'Make speech', inputs: [], output: 'audio', field: 'English script', text: 'Take a quiet moment. Listen to the waves, and breathe in the fresh sea air.', range: ['Speed', 0.5, 2, 0.1, 1] },
  normalize: { label: 'Level speech', inputs: ['audio'], output: 'audio', range: ['Peak in dB', -24, 0, 1, -3] },
  video: { label: 'Presenter video', inputs: ['image', 'audio'], output: 'video', options: ['Sage', 'Fern', 'Noor', 'Sky'] },
};
export const starters: { name:string; description:string; kinds:Kind[] }[] = [
  { name:'Narrated postcard', description:'Card, speech and presenter video', kinds:['title','speech','normalize','video'] },
  { name:'Product spotlight', description:'Local image, edit, upscale and video', kinds:['image','edit','upscale','speech','video'] },
  { name:'Pixel sticker', description:'Draw locally, filter and enlarge', kinds:['pixel','tone','pixel-scale'] },
  { name:'Print a card', description:'Color and resize without a model', kinds:['title','tone','upscale'] },
];
export interface Step { id:string; kind:Kind; text:string; option?:string; amount?:number; image?:string; audio?:string }
export interface Result {
  state:'working' | 'done' | 'failed' | 'stopped';
  note:string;
  fraction?:number;
  assetId?:string;
  name?:string;
  projectId?:string;
}
export interface Plan {
  id:string; name:string; steps:Step[]; serial:number; results:Record<string,Result>;
}
export const sources = (steps:Step[], type:Input) => steps.filter(s=>tools[s.kind].output===type);
export function addStep(steps:Step[], kind:Kind) {
  const spec=tools[kind];
  const step:Step={ id:crypto.randomUUID(),kind,text:spec.text??'',option:spec.options?.[0],amount:spec.range?.[4] };
  for (const input of spec.inputs) step[input]=sources(steps,input).at(-1)?.id;
  return [...steps,step];
}
export function createPlan(name='New workflow', kinds:Kind[]=[]):Plan {
  return { id:crypto.randomUUID(),name,serial:0,steps:kinds.reduce(addStep,[] as Step[]),results:{} };
}
export function problem(steps:Step[], index:number) {
  const step=steps[index]!, spec=tools[step.kind];
  for (const input of spec.inputs) {
    if (!sources(steps.slice(0,index),input).some(s=>s.id===step[input])) return 'Connect an earlier '+(input==='image'?'image':'audio')+' step.';
  }
  if (spec.field && !step.text.trim()) return 'Enter '+spec.field.toLowerCase()+'.';
  if (step.kind==='pixel' && step.text.trim().split(/\s+/).length>12) return 'Describe one object in up to 12 English words.';
  if (spec.options && !spec.options.includes(step.option??'')) return 'Choose an option.';
  if (spec.range && !(Number.isFinite(step.amount) && step.amount!>=spec.range[1] && step.amount!<=spec.range[2])) return 'Adjust '+spec.range[0].toLowerCase()+'.';
}
/** Any edits at or after this position invalidate the saved suffix, never the completed prefix. */
export function replaceSteps(plan:Plan, steps:Step[], from:number):Plan {
  const results:Plan['results']={};
  for(const step of steps.slice(0,from)) if(plan.results[step.id]) results[step.id]=plan.results[step.id]!;
  return {...plan,steps,results};
}

const prefix = 'ov.workflow.';
const key=(id:string)=>prefix+id;
export function readPlan(id:string):Plan|undefined {
  const raw=localStorage.getItem(key(id));
  if (!raw) return;
  const plan=JSON.parse(raw) as Plan;
  const ids=new Set(plan.steps.map(s=>s.id));
  if (plan.id!==id || typeof plan.name!=='string' || !Number.isInteger(plan.serial) ||
      ids.size!==plan.steps.length || plan.steps.some(s=>!Object.hasOwn(tools,s.kind) || typeof s.text!=='string')) throw Error('This workflow is damaged. Choose another saved workflow.');
  for(const row of Object.values(plan.results)) if(row.state==='working') {
    row.state='stopped';
    row.note='Interrupted. Continue from here.';
  }
  return plan;
}
export function savedPlans():Plan[] {
  const plans:Plan[]=[];
  if (typeof localStorage==='undefined') return plans;
  for (const name of Object.keys(localStorage)) if(name.startsWith(prefix)) {
    try { const plan=readPlan(name.slice(prefix.length)); if (plan) plans.push(plan); }
    catch { /* Preserve unreadable records for recovery. */ }
  }
  return plans;
}
export { workflowAssets } from '../../lib/workflow-assets.ts';
export function writePlan(plan:Plan):Plan {
  const saved=readPlan(plan.id);
  if ((saved?.serial??0)!==plan.serial) throw Error('Another tab changed this workflow. Open the saved version or save a copy.');
  const next={...plan,serial:plan.serial+1};
  localStorage.setItem(key(plan.id),JSON.stringify(next));
  return next;
}
export function forgetPlan(plan:Plan) {
  if (readPlan(plan.id)?.serial!==plan.serial) throw Error('Reopen the latest saved version before deleting.');
  localStorage.removeItem(key(plan.id));
}
