'use strict';
// Server only. DATABASE_URL is supplied by Vercel, never by the browser.
const { Pool } = require('pg');
const { randomBytes, scrypt, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { isIP } = require('node:net');
const derive = promisify(scrypt);
let pool;
const COOKIE='__Host-sq_session';
const DEVICE='__Host-sq_browser';
const DAYS=30;
const catalog=JSON.parse(readFileSync(path.join(process.cwd(),'assets/data.js'),'utf8').match(/window\.SQ_DATA\s*=\s*([\s\S]*?)\s*;\s*$/)[1]);
const topics=new Map(catalog.modules.flatMap(m=>m.topics).map(t=>[t.id,t]));
const modules=new Set(catalog.modules.map(m=>m.id));
const questions=new Map([...catalog.questions,...(catalog.legacyQuestions||[])].map(q=>[q.id,q]));
const kinds=new Set(['topic','boss','mock','mistakes','practice','bank','notes']);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v)?v:'';
const hash=v=>createHash('sha256').update(v).digest('hex');
const bounded=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const date=v=>{const n=typeof v==='string'?Date.parse(v):NaN;return new Date(Number.isFinite(n)?Math.min(n,Date.now()):Date.now()).toISOString();};
const fail=(status,message)=>Object.assign(new Error(message),{status});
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
function profile(u){return {id:u.public_id,username:u.username,name:u.display_name,kind:u.username?'registered':'guest',admin:u.role==='admin',publicName:u.public_name,generation:u.progress_generation||0};}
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

async function current(req,client=db()){
 const token=sessionToken(req);if(!token)return null;
 const {rows}=await client.query('SELECT u.* FROM sq.sessions s JOIN sq.users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()',[hash(token)]);
 return rows[0]||null;
}
async function newSession(client,user,req,res){
 const token=randomBytes(32).toString('hex'),old=sessionToken(req);
 if(old)await client.query('DELETE FROM sq.sessions WHERE token_hash=$1',[hash(old)]);
 await client.query("INSERT INTO sq.sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '30 days')",[hash(token),user.id]);
 return token;
}
async function tx(fn){const c=await db().connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}}
async function limit(key,max,seconds){
 const bucket=hash(key);
 const {rows}=await db().query("INSERT INTO sq.rate_limits(bucket,window_start,hits) VALUES($1,now(),1) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN sq.rate_limits.window_start < now()-($2::integer*interval '1 second') THEN 1 ELSE sq.rate_limits.hits+1 END,window_start=CASE WHEN sq.rate_limits.window_start < now()-($2::integer*interval '1 second') THEN now() ELSE sq.rate_limits.window_start END RETURNING hits",[bucket,seconds]);
 if(rows[0].hits>max)throw fail(429,'Too many requests. Please try again later.');
}
function username(v){const s=bounded(v,100).toLowerCase();if(!/^[a-z0-9_]{3,30}$/.test(s))throw fail(400,'Username must contain 3–30 letters, numbers or underscores.');return s;}
function displayName(v){const s=bounded(v,100).normalize('NFKC');if(s.length<2||s.length>40||!/^[\p{L}\p{N} _.'-]+$/u.test(s))throw fail(400,'Enter a 2–40 character display name (letters, numbers, spaces or simple punctuation).');return s;}
function password(v,signup=false){if(typeof v!=='string'||Buffer.byteLength(v)>128||v.length<(signup?12:1))throw fail(400,signup?'Use a password of at least 12 characters, at most 128 bytes.':'Enter your password.');return v;}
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
  const label=a.kind==='topic'?(topics.get(topicId)?.title||'Topic')+' · Topic Battle':a.kind==='boss'?'Module '+(moduleId||'').toUpperCase()+' · Boss Battle':a.kind==='mock'?'Final 40-mark Mock Exam':a.kind==='mistakes'?'Mistake Review':a.kind==='bank'?'Question Bank · '+total+' questions':a.kind==='notes'?'Notes MCQ Run · '+total+' questions':'Practice';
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
async function sync(user,body){
 if(body.accountId!==user.public_id)throw fail(409,'Account changed. Reopen your account before syncing.');
 const incoming=normalizeState(body.state);
 return tx(async c=>{
  const locked=await c.query('SELECT * FROM sq.users WHERE id=$1 FOR UPDATE',[user.id]);
  const fresh=locked.rows[0];if(!fresh)throw fail(401,'Account no longer exists.');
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
function originAllowed(req){
 try{const origin=new URL(req.headers.origin||'');return origin.protocol==='https:'&&origin.host===req.headers.host;}catch{return false;}
}
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store, private');res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('X-Content-Type-Options','nosniff');
 const send=(status,data)=>res.status(status).json(data);
 try{
  if(req.method==='GET'){if(!process.env.DATABASE_URL)return send(503,{status:'unconfigured'});await db().query('SELECT progress_generation FROM sq.users LIMIT 0');await db().query('SELECT 1 FROM sq.browser_accounts LIMIT 0');await db().query('SELECT 1 FROM sq.banned_ips LIMIT 0');return send(200,{status:'ready'});}
  if(req.method!=='POST')return send(405,{error:'Method not allowed.'});
  if(!originAllowed(req)||!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))throw fail(403,'Same-origin JSON requests only.');
  const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body||{});
  if(Buffer.byteLength(raw)>2000000)throw fail(413,'Request too large. Export a local backup.');
  let b;try{b=JSON.parse(raw);}catch{throw fail(400,'Invalid JSON request.');}if(!record(b))throw fail(400,'Invalid request.');
  const action=b.action,ip=requestIp(req),rateIp=ip||'unknown';
  if(ip){const banned=await db().query('SELECT 1 FROM sq.banned_ips WHERE ip=$1::inet',[ip]);if(banned.rows.length)throw fail(403,'This IP address is banned from Syllabus Quest cloud access.');}
  let device=tokenCookie(req,DEVICE);
  if(!device){device=randomBytes(32).toString('hex');cookie(res,device,365*86400,DEVICE);}
  if(action==='leaderboard'){
   await limit('leaderboard:'+rateIp,120,60);
   const offset=Number.isInteger(b.offset)?Math.max(0,Math.min(10000,b.offset)):0;
   const {rows}=await db().query("SELECT row_number() OVER(ORDER BY p.first_completed_at,u.id) AS rank,CASE WHEN u.public_name THEN u.display_name ELSE 'Private learner' END AS name,p.first_completed_at AS completed_at,p.imported_history AS imported FROM sq.progress p JOIN sq.users u ON u.id=p.user_id WHERE p.first_completed_at IS NOT NULL ORDER BY p.first_completed_at,u.id LIMIT 50 OFFSET $1",[offset]);
   return send(200,{rows,offset});
  }
  const user=await current(req);
  if(user)await rememberIp(db(),user,ip);
  if(action==='session'){
   if(user)await tx(async c=>{await lockBrowser(c,device);await bindBrowser(c,device,user);});
   return send(200,user?await snapshot(user):{user:null});
  }
  if(action==='guest'||action==='register'||action==='login'){
   await limit('auth-ip:'+rateIp,25,900);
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
     const sessionUser=user?(await c.query('SELECT * FROM sq.users WHERE id=$1 FOR UPDATE',[user.id])).rows[0]:null;
     const owner=await browserOwner(c,device);
     let u;
     if(sessionUser?.username){
      if(!registering)throw fail(409,'You are already signed in. Sign out before switching accounts.');
      u=sessionUser; // accidental duplicate registration in a signed-in browser
     }else if(owner?.username){
      if(!registering||!await verifyPassword(p,owner.password_hash))throw fail(409,'This browser already has a registered account. Sign in with the original username and password.');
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
     return {u,token:await newSession(c,u,req,res),reused:registering&&u.username!==name};
    });
   }else{
    const login=bounded(b.username,100).toLowerCase(),p=password(b.password);
    if(!/^[a-z0-9_-]{3,40}$/.test(login))throw fail(401,'Incorrect username, account ID or password.');
    await limit('login-name:'+login,10,900);
    const {rows}=await db().query('SELECT * FROM sq.users WHERE username=$1 OR lower(public_id)=$1',[login]);const u=rows[0];
    if(!await verifyPassword(p,u?.password_hash))throw fail(401,'Incorrect username, account ID or password.');
    created=await tx(async c=>{await rememberIp(c,u,ip);return {u,token:await newSession(c,u,req,res)};});
   }
   const data=await snapshot(created.u);cookie(res,created.token);return send(200,{...data,reused:!!created.reused});
  }
  if(!user)throw fail(401,'Please sign in or continue as a guest.');
  if(b.accountId!==user.public_id)throw fail(409,'Account changed. Reopen your account.');
  if(action==='logout'){const token=sessionToken(req);if(token)await db().query('DELETE FROM sq.sessions WHERE token_hash=$1',[hash(token)]);cookie(res,'',0);return send(200,{ok:true});}
  if(action==='sync'){await limit('sync:'+user.id,90,60);return send(200,await sync(user,b));}
  if(action==='privacy'){await db().query('UPDATE sq.users SET public_name=$2 WHERE id=$1',[user.id,b.publicName===true]);return send(200,{user:{...profile(user),publicName:b.publicName===true}});}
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
    const targetIp=validIp(b.ip);if(!targetIp)throw fail(400,'Enter a valid IPv4 or IPv6 address.');
    await tx(async c=>{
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
    await tx(async c=>{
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
  if(e.code==='23505')return send(409,{error:'That username is unavailable. Choose another.'});
  if(!e.status)console.error('SQ request failed',typeof e.code==='string'?e.code:'internal');
  return send(e.status||500,{error:e.status?e.message:'Cloud service error. Your local progress remains on this device.'});
 }
};
