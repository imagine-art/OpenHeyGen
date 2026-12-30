import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile,rename,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runBatch,batchStatus} from '../src/batch.mjs';

async function setup(t){
  const root=await mkdtemp(join(tmpdir(),'studio-batch-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source=join(root,'input'),folder=join(root,'result');
  await mkdir(source);
  const plan={format:'mp4',sceneStarts:[0,2],duration:4,width:1280,height:720};
  const inputs=['A','B'].map(name=>join(source,name+'.render.json'));
  for(const file of inputs)await writeFile(file,JSON.stringify({render:{plan}}));
  const calls=[];
  const controller=new AbortController();
  const render=async({input,destination,progress})=>{
    calls.push(input);
    await progress(35);
    await writeFile(destination,'Output '+input,{flag:'wx'});
    return plan;
  };
  return {source,folder,inputs,calls,controller,signal:controller.signal,render};
}
test('stop leaves a resumable partial batch and preserves prior output',async t=>{
  const ctx=await setup(t);
  const first=await runBatch({...ctx,render:async options=>{
    if(options.input===ctx.inputs[1]){
      ctx.controller.abort();
      options.signal.throwIfAborted();
    }
    return ctx.render(options);
  }});
  assert.deepEqual(first.jobs.map(j=>j.state),['done','stopped']);
  const result=await runBatch({...ctx,signal:new AbortController().signal});
  assert.equal(result.saved,2);
  assert.deepEqual(result.jobs[0],first.jobs[0]);
  assert.deepEqual(ctx.calls,ctx.inputs);
  assert.deepEqual(await batchStatus(ctx.folder),result);
});
test('a partial write before publication resumes without rendering again',async t=>{
  const ctx=await setup(t);
  const result=await runBatch(ctx);
  const first=result.jobs[0];
  first.state='prepared';
  await rename(join(ctx.folder,first.output),join(ctx.folder,'.'+first.attempt+'-'+first.output));
  await writeFile(join(ctx.folder,'results.json'),JSON.stringify(result));
  const restored=await runBatch(ctx);
  assert.equal(restored.saved,2);
  assert.deepEqual(ctx.calls,ctx.inputs);
});
test('a missing source or an unrelated video is never replaced silently',async t=>{
  const ctx=await setup(t);
  await mkdir(ctx.folder);
  const existing=join(ctx.folder,'video-0001.mp4');
  await writeFile(existing,'Private');
  const result=await runBatch(ctx);
  assert.match(result.jobs[0].error,/already exists/);
  assert.equal(result.saved,1);
  assert.equal(await readFile(existing,'utf8'),'Private');
  await rm(ctx.inputs[0]);
  const next=await runBatch(ctx);
  assert.match(next.jobs[0].error,/regular Studio/);
  assert.deepEqual(ctx.calls,[ctx.inputs[1]]);
});
test('unrelated results, link targets and job names outside the input folder are rejected',async t=>{
  const ctx=await setup(t);
  await mkdir(ctx.folder);
  const file=join(ctx.folder,'results.json');
  await writeFile(file,JSON.stringify({jobs:[]}));
  await assert.rejects(runBatch(ctx),/not a usable/);
  await writeFile(file,JSON.stringify({format:'openheygen-batch-1',jobs:[{input:'../file.render.json',state:'pending'}]}));
  await assert.rejects(runBatch(ctx),/not a usable/);
  await rm(file);
  try {
    await symlink(ctx.inputs[0],file);
  } catch (e) {
    if (e?.code !== 'EPERM' || process.platform !== 'win32') throw e;
    await symlink(ctx.source,file,'junction');
  }
  await assert.rejects(runBatch(ctx),/valid results folder/);
  assert.equal(ctx.calls.length,0);
});
