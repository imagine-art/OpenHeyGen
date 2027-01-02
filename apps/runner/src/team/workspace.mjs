// Better Auth owns users, sessions, organizations, invitations and membership.
// These tables hold the studio-specific content attached to those records.
import { createMongoAbility, subject } from '@casl/ability';
import { randomUUID } from 'node:crypto';
import { RunnerError } from '../errors.mjs';

export const requireThat = (ok, message, status = 400) => {
  if (!ok) throw new RunnerError(status, 'workspace', message);
};
export function text(value, limit = 120) {
  requireThat(typeof value === 'string' && value.trim() && value.length <= limit && !value.includes('\0'),
    'Enter text of up to ' + limit + ' characters.');
  return value.trim();
}
const expiry = 45_000;
const day = 86400000;
export function initialize(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS oh_preferences (
      uid TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
      hide_email INTEGER DEFAULT 1, notify INTEGER DEFAULT 1, active TEXT
    );
    CREATE TABLE IF NOT EXISTS oh_settings (
      team TEXT PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
      days INTEGER DEFAULT 90, policy TEXT DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS oh_folders (
      id TEXT PRIMARY KEY, team TEXT REFERENCES organization(id) ON DELETE CASCADE,
      name TEXT, restricted INTEGER, members TEXT
    );
    CREATE TABLE IF NOT EXISTS oh_drafts (
      id TEXT PRIMARY KEY, folder TEXT REFERENCES oh_folders(id) ON DELETE CASCADE,
      title TEXT, revision INTEGER, snapshot TEXT, updated INTEGER, scene INTEGER DEFAULT 1,
      editor TEXT, token TEXT, expires INTEGER, request TEXT, moderation TEXT, appeal TEXT
    );
    CREATE TABLE IF NOT EXISTS oh_threads (
      id INTEGER PRIMARY KEY, project TEXT REFERENCES oh_drafts(id) ON DELETE CASCADE,
      parent INTEGER REFERENCES oh_threads(id) ON DELETE CASCADE, scene INTEGER,
      text TEXT, author TEXT, at INTEGER, resolved INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS oh_notifications (
      id INTEGER PRIMARY KEY, recipient TEXT, project TEXT REFERENCES oh_drafts(id) ON DELETE CASCADE,
      message TEXT, at INTEGER, seen INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS oh_activity (
      id INTEGER PRIMARY KEY, team TEXT REFERENCES organization(id) ON DELETE CASCADE,
      uid TEXT, name TEXT, action TEXT, at INTEGER
    );
    CREATE INDEX IF NOT EXISTS oh_draft_folder ON oh_drafts(folder);
    CREATE INDEX IF NOT EXISTS oh_messages ON oh_threads(project, at);
    CREATE INDEX IF NOT EXISTS oh_notify ON oh_notifications(recipient,at);
    CREATE INDEX IF NOT EXISTS oh_log ON oh_activity(team,at);
  `);
}

export function memberships(db, uid) {
  return db.prepare(`SELECT o.id,o.name,m.role,s.policy FROM member m JOIN organization o ON o.id=m.organizationId
    LEFT JOIN oh_settings s ON s.team=o.id WHERE m.userId=? ORDER BY o.name`).all(uid)
    .map(row=>({...row,policy:JSON.parse(row.policy ?? '{}')}));
}
export function audit(db,user,team,action) {
  db.prepare('INSERT INTO oh_activity(team,uid,name,action,at) VALUES(?,?,?,?,?)')
    .run(team,user.id,user.name,action,Date.now());
}
export function prune(db,now = Date.now()) {
  db.prepare('DELETE FROM oh_activity WHERE team IS NULL AND at<?').run(now - 90*day);
  for (const {id,days} of db.prepare('SELECT o.id,coalesce(s.days,90) days FROM organization o LEFT JOIN oh_settings s ON s.team=o.id').all()) {
    const before = now - days*day;
    db.prepare('DELETE FROM oh_activity WHERE team=? AND at<?').run(id,before);
    const inTeam = '(SELECT d.id FROM oh_drafts d JOIN oh_folders f ON f.id=d.folder WHERE f.team=?)';
    // Deleting an opening comment deletes its replies with it, however new they are. So old replies go first,
    // and an opening comment stays for as long as a newer reply still needs it.
    db.prepare(`DELETE FROM oh_threads WHERE parent IS NOT NULL AND at<? AND project IN ${inTeam}`).run(before,id);
    db.prepare(`DELETE FROM oh_threads WHERE parent IS NULL AND at<? AND project IN ${inTeam}
      AND NOT EXISTS (SELECT 1 FROM oh_threads reply WHERE reply.parent=oh_threads.id)`).run(before,id);
    db.prepare(`DELETE FROM oh_notifications WHERE at<? AND project IN ${inTeam}`).run(before,id);
  }
}

function permission(role,uid) {
  if (['admin','owner'].includes(role)) return createMongoAbility([{action:'manage',subject:'all'}]);
  const action = role === 'editor' ? ['review','edit'] : ['review'];
  return createMongoAbility([
    {action,subject:'Folder',conditions:{members:{$in:[uid]}}},
    ...(role === 'editor' ? [{action,subject:'Folder',conditions:{restricted:false}}] : []),
  ]);
}
export function clearAccess(db,teamId,userId) {
  db.prepare("UPDATE invitation SET status='canceled' WHERE inviterId=? AND organizationId=? AND status='pending'").run(userId,teamId);
  for (const folder of db.prepare('SELECT id,members FROM oh_folders WHERE team=?').all(teamId)) {
    db.prepare('UPDATE oh_folders SET members=? WHERE id=?')
      .run(JSON.stringify(JSON.parse(folder.members).filter(u=>u!==userId)),folder.id);
    releaseAccess(db,folder.id,userId);
  }
}
function releaseAccess(db,folder,uid) {
  db.prepare('UPDATE oh_drafts SET editor=NULL,token=NULL,expires=NULL WHERE editor=? AND folder=?').run(uid,folder);
  db.prepare('UPDATE oh_drafts SET request=NULL WHERE request=? AND folder=?').run(uid,folder);
  db.prepare('DELETE FROM oh_notifications WHERE recipient=? AND project IN (SELECT id FROM oh_drafts WHERE folder=?)').run(uid,folder);
}
const fields = 'id,folder,title,revision,editor,expires,request,moderation,appeal,updated,scene';
function describe(row,now,role) {
  const {expires,...item} = row;
  if (role==='guest') item.appeal=null;
  return {...item,editor:expires>now ? row.editor : null,request:expires>now ? row.request : null};
}

// Called synchronously, in one transaction after re-reading the authenticated membership.
export function workspace({db,user,teamId,action,data,validatePolicy,enforceBrand,now=Date.now()}) {
  const team = memberships(db,user.id).find(t=>t.id===teamId);
  requireThat(team,'You no longer have access to this workspace. Choose another team.',403);
  const acl = permission(team.role,user.id);
  const admin = acl.can('manage','all');
  const log = action => audit(db,user,teamId,action);
  const adminOnly = () => requireThat(admin,'Ask an administrator to make this change.',403);
  const members = db.prepare(`SELECT m.id,m.userId,m.role,u.name,CASE WHEN p.hide_email=0 THEN u.email END email
    FROM member m JOIN user u ON m.userId=u.id LEFT JOIN oh_preferences p ON p.uid=u.id WHERE m.organizationId=?`).all(teamId);
  const folders = db.prepare('SELECT * FROM oh_folders WHERE team=?').all(teamId)
    .map(f=>subject('Folder',{...f,restricted:Boolean(f.restricted),members:JSON.parse(f.members)}));
  const readable = folders.filter(f=>acl.can('review',f));
  const member = uid => members.find(m=>m.userId===uid);
  function notify(recipient,project,message) {
    if (!member(recipient) || recipient===user.id || db.prepare('SELECT notify FROM oh_preferences WHERE uid=?').get(recipient)?.notify===0) return;
    db.prepare('INSERT INTO oh_notifications(recipient,project,message,at) VALUES(?,?,?,?)').run(recipient,project,message,now);
  }
  if (action==='board') {
    const projects = readable.flatMap(f=>db.prepare(`SELECT ${fields} FROM oh_drafts WHERE folder=? ORDER BY updated DESC`).all(f.id).map(d=>describe(d,now,team.role)));
    const visible = new Set(projects.map(p=>p.id));
    const notices = db.prepare('SELECT id,project,message,at,seen FROM oh_notifications WHERE recipient=? ORDER BY at DESC')
      .all(user.id).filter(n=>visible.has(n.project)).slice(0,100);
    const history = admin ? db.prepare('SELECT at,name,action FROM oh_activity WHERE team=? ORDER BY id DESC LIMIT 100').all(teamId) : [];
    // Each link is a private invitation. Only the person sending it may see the link again.
    const invitations = admin ? db.prepare("SELECT id,email,role,expiresAt FROM invitation WHERE organizationId=? AND inviterId=? AND status='pending'").all(teamId,user.id)
      .map(i=>({...i,expiresAt:new Date(i.expiresAt).getTime()})).filter(i=>i.expiresAt>now) : [];
    return {team,me:user.id,members,folders:readable,projects,notices,history,invitations,
      days:db.prepare('SELECT days FROM oh_settings WHERE team=?').get(teamId)?.days ?? 90};
  }
  if (action==='policy') {
    adminOnly();
    requireThat(data.policy && typeof data.policy==='object' && !Array.isArray(data.policy) && Buffer.byteLength(JSON.stringify(data.policy))<=262144,
      'Choose a brand policy smaller than 256 KB.');
    try { validatePolicy(data.policy); } catch(e) { requireThat(false,e.message); }
    db.prepare('INSERT INTO oh_settings(team,policy) VALUES(?,?) ON CONFLICT(team) DO UPDATE SET policy=excluded.policy').run(teamId,JSON.stringify(data.policy));
    log('Changed brand permissions');
    return {...team,policy:data.policy};
  }
  if (action==='retention') {
    adminOnly();
    requireThat([7,30,90,365].includes(data.days),'Choose a retention period.');
    db.prepare('INSERT INTO oh_settings(team,days) VALUES(?,?) ON CONFLICT(team) DO UPDATE SET days=excluded.days').run(teamId,data.days);
    prune(db,now); log('Set discussion and activity retention to ' + data.days + ' days');
    return;
  }
  if (action==='read') {
    db.prepare('UPDATE oh_notifications SET seen=1 WHERE recipient=? AND project IN (SELECT d.id FROM oh_drafts d JOIN oh_folders f ON f.id=d.folder WHERE f.team=?)')
      .run(user.id,teamId);
    return;
  }
  if (action==='folder') {
    adminOnly();
    const id = data.id ? text(data.id) : randomUUID();
    const previous = folders.find(f=>f.id===id);
    requireThat(!data.id || previous,'Refresh your folders and try again.');
    requireThat(Array.isArray(data.members) && data.members.every(id=>member(id)) && typeof data.restricted==='boolean','Choose current team members.');
    const name = text(data.name);
    const updated = subject('Folder',{id,name,restricted:data.restricted,members:data.members});
    db.prepare(`INSERT INTO oh_folders VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      name=excluded.name,restricted=excluded.restricted,members=excluded.members`).run(id,teamId,name,Number(data.restricted),JSON.stringify(data.members));
    for (const m of members) if (!permission(m.role,m.userId).can('review',updated)) releaseAccess(db,id,m.userId);
    log((previous ? 'Updated access to ' : 'Created folder ') + name);
    return {id};
  }
  requireThat(action!=='create' || !data.projectId,'Create a new team copy without a project ID.');
  const project = data.projectId ? db.prepare(`SELECT ${fields},token FROM oh_drafts WHERE id=?`).get(text(data.projectId)) : null;
  const folder = readable.find(f=>f.id===(project?.folder ?? data.folder));
  requireThat(folder && (project || action==='create'),'This project is unavailable or your folder access changed.',403);
  const canEdit = acl.can('edit',folder);
  if (action==='create' || action==='save') {
    requireThat(canEdit && !project?.moderation,'This project cannot be edited right now.',403);
    if (action==='save') requireThat(project.editor===user.id && project.token===data.token && project.expires>now && data.revision===project.revision,
      'The editing turn ended or a newer revision exists. Keep this draft locally and reopen the team project.',409);
    const id = project?.id ?? randomUUID();
    const file = data.file;
    requireThat(file?.format==='talking-video-project' && file.version===1 && Array.isArray(file.assets) && Array.isArray(file.avatars) &&
      Array.isArray(file.project?.scenes) && file.project.scenes.length>0 &&
      file.project.scenes.every(s=>typeof s?.script==='string'),'Choose a project exported by Studio.');
    delete file.project.notes;
    file.project.id = id;
    const previous = project && JSON.parse(db.prepare('SELECT snapshot FROM oh_drafts WHERE id=?').get(id).snapshot).project;
    try { enforceBrand({projectId:id,project:file.project,policy:team.policy,role:team.role,previous,avatars:file.avatars,assets:file.assets}); }
    catch(e) { requireThat(false,e.message,403); }
    const title = text(file.project.title,300);
    const revision = (project?.revision ?? 0)+1;
    if (project) db.prepare('UPDATE oh_drafts SET title=?,revision=?,snapshot=?,updated=? WHERE id=?').run(title,revision,JSON.stringify(file),now,id);
    else db.prepare('INSERT INTO oh_drafts(id,folder,title,revision,snapshot,updated) VALUES(?,?,?,?,?,?)').run(id,folder.id,title,revision,JSON.stringify(file),now);
    log('Saved ' + title + ' · revision ' + revision);
    return {id,revision};
  }
  const active = !!project.editor && project.expires>now;
  const reserved = !project.editor && project.expires>now && project.request;
  const owns = active && project.editor===user.id && project.token===data.token;
  const editable = !project.moderation && canEdit;
  const details = () => describe(db.prepare(`SELECT ${fields} FROM oh_drafts WHERE id=?`).get(project.id),now,team.role);
  switch (action) {
    case 'review': {
      const comments = db.prepare('SELECT * FROM oh_threads WHERE project=? ORDER BY id').all(project.id);
      const file = data.revision===project.revision ? undefined : JSON.parse(db.prepare('SELECT snapshot FROM oh_drafts WHERE id=?').get(project.id).snapshot);
      const scripts = file?.project.scenes.map(({script})=>script);
      const previews = file?.project.scenes.map((_,index)=>{
        const image = file.previews?.[index];
        return typeof image==='string' && image.startsWith('data:image/jpeg;base64,') ? image : null;
      });
      return {project:details(),comments,scripts,previews};
    }
    case 'claim': {
      requireThat(editable,'Ask a team administrator for editing access.',403);
      requireThat(!reserved || reserved===user.id,'The previous editor handed this turn to another teammate. Try again in a moment.',409);
      requireThat(!active || owns,'Someone else is editing. Request their turn.',409);
      requireThat(data.revision===project.revision,'A newer revision exists. Reopen the project from the team.',409);
      const token = owns ? project.token : randomUUID();
      db.prepare('UPDATE oh_drafts SET editor=?,token=?,expires=?,request=? WHERE id=?').run(user.id,token,now+expiry,owns?project.request:null,project.id);
      log('Started editing ' + project.title);
      return {token,revision:project.revision,file:data.recover ? undefined : db.prepare('SELECT snapshot FROM oh_drafts WHERE id=?').get(project.id).snapshot};
    }
    case 'heartbeat': {
      requireThat(editable && owns,'This turn ended. Your local copy is safe. Reopen the team project to continue.',409);
      db.prepare('UPDATE oh_drafts SET expires=?,scene=? WHERE id=?').run(now+expiry,Number.isSafeInteger(data.scene) && data.scene>0 ? data.scene : 1,project.id);
      return details();
    }
    case 'request': {
      requireThat(editable && active && project.editor!==user.id,'Refresh the project and start an editing turn.');
      requireThat(!project.request || project.request===user.id,'A colleague is already waiting. Try again in a moment.',409);
      if (!project.request) notify(project.editor,project.id,user.name + ' wants to edit ' + project.title);
      db.prepare('UPDATE oh_drafts SET request=? WHERE id=?').run(user.id,project.id);
      return;
    }
    case 'withdraw-request': {
      requireThat(project.request===user.id,'The request already ended. Refresh your team projects.',409);
      db.prepare('UPDATE oh_drafts SET request=NULL WHERE id=?').run(project.id);
      return;
    }
    case 'release':
    case 'decline': {
      requireThat(owns,'You are no longer the active editor.',409);
      if (project.request) notify(project.request,project.id,action==='decline' ? 'The editor needs more time.' : 'You can now edit ' + project.title);
      if (action==='release') {
        // Give the waiting editor a full turn to claim the handoff before anyone else can.
        db.prepare('UPDATE oh_drafts SET editor=NULL,token=NULL,expires=? WHERE id=?').run(project.request ? now+expiry : null,project.id);
        log('Released ' + project.title);
      } else db.prepare('UPDATE oh_drafts SET request=NULL WHERE id=?').run(project.id);
      return;
    }
    case 'delete': {
      adminOnly();
      requireThat(!active && !reserved && data.revision===project.revision,'This project changed or someone is editing it. Refresh before deleting.',409);
      db.prepare('DELETE FROM oh_drafts WHERE id=?').run(project.id);
      log('Deleted team project ' + project.title);
      return;
    }
    case 'comment': {
      const parent = data.parent ?? null;
      requireThat(parent===null || (Number.isSafeInteger(parent) && db.prepare('SELECT id FROM oh_threads WHERE id=? AND project=? AND parent IS NULL AND resolved=0').get(parent,project.id)),
        'This discussion has ended. Start a new one.');
      requireThat(Number.isSafeInteger(data.scene) && data.scene>0,'Choose a scene.');
      const body = text(data.text,3000);
      const target = data.mention && member(data.mention);
      requireThat(!data.mention || (target && permission(target.role,target.userId).can('review',folder)),'Choose someone who can see this folder.');
      db.prepare('INSERT INTO oh_threads(project,parent,scene,text,author,at) VALUES(?,?,?,?,?,?)')
        .run(project.id,parent,data.scene,target ? '@'+target.name+' '+body : body,user.id,now);
      if (target) notify(target.userId,project.id,user.name + ' mentioned you in ' + project.title);
      if (parent) {
        const {author} = db.prepare('SELECT author FROM oh_threads WHERE id=?').get(parent);
        if (author!==target?.userId) notify(author,project.id,user.name + ' replied in ' + project.title);
      }
      return;
    }
    case 'resolve': {
      requireThat(canEdit && Number.isSafeInteger(data.id),'Only an editor can resolve this thread.',403);
      db.prepare('UPDATE oh_threads SET resolved=1-resolved WHERE id=? AND project=? AND parent IS NULL').run(data.id,project.id);
      return;
    }
    case 'moderate': {
      adminOnly();
      const reason = data.reason===null ? null : text(data.reason,600);
      db.prepare('UPDATE oh_drafts SET moderation=?,appeal=NULL,editor=NULL,token=NULL,expires=NULL,request=NULL WHERE id=?').run(reason,project.id);
      log((reason ? 'Paused edits to ' : 'Restored ') + project.title);
      return;
    }
    case 'appeal': {
      requireThat(project.moderation && !project.appeal && canEdit,'Only a paused project without a pending appeal can be submitted.');
      db.prepare('UPDATE oh_drafts SET appeal=? WHERE id=?').run(text(data.reason,1200),project.id);
      for (const m of members.filter(m=>['owner','admin'].includes(m.role))) notify(m.userId,project.id,'Review the appeal for ' + project.title);
      log('Appealed ' + project.title);
      return;
    }
    default: requireThat(false,'This workspace action does not exist.',404);
  }
}
