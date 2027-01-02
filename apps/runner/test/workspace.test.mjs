import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearAccess, initialize, prune, workspace } from '../src/team/workspace.mjs';
import { enforceBrand, validatePolicy } from '../src/team/brand-policy.mjs';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`
    CREATE TABLE user(id TEXT PRIMARY KEY,name TEXT,email TEXT);
    CREATE TABLE organization(id TEXT PRIMARY KEY,name TEXT);
    CREATE TABLE member(id TEXT,userId TEXT,organizationId TEXT,role TEXT);
    CREATE TABLE invitation(id TEXT,inviterId TEXT,email TEXT,role TEXT,expiresAt DATE,organizationId TEXT,status TEXT);
    INSERT INTO user VALUES('a','Amy','a@example.org'),('b','Bo','b@example.org'),('c','Cal','c@example.org'),('d','Dee','d@example.org');
    INSERT INTO organization VALUES('team','Workshop'),('other','Elsewhere');
    INSERT INTO member VALUES('1','a','team','owner'),('2','b','team','editor'),('3','c','team','guest'),('4','d','team','editor');
  `);
  initialize(db);
  const run = (id,action,data={},now=1000) => workspace({db,user:{id,name:id},teamId:'team',action,data,now,enforceBrand,validatePolicy});
  const {id:folder} = run('a','folder',{name:'Launch',restricted:false,members:[]});
  const file = {format:'talking-video-project',version:1,project:{title:'Hello',scenes:[{script:'First scene'}],notes:['private']},avatars:[],assets:[]};
  const {id:projectId}=run('b','create',{folder,file:structuredClone(file)});
  const at = (id,action,data,now)=>run(id,action,{projectId,...data},now);
  return {run,at,db,file,folder,projectId};
}

test('CASL filters folders, previews, edit rights, discussions and alerts after revocation', t=>{
  const {at,run,db,folder} = fixture(t);
  assert.deepEqual(run('c','board').folders,[]);
  assert.throws(()=>at('c','review'),/unavailable/);
  assert.throws(()=>run('b','folder',{name:'Bad'}),/administrator/);
  run('a','folder',{id:folder,name:'Launch',restricted:false,members:['c']});
  assert.deepEqual(at('c','review').scripts,['First scene']);
  assert.throws(()=>at('c','claim',{revision:1}),/editing access/);
  at('c','comment',{text:'Please simplify',scene:1,mention:'b'});
  assert.equal(run('b','board').notices.length,1);
  const {id}=at('b','review').comments[0];
  at('b','comment',{text:'Done',scene:1,parent:id});
  assert.equal(run('c','board').notices.length,1);
  at('b','resolve',{id});
  assert.throws(()=>at('c','comment',{text:'Late',scene:1,parent:id}),/ended/);
  const {token} = at('b','claim',{revision:1});
  run('a','folder',{id:folder,name:'Launch',restricted:true,members:[]});
  assert.throws(()=>at('b','heartbeat',{token}),/unavailable/);
  assert.throws(()=>at('c','review'),/unavailable/);
  assert.equal(run('b','board').notices.length,0);
  clearAccess(db,'team','b');
});

test('single edit turn survives a request race, stale revisions, handover and dropped connections', t=>{
  const {at,file} = fixture(t);
  const claim = at('b','claim',{revision:1});
  assert.equal(JSON.parse(claim.file).project.notes,undefined);
  assert.throws(()=>at('a','create',{file}),/without a project ID/);
  assert.throws(()=>at('b','claim',{revision:1}),/Someone else/);
  at('a','request');
  assert.throws(()=>at('d','request'),/already waiting/);
  assert.equal(at('b','heartbeat',{token:claim.token,scene:1}).request,'a');
  assert.equal(at('b','save',{token:claim.token,revision:1,file}).revision,2);
  assert.throws(()=>at('b','save',{token:claim.token,revision:1,file}),/newer revision/);
  at('b','release',{token:claim.token});
  assert.throws(()=>at('a','claim',{revision:1}),/newer revision/);
  at('a','claim',{revision:2});
  assert.throws(()=>at('b','save',{token:claim.token,revision:2,file}),/ended/);
  assert.throws(()=>at('d','claim',{revision:2},2000),/Someone else/);
  const recovered = at('d','claim',{revision:2},49000);
  assert.equal(at('d','heartbeat',{token:recovered.token},50000).editor,'d');
});

test('moderation interrupts an edit, records an appeal and applies retention to discussions only',t=>{
  const {run,at,db}=fixture(t);
  const {token}=at('b','claim',{revision:1});
  at('b','comment',{text:'Review',scene:1});
  at('a','moderate',{reason:'Check the release'});
  assert.throws(()=>at('b','heartbeat',{token}),/turn ended/);
  at('b','appeal',{reason:'Permission confirmed'});
  assert.equal(run('a','board').projects[0].appeal,'Permission confirmed');
  at('a','moderate',{reason:null});
  assert.equal(at('b','claim',{revision:1}).revision,1);
  db.exec('UPDATE oh_threads SET at=1');
  run('a','retention',{days:7},8*86400000);
  assert.equal(at('b','review').comments.length,0);
  assert.equal(run('b','board').projects.length,1);
  assert.deepEqual(run('b','board').history,[]);
  assert.match(run('a','board').history[0].action,/retention/);
});

test('a new reply is kept when the comment it answers reaches the retention age',t=>{
  const {run,at,db}=fixture(t);
  const day=86400000, minute=60000, opened=1000;
  run('a','retention',{days:7},opened);
  at('a','comment',{text:'Is the opening line approved?',scene:1},opened);
  const parent=at('b','review',{},opened).comments[0].id;
  at('b','comment',{text:'Not yet.',scene:1,parent},opened+day);
  const answered=opened+7*day-10*minute;
  at('b','comment',{text:'Yes, legal signed it off today.',scene:1,parent},answered);
  const left=now=>{ prune(db,now); return at('a','review',{},now).comments.map(c=>c.text); };
  assert.equal(left(answered+5*minute).length,3);
  // The hourly clean-up after the opening comment turned seven days old.
  assert.deepEqual(left(answered+65*minute),['Is the opening line approved?','Not yet.','Yes, legal signed it off today.']);
  // Each reply goes at its own age. The opening comment goes with the last of them.
  assert.deepEqual(left(opened+8*day+minute),['Is the opening line approved?','Yes, legal signed it off today.']);
  assert.deepEqual(left(answered+7*day+minute),[]);
});
