'use strict';
// Server only. DATABASE_URL is supplied by Vercel, never by the browser.
const { Pool } = require('pg');
const { randomBytes, scrypt, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { isIP } = require('node:net');
const MFA=require('../server/auth');
const {normalizeCourse}=require('../server/course-validation');
const derive = promisify(scrypt);
let pool;
const COOKIE='__Host-sq_session';
const DEVICE='__Host-sq_browser';
const DAYS=30;
const ADMIN_SECONDS=12*3600;
const LOGIN_ERROR='Incorrect sign-in details or authentication code.';
const AUTH_FAILURES=new Set(['login','guest','register','password-change','logout-all','mfa-start','mfa-confirm','admin-ban','admin-unban','admin-delete','admin-reset','admin-list','admin-detail','admin-bans','course-publish']);
const catalog=JSON.parse(readFileSync(path.join(process.cwd(),'assets/data.js'),'utf8').match(/window\.SQ_DATA\s*=\s*([\s\S]*?)\s*;\s*$/)[1]);
const topics=new Map(catalog.modules.flatMap(m=>m.topics).map(t=>[t.id,t]));
const modules=new Set(catalog.modules.map(m=>m.id));
const questions=new Map([...catalog.questions,...(catalog.legacyQuestions||[])].map(q=>[q.id,q]));
const kinds=new Set(['topic','boss','mock','mistakes','practice','bank','notes','daily']);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v)?v:'';
const hash=v=>createHash('sha256').update(v).digest('hex');
const bounded=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const date=v=>{const n=typeof v==='string'?Date.parse(v):NaN;return new Date(Number.isFinite(n)?Math.min(n,Date.now()):Date.now()).toISOString();};
const fail=(status,message)=>Object.assign(new Error(message),{status});
const authFields='accountId name username password code publicName upgradeGuest';
const reauthFields='accountId currentPassword code newPassword target ip';
const actionFields=Object.freeze({session:'',guest:authFields,register:authFields,login:authFields,logout:'accountId','password-change':reauthFields,'logout-all':reauthFields,'mfa-start':reauthFields,'mfa-confirm':reauthFields,'admin-list':'accountId offset search','admin-bans':'accountId','admin-detail':'accountId target','admin-ban':reauthFields,'admin-unban':reauthFields,'admin-delete':reauthFields,'admin-reset':reauthFields,leaderboard:'offset view',sync:'accountId state imported generation',privacy:'accountId publicName','verified-start':'accountId scope','verified-submit':'accountId attemptId answers','verified-status':'accountId','account-export':'accountId','courses-list':'accountId','course-get':'accountId courseId','course-mark':'accountId courseId topicId','course-publish':'accountId course currentPassword code','groups-list':'accountId','group-get':'accountId groupId','group-create':'accountId name courseId','group-join':'accountId inviteCode','group-rotate':'accountId groupId','group-leave':'accountId groupId','group-archive':'accountId groupId'});
function validateEnvelope(b){
 if(!Object.hasOwn(actionFields,b.action))throw fail(400,'Unknown action.');
 const allowed=new Set(['action',...actionFields[b.action].split(' ')]);
 for(const [key,value] of Object.entries(b)){
  if(!allowed.has(key))throw fail(400,'Unexpected request field.');
  if(['publicName','upgradeGuest','imported'].includes(key)&&typeof value!=='boolean')throw fail(400,'Invalid boolean field.');
  if(['offset','generation'].includes(key)&&(!Number.isSafeInteger(value)||value<0))throw fail(400,'Invalid number field.');
  if(!['action','state','answers','course','offset','generation','publicName','upgradeGuest','imported'].includes(key)&&(typeof value!=='string'||Buffer.byteLength(value)>256))throw fail(400,'Invalid text field.');
 }
 if(b.view!==undefined&&!['study','verified'].includes(b.view))throw fail(400,'Invalid leaderboard view.');
}
function db(){
 if(!process.env.DATABASE_URL)throw fail(503,'Cloud service is not configured.');
 if(!pool){
  const url=new URL(process.env.DATABASE_URL);
  url.searchParams.set('sslmode','verify-full');
  pool=new Pool({connectionString:url.toString(),max:3,connectionTimeoutMillis:10000,idleTimeoutMillis:15000,statement_timeout:12000});
  pool.on('error',()=>console.error('SQ idle database connection error'));
 }
 return pool;
}
function profile(u){return {id:u.public_id,username:u.username,name:u.display_name,kind:u.username?'registered':'guest',admin:u.role==='admin',publicName:u.public_name,generation:u.progress_generation||0,mfaEnabled:u.mfa_enabled===true,mfaAvailable:u.role==='admin'&&/^[0-9a-f]{64}$/i.test(process.env.SQ_MFA_KEY||'')};}
function tokenCookie(req,name){const match=(req.headers.cookie||'').match(new RegExp('(?:^|;\\s*)'+name+'=([a-f0-9]{64})(?:;|$)'));return match?match[1]:null;}
function sessionToken(req){return tokenCookie(req,COOKIE);}
function cookie(res,token,age=DAYS*86400,name=COOKIE){
 const value=name+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
 const previous=res.getHeader('Set-Cookie');res.setHeader('Set-Cookie',previous?[].concat(previous,value):value);
}
function validIp(value){
 if(typeof value!=='string')return null;
 const ip=value.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/,'');
 return isIP(ip)?ip:null;
}
// Vercel supplies this header; do not trust client-supplied X-Forwarded-For.
function requestIp(req){return validIp(req.headers['x-vercel-forwarded-for']);}
async function browserOwner(c,device){
 const {rows}=await c.query('SELECT u.* FROM sq.browser_accounts b JOIN sq.users u ON u.id=b.user_id WHERE b.token_hash=$1 FOR UPDATE OF u',[hash(device)]);
 return rows[0]||null;
}
async function lockBrowser(c,device){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[hash(device)]);}
async function bindBrowser(c,device,user){await c.query('INSERT INTO sq.browser_accounts(token_hash,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[hash(device),user.id]);}
async function rememberIp(c,user,ip){if(ip)await c.query('UPDATE sq.users SET last_ip=$2::inet WHERE id=$1 AND last_ip IS DISTINCT FROM $2::inet',[user.id,ip]);}

// Existing sessions keep their original absolute expiry. New administrative sessions are shorter.
const sessionCondition="s.expires_at>now() AND s.auth_epoch=u.auth_epoch AND s.role_at_issue=u.role AND (NOT u.mfa_enabled OR s.mfa_verified) AND ((u.role='admin' AND s.security_started_at>now()-interval '12 hours' AND s.last_activity_at>now()-interval '30 minutes') OR (u.role<>'admin' AND s.last_activity_at>now()-interval '7 days'))";
async function current(req,client=db(),touch=true,lock=false){
 const token=sessionToken(req);if(!token)return null;
 const tokenHash=hash(token);
 const {rows}=await client.query('SELECT u.*,s.last_activity_at AS session_activity,s.mfa_verified AS session_mfa,s.recovery_at AS session_recovery_at FROM sq.sessions s JOIN sq.users u ON u.id=s.user_id WHERE s.token_hash=$1 AND '+sessionCondition+(lock?' FOR UPDATE OF s':''),[tokenHash]);
 const user=rows[0]||null;
 if(user&&touch&&Date.now()-new Date(user.session_activity).getTime()>60000)await client.query("UPDATE sq.sessions SET last_activity_at=now() WHERE token_hash=$1 AND last_activity_at<now()-interval '1 minute'",[tokenHash]);
 return user;
}
async function lockedActive(c,req,expected){
 // All sensitive identity/progress writes serialize on the same account row.
 const locked=await c.query('SELECT id FROM sq.users WHERE id=$1 FOR UPDATE',[expected.id]);
 if(!locked.rows[0])throw fail(401,'Please sign in again.');
 const fresh=await current(req,c,false,true);
 if(!fresh||fresh.id!==expected.id)throw fail(401,'Please sign in again.');
 return fresh;
}
async function newSession(client,user,req,{mfa=false,recovery=false}={}){
 const token=randomBytes(32).toString('hex'),old=sessionToken(req);
 if(old)await client.query('DELETE FROM sq.sessions WHERE token_hash=$1',[hash(old)]);
 const age=user.role==='admin'?ADMIN_SECONDS:DAYS*86400;
 await client.query("INSERT INTO sq.sessions(token_hash,user_id,expires_at,auth_epoch,role_at_issue,mfa_verified,recovery_at) VALUES($1,$2,now()+($3::integer*interval '1 second'),$4,$5,$6,CASE WHEN $7::boolean THEN now() ELSE NULL END)",[hash(token),user.id,age,user.auth_epoch,user.role,mfa,recovery]);
 return {token,age};
}
async function securityEvent(client,event,user=null){
 await client.query('INSERT INTO sq.security_events(event,subject_hash) VALUES($1,$2)',[event,user?hash(user.id):null]);
}
async function verifyFactor(c,user,code){
 if(!user.mfa_enabled)return {mfa:false,recovery:false};
 const {rows}=await c.query('SELECT secret_cipher,last_step,recovery_hashes FROM sq.admin_mfa WHERE user_id=$1 FOR UPDATE',[user.id]);
 const row=rows[0];if(!row)throw fail(503,'Administrator authentication is temporarily unavailable.');
 const recovery=MFA.recoveryIndex(code,row.recovery_hashes);
 if(recovery>=0){
  const next=row.recovery_hashes.filter((_,i)=>i!==recovery);
  await c.query('UPDATE sq.admin_mfa SET recovery_hashes=$2::text[] WHERE user_id=$1',[user.id,next]);
  await securityEvent(c,'mfa-recovery-used',user);
  return {mfa:true,recovery:true};
 }
 if(typeof code!=='string'||!/^\d{6}$/.test(code))throw fail(401,LOGIN_ERROR);
 const seed=MFA.decryptSeed(row.secret_cipher,user.id);
 const step=MFA.matchStep(seed,code,row.last_step);
 if(step===null)throw fail(401,LOGIN_ERROR);
 await c.query('UPDATE sq.admin_mfa SET last_step=$2 WHERE user_id=$1',[user.id,step]);
 return {mfa:true,recovery:false};
}
async function freshCredentials(c,req,user,body,{recoveryEnrollment=false}={}){
 const fresh=await lockedActive(c,req,user);
 if(!fresh.username||!await verifyPassword(password(body.currentPassword),fresh.password_hash))throw fail(401,LOGIN_ERROR);
 // A recent recovery-authenticated session can replace a lost authenticator, but cannot use
 // this exception for password changes or destructive admin operations.
 if(recoveryEnrollment&&fresh.mfa_enabled&&fresh.session_recovery_at&&Date.now()-new Date(fresh.session_recovery_at).getTime()<600000)return {fresh,factor:{mfa:true,recovery:true}};
 return {fresh,factor:await verifyFactor(c,fresh,body.code)};
}
async function revokeAll(c,user){
 const {rows}=await c.query('UPDATE sq.users SET auth_epoch=auth_epoch+1 WHERE id=$1 RETURNING *',[user.id]);
 await c.query('DELETE FROM sq.sessions WHERE user_id=$1',[user.id]);
 return rows[0];
}
async function tx(fn){const c=await db().connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}}
async function limit(key,max,seconds){
 const bucket=hash(key);
 const {rows}=await db().query("INSERT INTO sq.rate_limits(bucket,window_start,hits) VALUES($1,now(),1) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN sq.rate_limits.window_start < now()-($2::integer*interval '1 second') THEN 1 ELSE sq.rate_limits.hits+1 END,window_start=CASE WHEN sq.rate_limits.window_start < now()-($2::integer*interval '1 second') THEN now() ELSE sq.rate_limits.window_start END RETURNING hits",[bucket,seconds]);
 if(rows[0].hits>max)throw fail(429,'Too many requests. Please try again later.');
}
function username(v){const s=bounded(v,100).toLowerCase();if(!/^[a-z0-9_]{3,30}$/.test(s))throw fail(400,'Username must contain 3–30 letters, numbers or underscores.');return s;}
function displayName(v){const s=bounded(v,100).normalize('NFKC');if(s.length<2||s.length>40||!/^[\p{L}\p{N} _.'-]+$/u.test(s))throw fail(400,'Enter a 2–40 character display name (letters, numbers, spaces or simple punctuation).');return s;}
function password(v,signup=false){if(typeof v!=='string'||Buffer.byteLength(v)>128||[...v].length<(signup?15:1))throw fail(400,signup?'Use a password or passphrase of at least 15 characters, at most 128 bytes.':'Enter your password.');return v;}
async function passwordHash(p){const salt=randomBytes(16);const out=await derive(p,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});return salt.toString('hex')+':'+out.toString('hex');}
async function verifyPassword(p,stored){const m=typeof stored==='string'&&stored.match(/^([a-f0-9]{32}):([a-f0-9]{128})$/);const salt=m?Buffer.from(m[1],'hex'):Buffer.alloc(16);const actual=await derive(p,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});return !!m&&timingSafeEqual(actual,Buffer.from(m[2],'hex'));}
function normalizeState(input){
 if(!record(input))throw fail(400,'Invalid study progress.');
 const lessons={},lessonPositions={},attempts=[];
 for(const [tid,v] of Object.entries(record(input.lessons)?input.lessons:{}))if(topics.has(tid)&&v?.completed===true)lessons[tid]={completed:true,completedAt:date(v.completedAt)};
 for(const [tid,v] of Object.entries(record(input.lessonPositions)?input.lessonPositions:{}))if(topics.has(tid)&&Number.isInteger(v))lessonPositions[tid]=Math.max(0,Math.min(v,topics.get(tid).slides.length-1));
 if(!Array.isArray(input.attempts))throw fail(400,'Invalid attempt history.');
 if(input.attempts.length>2000)throw fail(413,'History exceeds the current cloud import limit. Keep a local backup.');
 const attemptIds=new Set();
 for(const a of input.attempts){
  if(!record(a)||!id(a.id)||attemptIds.has(a.id)||!kinds.has(a.kind)||!Array.isArray(a.answers)||a.answers.length>400)continue;
  const answers=[],seen=new Set();
  for(const x of a.answers){
   const q=record(x)?questions.get(x.questionId):null;if(!q||seen.has(q.id))continue;seen.add(q.id);
   const selected=Array.isArray(x.selected)?[...new Set(x.selected.filter(i=>Number.isInteger(i)&&i>=0&&i<q.options.length))].sort((a,b)=>a-b):[];
   const correct=selected.length===q.correct.length&&selected.every((n,i)=>n===[...q.correct].sort((a,b)=>a-b)[i]);
   answers.push({questionId:q.id,selected,correct});
  }
  if(!answers.length)continue;attemptIds.add(a.id);
  const topicId=topics.has(a.topicId)?a.topicId:null,moduleId=modules.has(a.moduleId)?a.moduleId:null;
  const score=answers.filter(x=>x.correct).length,total=answers.length;
  const label=a.kind==='topic'?(topics.get(topicId)?.title||'Topic')+' · Topic Battle':a.kind==='boss'?'Module '+(moduleId||'').toUpperCase()+' · Boss Battle':a.kind==='mock'?'Final 40-mark Mock Exam':a.kind==='mistakes'?'Mistake Review':a.kind==='bank'?'Question Bank · '+total+' questions':a.kind==='notes'?'Notes MCQ Run · '+total+' questions':a.kind==='daily'?'Daily challenge · '+date(a.completedAt).slice(0,10):'Practice';
  const replay={kind:a.kind,topicId,moduleId,questionIds:answers.map(x=>x.questionId)};
  attempts.push({id:a.id,kind:a.kind,label,topicId,moduleId,score,total,percentage:Math.round(score/total*100),durationSeconds:Math.min(86400,Math.max(0,Number.isFinite(a.durationSeconds)?Math.round(a.durationSeconds):0)),completedAt:date(a.completedAt),answers,replay});
 }
 return {version:1,lessons,lessonPositions,attempts,theme:input.theme==='dark'?'dark':'light'};
}
function mergeState(old,incoming){
 const lessons={...(old.lessons||{})};for(const [k,v] of Object.entries(incoming.lessons))if(!lessons[k])lessons[k]=v;
 const attempts=new Map((old.attempts||[]).map(a=>[a.id,a]));for(const a of incoming.attempts)if(!attempts.has(a.id))attempts.set(a.id,a);
 if(attempts.size>2000)throw fail(413,'Cloud history limit reached. Export your backup.');
 return {version:1,lessons,lessonPositions:{...(old.lessonPositions||{}),...incoming.lessonPositions},attempts:[...attempts.values()].sort((a,b)=>a.completedAt.localeCompare(b.completedAt)),theme:incoming.theme};
}
async function snapshot(user,client=db()){const {rows}=await client.query('SELECT state,completed_count,first_completed_at,imported_history,revision FROM sq.progress WHERE user_id=$1',[user.id]);return {user:profile(user),progress:rows[0]||{state:{version:1,lessons:{},lessonPositions:{},attempts:[],theme:'light'},completed_count:0,first_completed_at:null,imported_history:false,revision:0}};}
async function sync(user,body,req){
 if(body.accountId!==user.public_id)throw fail(409,'Account changed. Reopen your account before syncing.');
 const incoming=normalizeState(body.state);
 return tx(async c=>{
  const fresh=await lockedActive(c,req,user);
  if((body.generation??0)!==fresh.progress_generation)throw fail(409,'Your progress was reset by an administrator. Reload your account.');
  user=fresh;
  await c.query('INSERT INTO sq.progress(user_id) VALUES($1) ON CONFLICT DO NOTHING',[user.id]);
  const {rows}=await c.query('SELECT state FROM sq.progress WHERE user_id=$1 FOR UPDATE',[user.id]);
  const state=mergeState(rows[0].state,incoming),count=Object.keys(state.lessons).length;
  if(Buffer.byteLength(JSON.stringify(state))>3500000)throw fail(413,'Cloud history storage limit reached. Export a backup.');
  const result=await c.query('UPDATE sq.progress SET state=$2::jsonb,completed_count=$3,revision=revision+1,updated_at=now(),first_completed_at=CASE WHEN $3=41 THEN COALESCE(first_completed_at,clock_timestamp()) ELSE first_completed_at END,imported_history=imported_history OR $4 WHERE user_id=$1 RETURNING state,completed_count,first_completed_at,imported_history,revision',[user.id,JSON.stringify(state),count,body.imported===true]);
  await c.query('UPDATE sq.users SET last_seen_at=now() WHERE id=$1',[user.id]);
  return {user:profile(user),progress:result.rows[0]};
 });
}
// Share only anonymous readiness checks within a warm instance.
const probeSql=`SELECT u.progress_generation,u.auth_epoch,u.mfa_enabled,
 sq.course_list(NULL,0),sq.group_list(NULL)
 FROM sq.users u CROSS JOIN sq.browser_accounts CROSS JOIN sq.banned_ips
 CROSS JOIN sq.admin_mfa CROSS JOIN sq.verified_board(0) LIMIT 0`;
let pendingProbe,probeUntil=0,probeOk=false;
async function readiness(){
 if(Date.now()<probeUntil)return probeOk;
 if(!pendingProbe){
  pendingProbe=Promise.resolve().then(()=>db().query(probeSql))
   .then(()=>true,()=>{console.error('SQ readiness unavailable');return false;})
   .then(ok=>{probeOk=ok;probeUntil=Date.now()+(ok?5000:1000);return ok;})
   .finally(()=>{pendingProbe=null;});
 }
 return pendingProbe;
}
function originAllowed(req){
 try{const origin=req.headers.origin;return typeof origin==='string'&&origin==='https://'+req.headers.host&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin')&&new URL(origin).protocol==='https:';}catch{return false;}
}
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store, private');res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('X-Content-Type-Options','nosniff');
 const send=(status,data)=>res.status(status).json(data);
 let action=null,auditUser=null;
 try{
  if(req.method==='GET'){
   if(!process.env.DATABASE_URL)return send(503,{status:'unconfigured'});
   const ok=await readiness();
   return send(ok?200:503,{status:ok?'ready':'unavailable'});
  }
  if(req.method!=='POST')return send(405,{error:'Method not allowed.'});
  if(!originAllowed(req)||!/^application\/json(?:\s*;[^\r\n]*)?$/i.test(String(req.headers['content-type']||'')))throw fail(403,'Same-origin JSON requests only.');
  const declared=req.headers['content-length'];
  if(declared!==undefined){
   if(!/^\d{1,16}$/.test(String(declared)))throw fail(400,'Invalid content length.');
   if(Number(declared)>2000000)throw fail(413,'Request too large. Export a local backup.');
  }
  const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body||{});
  if(Buffer.byteLength(raw)>2000000)throw fail(413,'Request too large. Export a local backup.');
  let b;try{b=JSON.parse(raw);}catch{throw fail(400,'Invalid JSON request.');}if(!record(b))throw fail(400,'Invalid request.');
  action=b.action;if(typeof action!=='string'||!/^[a-z-]{1,40}$/.test(action))throw fail(400,'Invalid action.');
  validateEnvelope(b);
  const ip=requestIp(req),rateIp=ip||'unknown';
  await limit('api-ip:'+rateIp,360,60);
  if(ip){const banned=await db().query('SELECT 1 FROM sq.banned_ips WHERE ip=$1::inet',[ip]);if(banned.rows.length)throw fail(403,'This IP address is banned from Syllabus Quest cloud access.');}
  let device=tokenCookie(req,DEVICE);
  if(!device){device=randomBytes(32).toString('hex');cookie(res,device,365*86400,DEVICE);}
  if(action==='leaderboard'){
   await limit('leaderboard:'+rateIp,120,60);
   const offset=Number.isInteger(b.offset)?Math.max(0,Math.min(10000,b.offset)):0;
   const {rows}=b.view==='verified'?await db().query('SELECT * FROM sq.verified_board($1)',[offset]):await db().query("SELECT row_number() OVER(ORDER BY p.first_completed_at NULLS LAST,p.completed_count DESC,p.updated_at,u.id) AS rank,CASE WHEN u.public_name THEN u.display_name ELSE 'Private learner' END AS name,p.first_completed_at AS completed_at,p.completed_count,p.imported_history AS imported FROM sq.progress p JOIN sq.users u ON u.id=p.user_id ORDER BY p.first_completed_at NULLS LAST,p.completed_count DESC,p.updated_at,u.id LIMIT 50 OFFSET $1",[offset]);
   return send(200,{rows,offset});
  }
  const user=await current(req);auditUser=user;
  if(user)await rememberIp(db(),user,ip);
  if(action==='session'){
   await limit('session-ip:'+rateIp,180,60);
   if(user)await tx(async c=>{await lockBrowser(c,device);await bindBrowser(c,device,user);});
   else if(sessionToken(req))cookie(res,'',0);
   return send(200,user?await snapshot(user):{user:null});
  }
  if(action==='guest'||action==='register'||action==='login'){
   await limit('auth-ip:'+rateIp,25,900);await limit('auth-browser:'+device,20,900);
   if(action==='guest'||action==='register')await limit('create-ip:'+rateIp,12,3600);
   let created;
   if(action==='guest'||action==='register'){
    const registering=action==='register';
    const name=registering?username(b.username):null;
    const p=registering?password(b.password,true):null;
    const label=displayName(b.name||name);
    if(registering)await limit('register-name:'+name,6,3600);
    created=await tx(async c=>{
     await lockBrowser(c,device);
     // A live session is the authority; the browser token alone cannot sign in a registered user.
     const sessionUser=user?await lockedActive(c,req,user):null;
     const owner=await browserOwner(c,device);
     let u;
     if(sessionUser?.username){
      if(!registering)throw fail(409,'You are already signed in. Sign out before switching accounts.');
      // Reuse only the already-authenticated session; NEVER issue a fresh admin token here.
      return {u:sessionUser,reused:true};
     }else if(owner?.username){
      if(!registering||owner.role==='admin'||owner.mfa_enabled||!await verifyPassword(p,owner.password_hash))throw fail(409,'Sign in with your original account details.');
      u=owner;
     }else{
      u=sessionUser||owner;
      if(u&&registering){
       const ph=await passwordHash(p);
       const result=await c.query('UPDATE sq.users SET username=$2,display_name=$3,password_hash=$4,public_name=$5 WHERE id=$1 AND username IS NULL RETURNING *',[u.id,name,label,ph,b.publicName===true]);
       u=result.rows[0];if(!u)throw fail(409,'Account changed. Sign in to the original account.');
      }else if(!u){
       const ph=registering?await passwordHash(p):null;
       const result=await c.query('INSERT INTO sq.users(username,display_name,password_hash,public_name) VALUES($1,$2,$3,$4) RETURNING *',[name,label,ph,b.publicName===true]);
       u=result.rows[0];
      }
     }
     await bindBrowser(c,device,u);
     await rememberIp(c,u,ip);
     await securityEvent(c,registering?'registration-success':'guest-session',u);
     return {u,...await newSession(c,u,req),reused:registering&&u.username!==name};
    });
   }else{
    const login=bounded(b.username,100).toLowerCase(),p=password(b.password);
    const valid=/^[a-z0-9_-]{3,40}$/.test(login);
    await limit('login-name:'+hash(login),10,900);
    const {rows}=valid?await db().query('SELECT * FROM sq.users WHERE username=$1 OR lower(public_id)=$1',[login]):{rows:[]};
    const u=rows[0];auditUser=u||null;
    await limit('login-account:'+(u?.id||hash(login)),10,900);
    if(!await verifyPassword(p,u?.password_hash))throw fail(401,LOGIN_ERROR);
    created=await tx(async c=>{
     const fresh=(await c.query('SELECT * FROM sq.users WHERE id=$1 FOR UPDATE',[u.id])).rows[0];
     if(!fresh||fresh.password_hash!==u.password_hash)throw fail(401,LOGIN_ERROR);
     const factor=await verifyFactor(c,fresh,b.code);
     await rememberIp(c,fresh,ip);await securityEvent(c,'login-success',fresh);
     return {u:fresh,...await newSession(c,fresh,req,factor)};
    });
   }
   const data=await snapshot(created.u);if(created.token)cookie(res,created.token,created.age);return send(200,{...data,reused:!!created.reused});
  }
  if(action==='logout'&&!user){cookie(res,'',0);return send(200,{ok:true});}
  if(!user)throw fail(401,'Please sign in or continue as a guest.');
  if(b.accountId!==user.public_id)throw fail(409,'Account changed. Reopen your account.');
  if(action==='logout'){
   await tx(async c=>{await lockedActive(c,req,user);await c.query('DELETE FROM sq.sessions WHERE token_hash=$1',[hash(sessionToken(req))]);await securityEvent(c,'logout',user);});
   cookie(res,'',0);return send(200,{ok:true});
  }
  if(action==='password-change'||action==='logout-all'){
   await limit('security-account:'+user.id,8,900);await limit('security-ip:'+rateIp,25,900);
   const newPassword=action==='password-change'?password(b.newPassword,true):null;
   const result=await tx(async c=>{
    const {fresh,factor}=await freshCredentials(c,req,user,b);
    if(action==='password-change'){
     if(b.currentPassword===newPassword)throw fail(400,'Choose a different password.');
     await c.query('UPDATE sq.users SET password_hash=$2 WHERE id=$1',[user.id,await passwordHash(newPassword)]);
    }
    const changed=await revokeAll(c,fresh);
    await securityEvent(c,action,changed);
    return action==='password-change'?{u:changed,...await newSession(c,changed,req,factor)}:null;
   });
   if(!result){cookie(res,'',0);return send(200,{ok:true});}
   cookie(res,result.token,result.age);return send(200,await snapshot(result.u));
  }
  if(action==='mfa-start'||action==='mfa-confirm'){
   if(user.role!=='admin')throw fail(403,'Administrator access required.');
   await limit('mfa-account:'+user.id,8,900);await limit('mfa-ip:'+rateIp,25,900);
   MFA.encryptionKey(); // Fail closed if the dedicated environment key has not been provisioned.
   if(action==='mfa-start'){
    const seed=await tx(async c=>{
     const {fresh}=await freshCredentials(c,req,user,b,{recoveryEnrollment:true});
     if(fresh.role!=='admin')throw fail(403,'Administrator access required.');
     const seed=MFA.newSeed(),encrypted=MFA.encryptSeed(seed,fresh.id);
     await c.query("INSERT INTO sq.admin_mfa(user_id,pending_cipher,pending_session,pending_until) VALUES($1,$2,$3,now()+interval '10 minutes') ON CONFLICT(user_id) DO UPDATE SET pending_cipher=excluded.pending_cipher,pending_session=excluded.pending_session,pending_until=excluded.pending_until",[fresh.id,encrypted,hash(sessionToken(req))]);
     await securityEvent(c,'mfa-enrollment-started',fresh);return seed;
    });
    return send(200,{seed,issuer:'Syllabus Quest',account:user.username});
   }
   const result=await tx(async c=>{
    const fresh=await lockedActive(c,req,user);
    if(fresh.role!=='admin')throw fail(403,'Administrator access required.');
    const {rows}=await c.query('SELECT pending_cipher FROM sq.admin_mfa WHERE user_id=$1 AND pending_session=$2 AND pending_until>now() FOR UPDATE',[fresh.id,hash(sessionToken(req))]);
    if(!rows[0])throw fail(409,'Enrollment expired. Start again.');
    const seed=MFA.decryptSeed(rows[0].pending_cipher,fresh.id),step=MFA.matchStep(seed,b.code);
    if(step===null)throw fail(401,'Incorrect authentication code.');
    const recovery=MFA.newRecoveryCodes();
    await c.query('UPDATE sq.admin_mfa SET secret_cipher=pending_cipher,last_step=$2,recovery_hashes=$3::text[],pending_cipher=NULL,pending_session=NULL,pending_until=NULL WHERE user_id=$1',[fresh.id,step,recovery.hashes]);
    await c.query('UPDATE sq.users SET mfa_enabled=true WHERE id=$1',[fresh.id]);
    const changed=await revokeAll(c,fresh);
    await securityEvent(c,'mfa-enrollment-confirmed',changed);
    return {u:changed,codes:recovery.codes,...await newSession(c,changed,req,{mfa:true})};
   });
   cookie(res,result.token,result.age);return send(200,{...await snapshot(result.u),recoveryCodes:result.codes});
  }
  if(['verified-start','verified-submit','verified-status'].includes(action)){
   await limit('verified:'+user.id,30,60);
   const result=await tx(async c=>{
    const fresh=await lockedActive(c,req,user);
    const params=[fresh.id,fresh.progress_generation];
    let query;
    if(action==='verified-start'){
     if(b.scope!=='mock'&&!topics.has(b.scope))throw fail(400,'Unknown assessment.');
     query='SELECT sq.verified_start($1,$2,$3) AS result';params.push(b.scope);
    }else if(action==='verified-submit'){
     if(typeof b.attemptId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.attemptId)||!Array.isArray(b.answers)||b.answers.length>40||b.answers.some(x=>x!==null&&(!Number.isInteger(x)||x<0||x>3)))throw fail(400,'Invalid assessment submission.');
     query='SELECT sq.verified_submit($1,$2,$3,$4::jsonb) AS result';params.push(b.attemptId,JSON.stringify(b.answers));
    }else query='SELECT sq.verified_status($1,$2) AS result';
    const {rows}=await c.query(query,params);return rows[0].result;
   });
   return send(result.error?400:200,result);
  }
  if(['groups-list','group-get','group-create','group-join','group-rotate','group-leave','group-archive'].includes(action)){
   await limit('group:'+user.id,45,60);
   if(['group-create','group-join','group-rotate','group-leave','group-archive'].includes(action))await limit('group-write:'+user.id,15,3600);
   if(!user.username)throw fail(403,'Create or sign in to a registered account to use study groups.');
   const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
   const result=await tx(async c=>{
    const fresh=await lockedActive(c,req,user);if(!fresh.username)throw fail(403,'Registration required.');
    if(action==='groups-list'){const {rows}=await c.query('SELECT sq.group_list($1) AS result',[fresh.id]);return {groups:rows[0].result};}
    if(action==='group-create'){
     const name=typeof b.name==='string'?b.name.trim():'';
     if(name.length<2||name.length>70||!name.match(/^[\p{L}\p{N} _.'-]+$/u)||!(b.courseId==='original'||uuid(b.courseId)))throw fail(400,'Enter a valid group name and course.');
     const code=randomBytes(24).toString('hex');
     const {rows}=await c.query('SELECT sq.group_create($1,$2,$3,$4) AS result',[fresh.id,name,b.courseId==='original'?null:b.courseId,hash(code)]);
     if(!rows[0].result)throw fail(409,'Group could not be created. Check group limits and course.');
     return {id:rows[0].result,inviteCode:code};
    }
    if(action==='group-join'){
     if(typeof b.inviteCode!=='string'||!/^[0-9a-f]{48}$/i.test(b.inviteCode))throw fail(400,'Invalid invite code.');
     const {rows}=await c.query('SELECT sq.group_join($1,$2) AS result',[fresh.id,hash(b.inviteCode.toLowerCase())]);if(!rows[0].result)throw fail(404,'Invite unavailable or group limit reached.');
     return {id:rows[0].result};
    }
    if(!uuid(b.groupId))throw fail(400,'Invalid group ID.');
    if(action==='group-get'){
     const {rows}=await c.query('SELECT sq.group_get($1,$2) AS result',[fresh.id,b.groupId]);if(!rows[0].result)throw fail(404,'Group unavailable.');return {group:rows[0].result};
    }
    if(action==='group-rotate'){
     const code=randomBytes(24).toString('hex'),{rows}=await c.query('SELECT sq.group_rotate($1,$2,$3) AS result',[fresh.id,b.groupId,hash(code)]);
     if(!rows[0].result)throw fail(404,'Group unavailable.');return {inviteCode:code};
    }
    const sql=action==='group-leave'?'SELECT sq.group_leave($1,$2) AS result':'SELECT sq.group_archive($1,$2) AS result';
    const {rows}=await c.query(sql,[fresh.id,b.groupId]);if(!rows[0].result)throw fail(404,'Group unavailable or action not permitted.');return {ok:true};
   });return send(200,result);
  }
  if(['courses-list','course-get','course-mark','course-publish'].includes(action)){
   await limit('courses:'+user.id,60,60);
   if(action==='course-publish'){
    if(user.role!=='admin')throw fail(403,'Administrator access required.');
    await limit('course-publish:'+user.id,5,3600);
    let course;try{course=normalizeCourse(b.course);}catch(e){throw fail(400,e.message);}
    const result=await tx(async c=>{const {fresh}=await freshCredentials(c,req,user,b);if(fresh.role!=='admin')throw fail(403,'Administrator access required.');const {rows}=await c.query('SELECT sq.course_publish($1,$2::jsonb) AS id',[fresh.id,JSON.stringify(course)]);return rows[0];});
    return send(200,result);
   }
   if(action!=='courses-list'&&(typeof b.courseId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.courseId)))throw fail(400,'Invalid course ID.');
   const output=await tx(async c=>{
    const fresh=await lockedActive(c,req,user);const args=[fresh.id,fresh.progress_generation];
    if(action==='courses-list'){const {rows}=await c.query('SELECT sq.course_list($1,$2) AS result',args);return {courses:rows[0].result};}
    args.push(b.courseId);
    if(action==='course-mark'){
     if(typeof b.topicId!=='string'||!/^m[0-9]+-t[0-9]+$/.test(b.topicId))throw fail(400,'Invalid topic.');
     const {rows}=await c.query('SELECT sq.course_mark($1,$2,$3,$4) AS result',[...args,b.topicId]);if(!rows[0].result)throw fail(404,'Topic not found.');
    }
    const {rows}=await c.query('SELECT sq.course_get($1,$2,$3) AS result',args);if(!rows[0].result)throw fail(404,'Course not found.');return {course:rows[0].result};
   });return send(200,output);
  }
  if(action==='account-export'){
   await limit('export:'+user.id,3,3600);
   const result=await tx(async c=>{const fresh=await lockedActive(c,req,user);const data=await snapshot(fresh,c);const {rows}=await c.query('SELECT sq.verified_status($1,$2) AS result',[fresh.id,fresh.progress_generation]);const courses=await c.query('SELECT sq.course_export($1,$2) AS result',[fresh.id,fresh.progress_generation]);const groups=await c.query('SELECT sq.group_list($1) AS result',[fresh.id]);return {...data,groups:groups.rows[0].result,courses:courses.rows[0].result,verified:rows[0].result,exportedAt:new Date().toISOString()};});
   return send(200,result);
  }
  if(action==='sync'){await limit('sync:'+user.id,90,60);return send(200,await sync(user,b,req));}
  if(action==='privacy'){const updated=await tx(async c=>{const fresh=await lockedActive(c,req,user);await c.query('UPDATE sq.users SET public_name=$2 WHERE id=$1',[fresh.id,b.publicName===true]);return fresh;});return send(200,{user:{...profile(updated),publicName:b.publicName===true}});}
  if(typeof action==='string'&&action.startsWith('admin-')){

   if(user.role!=='admin')throw fail(403,'Administrator access required.');
   await limit('admin:'+user.id,90,60);
   if(action==='admin-list'){
    const offset=Number.isInteger(b.offset)?Math.max(0,Math.min(10000,b.offset)):0;
    const search=bounded(b.search,80);
    const {rows}=await db().query("SELECT u.public_id,u.username,u.display_name,u.role,u.created_at,u.last_seen_at,host(u.last_ip) AS last_ip,COALESCE(p.completed_count,0) AS completed_count,p.first_completed_at,p.imported_history,COALESCE(jsonb_array_length(p.state->'attempts'),0) AS attempts FROM sq.users u LEFT JOIN sq.progress p ON p.user_id=u.id WHERE $1='' OR strpos(lower(u.display_name),lower($1))>0 OR strpos(lower(coalesce(u.username,'')),lower($1))>0 OR strpos(lower(u.public_id),lower($1))>0 ORDER BY u.created_at DESC,u.id LIMIT 50 OFFSET $2",[search,offset]);
    await db().query("INSERT INTO sq.audit_log(actor_id,action) VALUES($1,'admin-list')",[user.id]);return send(200,{rows,offset});
   }
   if(action==='admin-bans'){
    const {rows}=await db().query('SELECT host(ip) AS ip,created_at FROM sq.banned_ips ORDER BY created_at DESC LIMIT 500');
    return send(200,{rows});
   }
   if(action==='admin-ban'||action==='admin-unban'){
    await limit('admin-sensitive:'+user.id,8,900);
    const targetIp=validIp(b.ip);if(!targetIp)throw fail(400,'Enter a valid IPv4 or IPv6 address.');
    await tx(async c=>{
     const {fresh}=await freshCredentials(c,req,user,b);if(fresh.role!=='admin')throw fail(403,'Administrator access required.');
     if(action==='admin-ban'){
      const protectedIp=await c.query("SELECT 1 FROM sq.users WHERE role='admin' AND last_ip=$1::inet",[targetIp]);
      if(protectedIp.rows.length||targetIp===ip)throw fail(400,'Cannot ban an administrator’s current IP.');
      await c.query('INSERT INTO sq.banned_ips(ip) VALUES($1::inet) ON CONFLICT DO NOTHING',[targetIp]);
     }else await c.query('DELETE FROM sq.banned_ips WHERE ip=$1::inet',[targetIp]);
     await c.query('INSERT INTO sq.audit_log(actor_id,action) VALUES($1,$2)',[user.id,action+':'+targetIp]);
    });
    return send(200,{ok:true});
   }
   const target=bounded(b.target,40);
   if(action==='admin-delete'||action==='admin-reset'){
    await limit('admin-sensitive:'+user.id,8,900);
    await tx(async c=>{
     const {fresh}=await freshCredentials(c,req,user,b);if(fresh.role!=='admin')throw fail(403,'Administrator access required.');
     const {rows}=await c.query('SELECT id,role FROM sq.users WHERE public_id=$1 FOR UPDATE',[target]);
     const victim=rows[0];if(!victim)throw fail(404,'User not found.');
     if(victim.role==='admin'||victim.id===user.id)throw fail(403,'Administrator accounts are protected.');
     if(action==='admin-delete')await c.query('DELETE FROM sq.users WHERE id=$1',[victim.id]);
     else{
      await c.query('UPDATE sq.users SET progress_generation=progress_generation+1 WHERE id=$1',[victim.id]);
      await c.query('DELETE FROM sq.progress WHERE user_id=$1',[victim.id]);
     }
     await c.query('INSERT INTO sq.audit_log(actor_id,action) VALUES($1,$2)',[user.id,action+':'+target]);
    });
    return send(200,{ok:true});
   }
   if(action!=='admin-detail')throw fail(400,'Unknown admin action.');
   const {rows}=await db().query('SELECT u.public_id,u.username,u.display_name,u.role,u.created_at,host(u.last_ip) AS last_ip,p.state,p.completed_count,p.first_completed_at,p.imported_history FROM sq.users u LEFT JOIN sq.progress p ON p.user_id=u.id WHERE u.public_id=$1',[target]);
   if(!rows[0])throw fail(404,'User not found.');
   await db().query('INSERT INTO sq.audit_log(actor_id,action) VALUES($1,$2)',[user.id,'admin-detail:'+target]);return send(200,{record:rows[0]});
  }
  throw fail(400,'Unknown action.');
 }catch(e){
  if(AUTH_FAILURES.has(action)&&(e.status===401||e.status===403||e.code==='23505')){try{await securityEvent(db(),'authentication-or-authorization-failed',auditUser);}catch{console.error('SQ security event unavailable');}}
  if(e.code==='23505')return send(409,{error:'Could not complete registration. Sign in or choose different details.'});
  if(!e.status)console.error('SQ request failed',typeof e.code==='string'?e.code:'internal');
  return send(e.status||500,{error:e.status?e.message:'Cloud service error. Your local progress remains on this device.'});
 }
};
