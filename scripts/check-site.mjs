import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';

const required = ['index.html','assets/styles.css','assets/data.js','assets/question-selection.js','assets/app.js','vercel.json','SECURITY.md'];
for (const file of required) if (!existsSync(file)) throw new Error('Missing '+file);
const html=readFileSync('index.html','utf8');
const css=readFileSync('assets/styles.css','utf8');
const dataSource=readFileSync('assets/data.js','utf8');
const app=readFileSync('assets/app.js','utf8');
const config=JSON.parse(readFileSync('vercel.json','utf8'));
if (!/^<!doctype html>/i.test(html.trimStart())) throw new Error('HTML doctype missing');
if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(html) || /<style\b/i.test(html)) throw new Error('Inline scripts/styles are not allowed');
if (!html.includes('/assets/data.js') || !html.includes('/assets/app.js') || !html.includes('/assets/styles.css')) throw new Error('App assets not linked');
if (!css.includes("'DM Sans'") || !css.includes("'Manrope'")) throw new Error('Typography configuration missing');
const match=dataSource.match(/window\.SQ_DATA\s*=\s*([\s\S]*?)\s*;\s*$/);
if (!match) throw new Error('Course data assignment missing');
const data=JSON.parse(match[1]), topics=data.modules.flatMap(m=>m.topics), topicIds=new Set(topics.map(t=>t.id));
if (data.modules.length!==4 || topics.length!==41 || data.questions.length!==data.counts.questions || data.questions.length<250) throw new Error('Course counts do not match');
for (const q of data.questions) if (!topicIds.has(q.topicId) || !Array.isArray(q.correct) || !q.correct.length || q.correct.some(i=>!Number.isInteger(i)||i<0||i>=q.options.length)) throw new Error('Invalid answer data: '+q.id);
for (const file of ['assets/data.js','assets/question-selection.js','assets/app.js']) {
 const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
 if (result.status!==0) throw new Error(result.stderr||'Syntax error in '+file);
}
if (/\beval\s*\(|\bnew Function\s*\(|document\.write\s*\(/.test(app)) throw new Error('Unsafe dynamic-code API found');
const headers=config.headers.flatMap(x=>x.headers);
const csp=headers.find(x=>x.key==='Content-Security-Policy')?.value||'';
if (!csp.includes("script-src 'self'")) throw new Error('CSP script policy missing');
for (const name of ['X-Content-Type-Options','X-Frame-Options','Referrer-Policy','Permissions-Policy','Strict-Transport-Security']) if (!headers.some(x=>x.key===name)) throw new Error('Missing header '+name);

const ctx={};runInNewContext(readFileSync('assets/question-selection.js','utf8'),ctx);
const {normalize,uniqueQuestions,selectMock}=ctx.SQ_SELECTION;
const aliases=data.questionAliases||{};
const activeIds=new Set(data.questions.map(q=>q.id));
if(activeIds.size!==data.questions.length||new Set(data.questions.map(q=>normalize(q.prompt))).size!==data.questions.length)throw new Error('Duplicate active question IDs or prompts');
if(uniqueQuestions(data.questions,aliases).length!==data.questions.length)throw new Error('Duplicate canonical questions');
for(const q of data.legacyQuestions||[])if(!activeIds.has(aliases[q.id])||activeIds.has(q.id))throw new Error('Invalid archived question alias '+q.id);
for(const t of topics)if(!data.questions.some(q=>q.topicId===t.id))throw new Error('Topic has no questions '+t.id);
for(const m of data.modules)for(const level of ['Foundation','Intermediate','Advanced'])if(!data.questions.some(q=>q.moduleId===m.id&&q.difficulty===level))throw new Error('Missing difficulty in '+m.id);
if(data.counts.sourceQuestions+data.counts.aiQuestions!==data.questions.length)throw new Error('Source counts do not match');
const moduleIds=data.modules.map(m=>m.id);
let history=[];
const minPerModule=Math.min(...moduleIds.map(id=>data.questions.filter(q=>q.moduleId===id).length));
const validate=paper=>{
 if(paper.length!==40||uniqueQuestions(paper,aliases).length!==40)throw new Error('Mock must have 40 distinct questions');
 for(const id of moduleIds)if(paper.filter(q=>q.moduleId===id).length!==10)throw new Error('Mock module imbalance '+id);
};
for(let i=0;i<Math.floor(minPerModule/10);i++){
 const paper=selectMock(data.questions,moduleIds,history,aliases);validate(paper);
 if(paper.some(q=>history.includes(q.id)))throw new Error('Mock repeated an available unseen question');
 history.push(...paper.map(q=>q.id));
}
for(let i=0;i<100;i++)validate(selectMock(data.questions,moduleIds,history,aliases));
const oldIds=(data.legacyQuestions||[]).slice(0,40).map(q=>q.id);
validate(selectMock(data.questions,moduleIds,history,aliases,oldIds));
const first=selectMock(data.questions,moduleIds,[],aliases);
const replay=selectMock(data.questions,moduleIds,history,aliases,first.map(q=>q.id));
validate(replay);
if(replay.some(q=>!first.some(x=>x.id===q.id)))throw new Error('Replay did not preserve unique set');
if(!html.includes('/assets/question-selection.js')||!html.includes('data-route="/bank"')||!app.includes('renderQuestionBank()'))throw new Error('Question bank navigation or selection asset missing');
console.log('Syllabus Quest checks passed: '+topics.length+' topics, '+data.questions.length+' unique active questions, balanced mock and replay tests, syntax, CSP and security headers.');


const api=readFileSync('api/sq.js','utf8');
const apiSyntax=spawnSync(process.execPath,['--check','api/sq.js'],{encoding:'utf8'});
if(apiSyntax.status!==0)throw new Error(apiSyntax.stderr);
if(!html.includes('id="account-dialog"')||!html.includes('data-route="/leaderboards"')||!app.includes('requestCloud('))throw new Error('Cloud navigation missing');
if(!api.includes('HttpOnly; SameSite=Strict')||!api.includes('timingSafeEqual')||!api.includes('FOR UPDATE')||!api.includes("user.role!=='admin'"))throw new Error('Required cloud security controls missing');
for(const file of ['index.html','assets/app.js','assets/data.js','assets/question-selection.js','assets/styles.css']){
 const source=readFileSync(file,'utf8');
 if(/postgres(?:ql)?:\/\/[^\s"'<>]+:[^\s"'<>]+@|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:sk_live_|sk-proj-|ghp_|github_pat_)[A-Za-z0-9_-]{16,}/i.test(source))throw new Error('Potential embedded secret in '+file);
}
console.log('Cloud account and leaderboard syntax, navigation, and targeted browser-asset secret checks passed.');

const assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
const {createRequire}=await import('node:module');
const {Buffer}=await import('node:buffer');
const require=createRequire(import.meta.url);
const serverContext={require:n=>n==='pg'?{Pool:class{}}:require(n),module:{exports:{}},process,Buffer,URL,console};
runInNewContext(api+'\nmodule.exports.test={normalizeState,mergeState,passwordHash,verifyPassword,originAllowed};',serverContext);
const server=serverContext.module.exports.test;
const q=data.questions[0],topic=topics[0];
const incoming=server.normalizeState({lessons:{[topic.id]:{completed:true},fake:{completed:true}},lessonPositions:{[topic.id]:999},attempts:[{id:'check-attempt',kind:'practice',score:999,answers:[{questionId:q.id,selected:q.correct,correct:false},{questionId:q.id,selected:[]},{questionId:'fake',selected:[0]}]}]});
assert(Object.keys(incoming.lessons).length===1,'Unknown lesson accepted');
assert(incoming.attempts.length===1&&incoming.attempts[0].score===1&&incoming.attempts[0].total===1,'Answer validation or scoring failed');
assert(incoming.lessonPositions[topic.id]===topic.slides.length-1,'Slide position not bounded');
assert(server.mergeState(incoming,incoming).attempts.length===1,'Repeated history sync created duplicate attempts');
const hash=await server.passwordHash('test-password-not-a-credential');
assert(await server.verifyPassword('test-password-not-a-credential',hash),'Password round trip failed');
assert(!await server.verifyPassword('wrong-password',hash),'Incorrect password accepted');
assert(server.originAllowed({headers:{origin:'https://example.test',host:'example.test'}}),'Valid origin rejected');
assert(!server.originAllowed({headers:{origin:'https://other.test',host:'example.test'}}),'Cross-origin request accepted');
console.log('Cloud validation, deduplication, score recomputation, password hashing and origin checks passed.');

/* Regression: session restoration must never flash a login popup for an authenticated visitor. */
const startupSource=app.slice(app.indexOf('  async function initAccount(){'),app.indexOf('  async function submitAccount(e){'));
assert(startupSource.includes("requestCloud('session'"),'Session startup not found');
async function testSessionStartup(result, error=null){
 const events=[],dialog={open:false};
 const ctx={checkingSession:true,sessionCheckError:'',cloudStatus:'',sessionData:null,AbortController,setTimeout,clearTimeout,
  requestCloud:async()=>{events.push('session');if(error)throw error;return result;},
  updateAccountChrome:()=>events.push('chrome'),
  render:()=>{events.push(ctx.checkingSession?'loading':ctx.sessionCheckError?'retry':'render');},
  activateAccount:r=>events.push('resume:'+r.user.kind),
  showAccount:()=>{dialog.open=true;events.push('popup');},
  $:()=>dialog};
 await runInNewContext(startupSource+'\ninitAccount();',ctx);
 return {events,ctx};
}
for(const kind of ['guest','registered']){
 const r=await testSessionStartup({user:{kind,id:'test-account'},progress:{}});
 assert(r.events.includes('resume:'+kind)&&!r.events.includes('popup'),'Returning '+kind+' saw login popup');
 assert(r.events.indexOf('loading')<r.events.indexOf('session'),'Session loading state missing');
}
const fresh=await testSessionStartup({user:null});
assert(fresh.events.includes('popup')&&fresh.events.indexOf('popup')>fresh.events.indexOf('session'),'New user did not receive popup after session check');
const failed=await testSessionStartup(null,new Error('Offline'));
assert(failed.events.includes('retry')&&!failed.events.includes('popup')&&!failed.events.some(x=>x.startsWith('resume:')),'Network failure treated as a confirmed logout');
assert(app.indexOf('if(checkingSession){updateSidebar')<app.indexOf("if(!account&&!offlineMode&&p[0]!=='leaderboards')"),'Route rendering may open popup before session check');
assert(app.includes("if(a==='account-open'&&!checkingSession)return showAccount"),'Voluntary account popup unavailable');
console.log('Session startup checks passed: existing guests and registered users resume silently, new users receive welcome, failed checks offer retry.');
