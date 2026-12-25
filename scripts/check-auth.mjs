import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';
import {randomBytes,createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
const mfa=require('../server/auth');
const api=readFileSync('api/sq.js','utf8');
const hash=v=>createHash('sha256').update(v).digest('hex');
const now=()=>Date.now();
const copy=x=>structuredClone(x);
const asRows=(rows=[])=>({rows});
const key=randomBytes(32);
process.env.SQ_MFA_KEY=key.toString('hex');
const seed=mfa.base32(Buffer.from('12345678901234567890'));
assert.equal(mfa.totp(seed,1,8),'94287082','RFC 6238 SHA-1 vector');
assert.equal(mfa.totp(seed,37037036,8),'07081804','RFC 6238 second vector');
const encrypted=mfa.encryptSeed(seed,'TEST-ADMIN',key);
assert.equal(mfa.decryptSeed(encrypted,'TEST-ADMIN',key),seed);
assert.throws(()=>mfa.decryptSeed(encrypted,'OTHER',key));
assert.throws(()=>mfa.decryptSeed(encrypted.slice(0,-1)+(encrypted.endsWith('0')?'1':'0'),'TEST-ADMIN',key));
const step=Math.floor(now()/30000);
assert.equal(mfa.matchStep(seed,mfa.totp(seed,step),step-1),step);
assert.equal(mfa.matchStep(seed,mfa.totp(seed,step),step),null,'Replay must fail');
assert.equal(mfa.matchStep(seed,mfa.totp(seed,step-3),-1),null,'Old TOTP must fail');
const codes=mfa.newRecoveryCodes();
assert.equal(new Set(codes.hashes).size,10);
assert.equal(mfa.recoveryIndex(codes.codes[2],codes.hashes),2);
assert.equal(mfa.recoveryIndex(codes.codes[2],codes.hashes.filter((_,i)=>i!==2)),-1);
assert.ok(codes.codes.every(code=>!codes.hashes.includes(code)));
assert.throws(()=>mfa.encryptionKey('short'));
console.log('PASS TOTP RFC vectors, encryption and AAD, tamper detection, replay window, one-use recovery-code helpers');

// The handler is executed unmodified against an in-memory transaction adapter. This verifies handler
// control flow and request/response boundaries; PostgreSQL native privilege checks are separate.
let seq=0;
let d={users:new Map(),sessions:new Map(),browser:new Map(),mfa:new Map(),progress:new Map(),groups:new Map(),events:[],rates:new Map(),bans:new Set()};
let backup;
function addUser({username=null,name='Synthetic Learner',passwordHash=null,role='student'}={}){
 const id='test-'+(++seq),u={id,public_id:'SQ-TEST-'+seq,username,display_name:name,password_hash:passwordHash,role,public_name:false,auth_epoch:0,progress_generation:0,mfa_enabled:false};
 d.users.set(id,u);return u;
}
function get(id){return d.users.get(id);}
function requireUser(id){const u=get(id);assert.ok(u);return u;}
const fake={
 on(){}, async connect(){return this;}, release(){},
 async query(sql,args=[]){
  if(sql==='BEGIN'){backup=copy(d);return asRows();}
  if(sql==='COMMIT'){backup=null;return asRows();}
  if(sql==='ROLLBACK'){d=backup;backup=null;return asRows();}
  if(sql.includes('LIMIT 0'))return asRows();
  if(sql.startsWith('SELECT 1 FROM sq.banned_ips'))return asRows(d.bans.has(args[0])?[{}]:[]);
  if(sql.includes('INSERT INTO sq.rate_limits')){const v=(d.rates.get(args[0])||0)+1;d.rates.set(args[0],v);return asRows([{hits:v}]);}
  if(sql.includes('pg_advisory_xact_lock'))return asRows();
  if(sql.startsWith('SELECT u.*,s.last_activity_at')){
   const s=d.sessions.get(args[0]),u=s&&get(s.user_id);
   const valid=u&&s.exp>now()&&s.auth_epoch===u.auth_epoch&&s.role===u.role&&(!u.mfa_enabled||s.mfa)&&(now()-s.activity<(u.role==='admin'?30*60000:7*86400000))&&(u.role!=='admin'||now()-s.started<12*3600000);
   return asRows(valid?[{...u,session_activity:new Date(s.activity),session_mfa:s.mfa,session_recovery_at:s.recovery_at?new Date(s.recovery_at):null}]:[]);
  }
  if(sql.startsWith('UPDATE sq.sessions SET last_activity_at')){if(d.sessions.has(args[0]))d.sessions.get(args[0]).activity=now();return asRows();}
  if(sql.startsWith('SELECT id FROM sq.users WHERE id='))return asRows(get(args[0])?[{id:args[0]}]:[]);
  if(sql.startsWith('SELECT * FROM sq.users WHERE id='))return asRows(get(args[0])?[copy(get(args[0]))]:[]);
  if(sql.startsWith('SELECT * FROM sq.users WHERE username='))return asRows([...d.users.values()].filter(u=>u.username===args[0]||u.public_id.toLowerCase()===args[0]).map(copy));
  if(sql.startsWith('SELECT u.* FROM sq.browser_accounts'))return asRows(d.browser.has(args[0])&&get(d.browser.get(args[0]))?[copy(get(d.browser.get(args[0])))]:[]);
  if(sql.startsWith('INSERT INTO sq.browser_accounts')){if(!d.browser.has(args[0]))d.browser.set(args[0],args[1]);return asRows();}
  if(sql.startsWith('UPDATE sq.users SET last_ip'))return asRows();
  if(sql.startsWith('INSERT INTO sq.users(username'))return asRows([copy(addUser({username:args[0],name:args[1],passwordHash:args[2]}))]);
  if(sql.startsWith('UPDATE sq.users SET username=')){const u=requireUser(args[0]);assert.equal(u.username,null);Object.assign(u,{username:args[1],display_name:args[2],password_hash:args[3],public_name:args[4]});return asRows([copy(u)]);}
  if(sql.startsWith('DELETE FROM sq.sessions WHERE token_hash=')){d.sessions.delete(args[0]);return asRows();}
  if(sql.startsWith('DELETE FROM sq.sessions WHERE user_id=')){for(const [k,s] of d.sessions)if(s.user_id===args[0])d.sessions.delete(k);return asRows();}
  if(sql.startsWith('INSERT INTO sq.sessions')){const [token,user_id,age,auth_epoch,role,mfa,recovery]=args;const u=requireUser(user_id);assert.equal(auth_epoch,u.auth_epoch);assert.equal(role,u.role);assert.ok(!u.mfa_enabled||mfa);d.sessions.set(token,{user_id,exp:now()+age*1000,activity:now(),started:now(),auth_epoch,role,mfa,recovery_at:recovery?now():null});return asRows();}
  if(sql.startsWith('SELECT sq.group_list'))return asRows([{result:[...d.groups.values()].filter(g=>g.owner===args[0]).map(g=>({id:g.id,name:g.name}))}]);
  if(sql.startsWith('SELECT sq.group_create')){const [owner,name,course,inviteHash]=args;assert.match(inviteHash,/^[a-f0-9]{64}$/);const id='12345678-1234-1234-1234-123456789abc';d.groups.set(id,{id,owner,name,course,inviteHash});return asRows([{result:id}]);}
  if(sql.startsWith('SELECT sq.group_get')){const g=d.groups.get(args[1]);return asRows([{result:g?.owner===args[0]?{id:g.id,name:g.name,members:[{name:'You',completed:0}]}:null}]);}
  if(sql.startsWith('SELECT sq.group_rotate')){const g=d.groups.get(args[1]);if(!g||g.owner!==args[0])return asRows([{result:false}]);g.inviteHash=args[2];return asRows([{result:true}]);}

  if(sql.startsWith('SELECT sq.course_export'))return asRows([{result:[]}]);
  if(sql.startsWith('SELECT sq.verified_status'))return asRows([{result:{topics:[],mockResults:[]}}]);
  if(sql.startsWith('SELECT state,completed_count'))return asRows(d.progress.has(args[0])?[copy(d.progress.get(args[0]))]:[]);
  if(sql.startsWith('UPDATE sq.users SET password_hash=')){requireUser(args[0]).password_hash=args[1];return asRows();}
  if(sql.startsWith('UPDATE sq.users SET auth_epoch=')){const u=requireUser(args[0]);u.auth_epoch++;return asRows([copy(u)]);}
  if(sql.startsWith('UPDATE sq.users SET mfa_enabled=')){requireUser(args[0]).mfa_enabled=true;return asRows();}
  if(sql.startsWith('INSERT INTO sq.security_events')){d.events.push({event:args[0],subject_hash:args[1]});return asRows();}
  if(sql.startsWith('INSERT INTO sq.admin_mfa')){const old=d.mfa.get(args[0])||{last_step:-1,recovery_hashes:[]};d.mfa.set(args[0],{...old,pending_cipher:args[1],pending_session:args[2],pending_until:now()+600000});return asRows();}
  if(sql.startsWith('SELECT pending_cipher')){const r=d.mfa.get(args[0]);return asRows(r?.pending_session===args[1]&&r.pending_until>now()?[{pending_cipher:r.pending_cipher}]:[]);}
  if(sql.startsWith('SELECT secret_cipher,last_step,recovery_hashes'))return asRows(d.mfa.has(args[0])?[copy(d.mfa.get(args[0]))]:[]);
  if(sql.startsWith('UPDATE sq.admin_mfa SET secret_cipher=')){const r=d.mfa.get(args[0]);Object.assign(r,{secret_cipher:r.pending_cipher,last_step:args[1],recovery_hashes:args[2],pending_cipher:null,pending_session:null,pending_until:null});return asRows();}
  if(sql.startsWith('UPDATE sq.admin_mfa SET last_step')){d.mfa.get(args[0]).last_step=args[1];return asRows();}
  if(sql.startsWith('UPDATE sq.admin_mfa SET recovery_hashes')){d.mfa.get(args[0]).recovery_hashes=args[1];return asRows();}
  if(sql.startsWith('SELECT 1 FROM sq.users WHERE role='))return asRows();
  if(sql.startsWith('INSERT INTO sq.banned_ips')){d.bans.add(args[0]);return asRows();}
  if(sql.startsWith('DELETE FROM sq.banned_ips')){d.bans.delete(args[0]);return asRows();}
  if(sql.startsWith('INSERT INTO sq.audit_log'))return asRows();
  if(sql.startsWith('SELECT host(ip) AS ip'))return asRows([...d.bans].map(ip=>({ip})));
  throw Error('Unhandled test SQL operation: '+sql.split(' ').slice(0,5).join(' '));
 }
};
const context={require:n=>n==='pg'?{Pool:class{constructor(){return fake;}}}:require(n),module:{exports:{}},process:{...process,env:{DATABASE_URL:'postgresql://example.invalid/test',SQ_MFA_KEY:key.toString('hex')},cwd:()=>process.cwd()},Buffer,URL,console:{error(){}},setTimeout,clearTimeout};
runInNewContext(api+'\nmodule.exports.test={passwordHash,verifyPassword,password};',context);
const handler=context.module.exports,t=handler.test;
const p1='synthetic-test-passphrase-1',p2='synthetic-test-passphrase-2';
assert.throws(()=>t.password('short-password',true));assert.throws(()=>t.password('x'.repeat(129),true));assert.equal(t.password(p1,true),p1);
function jar(){return new Map();}
function cookie(j,name='__Host-sq_session'){return j.get(name);}
function request(j,action,body={},headers={}){
 const req={method:'POST',headers:{host:'preview.test',origin:'https://preview.test','content-type':'application/json','sec-fetch-site':'same-origin','x-vercel-forwarded-for':'192.0.2.10',cookie:[...j].map(([k,v])=>k+'='+v).join('; '),...headers},body:{action,...body}};
 const h=new Map();let status=200,data;
 const res={setHeader(k,v){h.set(k,v);},getHeader(k){return h.get(k);},status(s){status=s;return this;},json(x){data=x;return this;}};
 return handler(req,res).then(()=>{
  for(const line of [h.get('Set-Cookie')||[]].flat()){const m=/^([^=]+)=([^;]*);/.exec(line);assert.ok(line.includes('Secure; HttpOnly; SameSite=Strict'));if(m[2])j.set(m[1],m[2]);else j.delete(m[1]);}
  return {status,data};
 });
}
function check(r,s=200){assert.equal(r.status,s,JSON.stringify(r.data));return r.data;}
const a=jar(),b=jar(),adminJar=jar(),other=jar();
check(await request(a,'session'));const guest=check(await request(a,'guest',{name:'Synthetic Guest'})).user;
check(await request(a,'groups-list',{accountId:guest.id}),403);
assert.equal(guest.kind,'guest');assert.equal(check(await request(a,'session')).user.id,guest.id);
d.progress.set([...d.users.values()][0].id,{state:{lessons:{},attempts:[]},completed_count:0});
const registered=check(await request(a,'register',{name:'Synthetic User',username:'synthetic_learner',password:p1})).user;
assert.equal(registered.id,guest.id,'Guest upgrade must retain user identity');
assert.equal(check(await request(a,'session')).user.username,'synthetic_learner');
check(await request(b,'login',{username:'synthetic_learner',password:p1}));
const oldA=cookie(a),oldB=cookie(b);
check(await request(a,'password-change',{accountId:registered.id,currentPassword:'incorrect',newPassword:p2}),401);
assert.equal(cookie(a),oldA);
check(await request(a,'password-change',{accountId:registered.id,currentPassword:p1,newPassword:p2}));
assert.notEqual(cookie(a),oldA);assert.ok(!d.sessions.has(hash(oldA))&&!d.sessions.has(hash(oldB)),'Old sessions still valid');
assert.equal(check(await request(b,'session')).user,null);
check(await request(b,'login',{username:'synthetic_learner',password:p1}),401);
check(await request(b,'login',{username:'synthetic_learner',password:p2}));
check(await request(a,'logout-all',{accountId:registered.id,currentPassword:p2}));
assert.equal(check(await request(a,'session')).user,null);assert.equal(check(await request(b,'session')).user,null);
check(await request(a,'login',{username:'synthetic_learner',password:p2}));
const nonexistent=await request(other,'login',{username:'does_not_exist',password:p2});
const wrong=await request(other,'login',{username:'synthetic_learner',password:p1});
assert.equal(nonexistent.status,wrong.status);assert.equal(nonexistent.data.error,wrong.data.error);
check(await request(a,'admin-bans',{accountId:registered.id}),403);
check(await request(a,'course-publish',{accountId:registered.id,course:{},currentPassword:p2}),403);
check(await request(a,'course-get',{accountId:'SQ-OTHER',courseId:'12345678-1234-1234-1234-123456789abc'}),409);
check(await request(a,'group-get',{accountId:'SQ-OTHER',groupId:'12345678-1234-1234-1234-123456789abc'}),409);
check(await request(a,'group-join',{accountId:registered.id,inviteCode:'invalid'}),400);
const collaborative=check(await request(a,'group-create',{accountId:registered.id,name:'Synthetic cohort',courseId:'original'}));
assert.match(collaborative.inviteCode,/^[a-f0-9]{48}$/);
assert.equal(d.groups.get(collaborative.id).inviteHash,hash(collaborative.inviteCode));
assert.ok(!JSON.stringify(check(await request(a,'groups-list',{accountId:registered.id}))).includes(collaborative.inviteCode));
const detail=check(await request(a,'group-get',{accountId:registered.id,groupId:collaborative.id}));assert.equal(detail.group.members[0].name,'You');
const rotated=check(await request(a,'group-rotate',{accountId:registered.id,groupId:collaborative.id}));
assert.notEqual(rotated.inviteCode,collaborative.inviteCode);assert.equal(d.groups.get(collaborative.id).inviteHash,hash(rotated.inviteCode));
console.log('PASS group invitation hashing, non-exposure and account binding');

const exported=check(await request(a,'account-export',{accountId:registered.id}));
assert.equal(exported.user.id,registered.id);assert.ok(exported.verified);assert.ok(!JSON.stringify(exported).includes('password_hash'));
check(await request(a,'account-export',{accountId:'SQ-OTHER'}),409);
check(await request(a,'session',{role:'admin'}),400);
check(await request(a,'privacy',{accountId:registered.id,publicName:'true'}),400);
check(await request(a,'leaderboard',{offset:-1}),400);
check(await request(a,'leaderboard',{view:'unknown'}),400);
check(await request(a,'verified-start',{accountId:registered.id,scope:'m1-t1',score:40}),400);
check(await request(a,'verified-start',{accountId:registered.id,scope:'nonexistent'}),400);
check(await request(a,'verified-status',{accountId:'SQ-OTHER'}),409);
check(await request(a,'verified-submit',{accountId:registered.id,attemptId:'invalid',answers:[0]}),400);
check(await request(a,'verified-submit',{accountId:registered.id,attemptId:'12345678-1234-1234-1234-123456789abc',answers:[4]}),400);
const globalBucket=hash('api-ip:192.0.2.10'),originalHits=d.rates.get(globalBucket);
d.rates.set(globalBucket,360);check(await request(a,'session'),429);d.rates.set(globalBucket,originalHits);

console.log('PASS request envelope, mass assignment, account export isolation and response filtering');

check(await request(a,'password-change',{accountId:'SQ-OTHER',currentPassword:p2,newPassword:p1}),409);
assert.equal((await request(a,'session',{}, {origin:'https://malicious.test'})).status,403);
assert.equal((await request(a,'session',{}, {'sec-fetch-site':'cross-site'})).status,403);
assert.equal((await request(a,'session',{}, {'content-type':'application/jsonx'})).status,403);
const sessionBefore=cookie(a);d.sessions.get(hash(sessionBefore)).activity=now()-8*86400000;assert.equal(check(await request(a,'session')).user,null);
console.log('PASS endpoint simulation: guest upgrade, session resume, password change, revocation, sign-out-all, old password, generic errors, access-control and CSRF');
d.rates.clear();
const admin=addUser({username:'synthetic_admin',name:'Synthetic Admin',role:'admin',passwordHash:await t.passwordHash(p1)});
const adminProfile=check(await request(adminJar,'login',{username:admin.username,password:p1})).user;assert.equal(adminProfile.admin,true);assert.equal(adminProfile.mfaEnabled,false);
assert.equal(check(await request(adminJar,'session')).user.admin,true);
check(await request(adminJar,'admin-ban',{accountId:admin.public_id,ip:'192.0.2.123',currentPassword:'incorrect'}),401);
check(await request(adminJar,'admin-ban',{accountId:admin.public_id,ip:'192.0.2.123',currentPassword:p1}));
assert.ok(d.bans.has('192.0.2.123'));
const enrollment=check(await request(adminJar,'mfa-start',{accountId:admin.public_id,currentPassword:p1}));
assert.ok(!get(admin.id).mfa_enabled);assert.ok(!d.mfa.get(admin.id).pending_cipher.includes(enrollment.seed));
check(await request(adminJar,'mfa-confirm',{accountId:admin.public_id,code:'invalid'}),401);
const activationCode=mfa.totp(enrollment.seed,Math.floor(now()/30000));
const activated=check(await request(adminJar,'mfa-confirm',{accountId:admin.public_id,code:activationCode}));
assert.equal(activated.user.mfaEnabled,true);assert.equal(activated.recoveryCodes.length,10);
assert.ok(!JSON.stringify(d.mfa.get(admin.id)).includes(activated.recoveryCodes[0]));
check(await request(adminJar,'admin-unban',{accountId:admin.public_id,ip:'192.0.2.123',currentPassword:p1,code:activationCode}),401);
check(await request(adminJar,'admin-unban',{accountId:admin.public_id,ip:'192.0.2.123',currentPassword:p1,code:activated.recoveryCodes[0]}));
assert.ok(!d.bans.has('192.0.2.123'));
const signedOutAdmin=jar();
check(await request(signedOutAdmin,'login',{username:admin.username,password:p1}),401);
check(await request(signedOutAdmin,'login',{username:admin.username,password:p1,code:activationCode}),401);
check(await request(signedOutAdmin,'login',{username:admin.username,password:p1,code:activated.recoveryCodes[1]}));
check(await request(other,'login',{username:admin.username,password:p1,code:activated.recoveryCodes[1]}),401);
const replace=check(await request(signedOutAdmin,'mfa-start',{accountId:admin.public_id,currentPassword:p1}));
const confirmed=check(await request(signedOutAdmin,'mfa-confirm',{accountId:admin.public_id,code:mfa.totp(replace.seed,Math.floor(now()/30000))}));
assert.equal(confirmed.recoveryCodes.length,10);assert.equal(check(await request(adminJar,'session')).user,null);
let adminSession=d.sessions.get(hash(cookie(signedOutAdmin)));assert.ok(adminSession.exp-now()<=12*3600000);
adminSession.activity=now()-31*60000;assert.equal(check(await request(signedOutAdmin,'session')).user,null);
assert.ok(d.events.some(x=>x.event==='mfa-enrollment-confirmed')&&d.events.some(x=>x.event==='authentication-or-authorization-failed'));
console.log('PASS endpoint simulation: optional enrollment, failed verification, TOTP replay rejection, recovery consumption/re-enrollment, admin step-up, and admin inactivity expiry');

check(await request(a,'session',{}, {'content-length':'2000001'}),413);
check(await request(a,'session',{}, {'content-length':'12,12'}),400);
const originalQuery=fake.query;
let probes=0,offline=false,clock=10000;
context.Date=class extends Date{static now(){return clock;}};
fake.query=async sql=>{
 probes++;
 assert.ok(sql.includes('sq.verified_board')&&sql.includes('sq.group_list')&&sql.includes('LIMIT 0'));
 if(offline)throw Error('synthetic outage');
 return {rows:[]};
};
async function health(){
 let status;
 await handler({method:'GET',headers:{}},{setHeader(){},status(n){status=n;return this;},json(v){assert.equal(v.status,status===200?'ready':'unavailable');}});
 return status;
}
assert.deepEqual(await Promise.all([health(),health(),health()]),[200,200,200]);
assert.equal(await health(),200);assert.equal(probes,1);
clock+=5001;offline=true;
assert.equal(await health(),503);assert.equal(await health(),503);assert.equal(probes,2);
clock+=1001;offline=false;
assert.equal(await health(),200);assert.equal(probes,3);
fake.query=originalQuery;
console.log('Readiness coalescing, expiry, outage recovery and body limits passed.');
check(await request(a,'session',{extra:'x'.repeat(2000001)},{'content-length':'10'}),413);
