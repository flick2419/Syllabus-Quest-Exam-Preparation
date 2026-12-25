/* Syllabus Quest — offline-first study app for 2025CSET202 */
(() => {
  'use strict';
  const DATA = window.SQ_DATA;
  const STORAGE_KEY = 'syllabus-quest-v1';
  const $ = (sel, root=document) => root.querySelector(sel);
  const $$ = (sel, root=document) => [...root.querySelectorAll(sel)];
  const escapeHTML = (value='') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const shuffle = arr => { const a=[...arr]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; };
  const fmtDate = value => new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
  const fmtDuration = sec => { sec=Math.max(0,Math.floor(sec||0)); const m=Math.floor(sec/60),s=sec%60; return m ? `${m}m ${s}s` : `${s}s`; };
  const blankState = () => ({version:1,lessons:{},lessonPositions:{},attempts:[],best:{},activeBattle:null,xp:0,papers:[],paperQuestions:[],studyPlan:null,labDocs:[],theme:'light'});
  function loadState(){
    try{ const raw=localStorage.getItem(STORAGE_KEY); if(!raw) return blankState(); const parsed=JSON.parse(raw); return {...blankState(),...parsed,lessons:parsed.lessons||{},lessonPositions:parsed.lessonPositions||{},attempts:parsed.attempts||[],best:parsed.best||{},papers:parsed.papers||[],paperQuestions:parsed.paperQuestions||[]}; }
    catch(e){ console.warn('Could not load saved progress',e); return blankState(); }
  }
  let state=blankState();
  let bankForm={module:'all',topic:'all',difficulty:'all',type:'all',query:''};
  let bankPage=0;
  let paperFormOpen=false;
  let paperRecordForm={paperId:'',prompt:'',topicId:''};
  const modules=DATA.modules;
  const allTopics=modules.flatMap(m=>m.topics);
  const questions=DATA.questions;
  const notesQuestions=questions.filter(q=>q.sourceKind==='notes');
  const aliases=DATA.questionAliases||{};
  const selection=globalThis.SQ_SELECTION;
  const learning=globalThis.SQ_LEARNING;
  const lab=globalThis.SQ_STUDY_LAB;
  const questionById=new Map([...questions,...(DATA.legacyQuestions||[])].map(q=>[q.id,q]));
  const activeById=new Map(questions.map(q=>[q.id,q]));
  const canonicalId=id=>selection.canonical(id,aliases);
  const freshQuestion=id=>activeById.get(canonicalId(id));
  const uniqueQuestions=items=>selection.uniqueQuestions(items,aliases);
  const mockHistoryIds=()=>state.attempts.filter(a=>a.kind==='mock').flatMap(a=>a.answers.map(x=>x.questionId));
  const byTopic=id=>allTopics.find(t=>t.id===id);
  const byModule=id=>modules.find(m=>m.id===id);
  const qById=id=>questionById.get(id);

  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const safeText = (value, max=240) => typeof value === 'string' ? value.slice(0,max) : '';
  const safeId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : '';
  const safeNumber = (value, fallback=0, min=0, max=1000000) => {
    const n=Number(value);
    return Number.isFinite(n) ? Math.min(max,Math.max(min,n)) : fallback;
  };
  const safeDate = value => {
    const date=new Date(value);
    return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  };
  function normalizeImportedState(incoming){
    const validTopics=new Map(allTopics.map(t=>[t.id,t]));
    const validModules=new Set(modules.map(m=>m.id));
    const validKinds=new Set(['topic','boss','mock','mistakes','practice','bank','notes','daily']);
    const validQuestionIds=new Set(questionById.keys());
    const papers=(Array.isArray(incoming.papers)?incoming.papers:[]).map(p=>{
      if(!isRecord(p))return null;
      const id=safeId(p.id),name=safeText(p.name,180);
      if(!id||!name)return null;
      return {id,name,type:safeText(p.type,80),size:safeNumber(p.size,0,0,100000000),addedAt:safeDate(p.addedAt)};
    }).filter(Boolean);
    const paperIds=new Set(papers.map(p=>p.id));
    const paperQuestions=(Array.isArray(incoming.paperQuestions)?incoming.paperQuestions:[]).map(q=>{
      if(!isRecord(q))return null;
      const id=safeId(q.id),paperId=safeId(q.paperId),topicId=safeId(q.topicId);
      if(!id||!paperIds.has(paperId)||!validTopics.has(topicId))return null;
      return {id,paperId,topicId,prompt:safeText(q.prompt,4000),addedAt:safeDate(q.addedAt)};
    }).filter(Boolean);
    const lessons={};
    if(isRecord(incoming.lessons)){
      for(const [topicId,record] of Object.entries(incoming.lessons)){
        if(validTopics.has(topicId)&&isRecord(record)&&record.completed===true){
          lessons[topicId]={completed:true,completedAt:safeDate(record.completedAt)};
        }
      }
    }
    const lessonPositions={};
    if(isRecord(incoming.lessonPositions)){
      for(const [topicId,value] of Object.entries(incoming.lessonPositions)){
        const topic=validTopics.get(topicId);
        if(topic)lessonPositions[topicId]=safeNumber(value,0,0,topic.slides.length-1);
      }
    }
    const attempts=(Array.isArray(incoming.attempts)?incoming.attempts:[]).map(at=>{
      if(!isRecord(at))return null;
      const id=safeId(at.id),kind=validKinds.has(at.kind)?at.kind:'practice';
      if(!id)return null;
      const seen=new Set();
      const answers=(Array.isArray(at.answers)?at.answers:[]).map(answer=>{
        if(!isRecord(answer))return null;
        const questionId=safeId(answer.questionId),question=qById(questionId);
        if(!question||seen.has(questionId))return null;
        seen.add(questionId);
        const selected=Array.isArray(answer.selected)
          ? [...new Set(answer.selected.filter(n=>Number.isInteger(n)&&n>=0&&n<question.options.length))].sort((a,b)=>a-b)
          : [];
        const correct=selected.length===question.correct.length&&selected.every((n,i)=>n===question.correct[i]);
        return {questionId,selected,correct};
      }).filter(Boolean);
      const score=answers.filter(a=>a.correct).length;
      const total=Math.max(answers.length,safeNumber(at.total,answers.length,0,1000));
      const moduleId=validModules.has(at.moduleId)?at.moduleId:null;
      const topicId=validTopics.has(at.topicId)?at.topicId:null;
      const replayInput=isRecord(at.replay)?at.replay:{};
      const replayKind=validKinds.has(replayInput.kind)?replayInput.kind:kind;
      const replayQuestionIds=(Array.isArray(replayInput.questionIds)?replayInput.questionIds:answers.map(a=>a.questionId))
        .map(safeId).filter(id=>validQuestionIds.has(id));
      return {
        id,kind,label:safeText(at.label,180)||'Imported battle',
        moduleId,topicId,score,total,
        percentage:total?Math.round(score/total*100):0,
        durationSeconds:safeNumber(at.durationSeconds,0,0,86400),
        completedAt:safeDate(at.completedAt),
        answers,
        replay:{
          kind:replayKind,
          moduleId:validModules.has(replayInput.moduleId)?replayInput.moduleId:moduleId,
          topicId:validTopics.has(replayInput.topicId)?replayInput.topicId:topicId,
          questionIds:replayQuestionIds
        }
      };
    }).filter(Boolean);
    return {
      ...blankState(),
      theme:incoming.theme==='dark'?'dark':'light',
      lessons,lessonPositions,attempts,papers,paperQuestions,
      studyPlan:learning?.preferences(incoming.studyPlan),labDocs:lab?.normalizeDocs(incoming.labDocs)||[],
      xp:safeNumber(incoming.xp,0,0,100000000),
      activeBattle:null
    };
  }

  const moduleTopicLabel=id=>{const t=byTopic(id);return t?`Module ${t.moduleRoman} · ${t.title}`:'Course practice';};
  function save(){saveLocal();scheduleCloud();}
  function toast(message,type=''){ const root=$('#toast-root'); const el=document.createElement('div'); el.className=`toast ${type}`; el.textContent=message; root.appendChild(el); setTimeout(()=>el.remove(),2800); }
  function route(){ const raw=location.hash.replace(/^#/,'')||'/dashboard'; const [path,query='']=raw.split('?'); return {path,query:new URLSearchParams(query),parts:path.split('/').filter(Boolean)}; }
  function go(path){ location.hash=path.startsWith('/')?path:`/${path}`; closeSidebar(); }
  function openSidebar(){ $('#sidebar').classList.add('open'); $('#mobile-scrim').classList.add('show'); }
  function closeSidebar(){ $('#sidebar').classList.remove('open'); $('#mobile-scrim').classList.remove('show'); }
  function iconText(name){return ({learn:'▱',battle:'⚔',review:'◎',time:'◷',chart:'▥',file:'▧',star:'✦',play:'▶',book:'▤'})[name]||'✦';}
  function btn(label,action,cls=''){return `<button class="btn ${cls}" data-action="${action}">${label}</button>`;}
  function progressBar(pct,green=false){return `<div class="progress-track"><div class="progress-fill ${green?'green':''}" style="width:${Math.max(0,Math.min(100,pct))}%"></div></div>`;}
  function moduleProgress(m){const done=m.topics.filter(t=>state.lessons[t.id]?.completed).length;return {done,total:m.topics.length,pct:Math.round(done/m.topics.length*100)};}
  function overallProgress(){const done=allTopics.filter(t=>state.lessons[t.id]?.completed).length;return {done,total:allTopics.length,pct:Math.round(done/allTopics.length*100)};}
  function getAnsweredStats(){let attempted=0,correct=0,total=0;state.attempts.forEach(a=>{total+=a.total; a.answers.forEach(x=>{if(x.selected?.length){attempted++;if(x.correct)correct++;}});});return {attempted,correct,total,accuracy:attempted?Math.round(correct/attempted*100):null};}
  function bestScore(kind,scope){const key=`${kind}:${scope||'all'}`;return state.best[key]||null;}
  function setBest(attempt){const scope=attempt.kind==='topic'?attempt.topicId:attempt.kind==='boss'?attempt.moduleId:attempt.kind==='mock'?'final':attempt.kind==='practice'?'practice':attempt.kind;const key=`${attempt.kind}:${scope||'all'}`;const prev=state.best[key];if(!prev||attempt.percentage>prev.percentage)state.best[key]={percentage:attempt.percentage,score:attempt.score,total:attempt.total,attemptId:attempt.id};}
  function latestMistakes(){const latest=new Map();state.attempts.forEach(a=>a.answers.forEach(x=>{if(x.selected?.length&&qById(x.questionId))latest.set(canonicalId(x.questionId),{...x,attemptId:a.id,when:a.completedAt});}));return [...latest.values()].filter(x=>x.correct===false).map(answer=>({question:qById(answer.questionId),answer}));}
  function achievementList(){const acc=getAnsweredStats();const cleared=modules.filter(m=>{const p=moduleProgress(m);const b=bestScore('boss',m.id);return p.done===p.total&&b&&b.percentage>=70;}).length;return [
    {name:'First Steps',desc:'Complete your first topic lesson',earned:overallProgress().done>0,icon:'✦'},
    {name:'First Battle',desc:'Submit your first battle',earned:state.attempts.length>0,icon:'⚔'},
    {name:'Sharp Mind',desc:'Reach 80% answer accuracy',earned:acc.accuracy!==null&&acc.accuracy>=80,icon:'◎'},
    {name:'Module Cleared',desc:'Clear a module after its boss battle',earned:cleared>0,icon:'◆'},
    {name:'Final Quest',desc:'Complete the 40-mark mock exam',earned:state.attempts.some(a=>a.kind==='mock'),icon:'🏁'},
    {name:'Consistent Learner',desc:'Study on 3 consecutive days',earned:(learning?.activity(state).longest||0)>=3,icon:'✦'},
    {name:'Topic Master',desc:'Master at least 10 topics',earned:(learning?.analyze(DATA,state).mastered||0)>=10,icon:'◎'}
  ];}
  function pageHead(eyebrow,title,desc='',actions=''){return `<div class="page-header"><div><div class="eyebrow">${eyebrow}</div><h1 class="page-title">${title}</h1>${desc?`<p class="page-description">${desc}</p>`:''}</div>${actions?`<div class="page-header-actions">${actions}</div>`:''}</div>`;}
  function emptyState(icon,title,desc,action=''){return `<div class="card empty-state"><div class="empty-icon">${icon}</div><h3>${title}</h3><p>${desc}</p>${action}</div>`;}
  function updateSidebar(active){
    $('#sidebar-modules').innerHTML=modules.map(m=>`<div class="nav-module ${active===`/module/${m.id}`?'active':''}" data-route="/module/${m.id}"><span class="module-mini">${m.roman}</span><span>${m.title}</span></div>`).join('');
    $$('.nav-item[data-route]').forEach(el=>el.classList.toggle('active',el.dataset.route===active || (active.startsWith('/module/')&&el.dataset.route==='/campaign')));
    $$('.nav-module').forEach(el=>el.classList.toggle('active',el.dataset.route===active));
  }
  function setTopbar(name,crumb='Overview'){
    $('#breadcrumbs').innerHTML=`<span>2025CSET202</span><i>/</i><strong>${escapeHTML(crumb)}</strong>`;
  }

  // Cloud identity and progress. Authentication cookies are HttpOnly; no credentials enter localStorage.
  let account=null, sessionData=null, accountBusy=false, offlineMode=false, cloudTimer=null, cloudPending=false, cloudInFlight=null, importedPending=false, accountEpoch=0, cloudStatus='Local only';
  let checkingSession=true, sessionCheckError='';
  let installPrompt=null,offlineReady=false;
  let labQuery='',labResults=[],labExercise=[],labRevealed=new Set();
  let groupRows=null,groupData=null,groupCourses=[],groupError='',groupBusy=false,groupRequest=0,groupInvite=null,courseFilter='';
  let courseData=null,courseRows=null,courseError='',courseBusy=false,courseRequest=0,courseAnswers=new Map();
  let securityContext=null,securityBusy=false;
  const sessionSignalKey=STORAGE_KEY+':session-signal';
  function signalSessionChange(){try{localStorage.setItem(sessionSignalKey,String(Date.now())+'-'+Math.random());}catch{}}
  let leaderboardView='study',verifiedRun=null,verifiedAnswers=[],verifiedOwner=null,verifiedResult=null,verifiedStatus=null;
  let leaderboardRows=null, leaderboardOffset=0, leaderboardError='', adminRows=null, adminOffset=0, adminError='', adminDetail=null, adminSearch='', adminBans=[];
  const accountStorage=id=>STORAGE_KEY+':account:'+id;
  let storageKey=STORAGE_KEY;
  const readCache=key=>{try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}};
  const hasProgress=v=>!!(v&&((v.attempts||[]).length||Object.keys(v.lessons||{}).length));
  function cloudPayload(s){return {version:1,lessons:s.lessons||{},lessonPositions:s.lessonPositions||{},attempts:s.attempts||[],theme:s.theme};}
  async function requestCloud(action,body={},signal){
    const r=await fetch('/api/sq',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body}),signal});
    let data;try{data=await r.json();}catch{throw new Error('Cloud service unavailable. Try again or continue offline.');}
    if(!r.ok){const err=new Error(data.error||'Cloud request failed.');err.status=r.status;throw err;}return data;
  }
  function updateAccountChrome(){
    const status=$('#cloud-status');if(status)status.textContent=cloudStatus;
    const button=$('#account-button');if(button){button.disabled=checkingSession;button.textContent=checkingSession?'Checking account…':account?(account.username?'@'+account.username:account.name+' · Guest'):'Choose account';}
    const admin=$('#admin-nav');if(admin)admin.hidden=!account?.admin;
  }
  function mergeLocal(remote,local,extra=null){
    const r=normalizeImportedState({...blankState(),...(remote||{}),version:1,attempts:remote?.attempts||[]});
    const sources=[local,extra].filter(Boolean);
    const attempts=new Map(r.attempts.map(a=>[a.id,a]));
    for(const src of sources){
      const n=normalizeImportedState({...blankState(),...src,version:1,attempts:Array.isArray(src.attempts)?src.attempts:[]});
      for(const [k,v] of Object.entries(n.lessons))if(!r.lessons[k])r.lessons[k]=v;
      r.lessonPositions={...r.lessonPositions,...n.lessonPositions};
      for(const a of n.attempts)if(!attempts.has(a.id))attempts.set(a.id,a);
    }
    r.attempts=[...attempts.values()].sort((a,b)=>a.completedAt.localeCompare(b.completedAt));r.best={};r.xp=10*Object.keys(r.lessons).length+r.attempts.reduce((n,a)=>n+5+a.score,0);
    // Paper tags and in-progress quiz answers remain private and device-local.
    r.studyPlan=learning?.preferences(local?.studyPlan);r.labDocs=lab?.normalizeDocs(local?.labDocs)||[];r.papers=local?.papers||[];r.paperQuestions=local?.paperQuestions||[];r.activeBattle=local?.activeBattle||null;r.theme=local?.theme==='dark'?'dark':r.theme;
    return r;
  }
  function saveLocal(){if(!account&&!offlineMode)return;if(account)state.cloudGeneration=account.generation||0;try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{toast('Could not save: device storage may be full.','error');}}
  let lastCloudFingerprint='';
  function scheduleCloud(){
    if(!account)return;
    const fingerprint=JSON.stringify(cloudPayload(state));
    if(fingerprint===lastCloudFingerprint&&!importedPending)return;
    cloudPending=true;cloudStatus='Sync pending';updateAccountChrome();clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>flushCloud(),1100);
  }
  async function flushCloud(){
    if(!account||!cloudPending)return;
    if(cloudInFlight)return cloudInFlight;
    const epoch=accountEpoch,accountId=account.id,payload=cloudPayload(state),fingerprint=JSON.stringify(payload),wasImported=importedPending;
    cloudPending=false;cloudStatus='Syncing…';updateAccountChrome();
    cloudInFlight=(async()=>{
      try{
        const result=await requestCloud('sync',{accountId,state:payload,imported:wasImported,generation:account.generation||0});
        if(epoch!==accountEpoch)return;
        state=mergeLocal(result.progress.state,state);state.cloudGeneration=result.user.generation||0;state.attempts.forEach(setBest);importedPending=false;state._cloudImportedPending=false;saveLocal();
        lastCloudFingerprint=fingerprint;
        cloudStatus='Cloud saved';updateAccountChrome();
        if(JSON.stringify(cloudPayload(state))!==fingerprint){cloudPending=true;}
        if(route().parts[0]==='leaderboards')loadLeaderboard(leaderboardOffset);
      }catch(e){if(epoch===accountEpoch){
        if(e.status===409||e.status===401){
          try{
            const refreshed=await requestCloud('session');
            if(epoch!==accountEpoch)return;
            if(refreshed.user&&refreshed.user.id===accountId){activateAccount(refreshed);toast('Account progress refreshed.','success');}
            else{clearAccount('Session ended. Sign in again to access your saved progress.');if(refreshed.user)activateAccount(refreshed);}
          }catch{cloudPending=true;cloudStatus='Sync unavailable · saved locally';updateAccountChrome();}
        }else{cloudPending=true;cloudStatus=e.status===403?'Cloud access blocked':'Sync unavailable · saved locally';updateAccountChrome();}
      }}
      finally{cloudInFlight=null;if(epoch===accountEpoch&&cloudPending&&cloudStatus==='Cloud saved'){clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>flushCloud(),1200);}}
    })();
    return cloudInFlight;
  }
  function activateAccount(result,importSource=null,markImported=false){
    accountEpoch++;resetCourseView();clearTimeout(cloudTimer);closeSecurity();offlineMode=false;adminRows=null;adminDetail=null;adminBans=[];account=result.user;sessionData=result;storageKey=accountStorage(account.id);
    const cached=readCache(storageKey),generation=account.generation||0;
    const stale=!!cached&&(cached.cloudGeneration||0)!==generation;
    const local=stale?null:cached;
    state=mergeLocal(result.progress?.state,local,stale?null:importSource);state.cloudGeneration=generation;state.attempts.forEach(setBest);
    importedPending=!!(!stale&&importSource&&markImported)||local?._cloudImportedPending===true;state._cloudImportedPending=importedPending;
    lastCloudFingerprint='';cloudPending=true;cloudStatus='Sync pending';saveLocal();updateAccountChrome();
    const dialog=$('#account-dialog');if(dialog.open)dialog.close();render();scheduleCloud();
    if(route().parts[0]==='admin'&&account.admin)loadAdmin(0);
    if(route().parts[0]==='leaderboards')loadLeaderboard(0);
    if(route().parts[0]==='courses')loadCourses();
    if(route().parts[0]==='groups')loadGroups();
  }
  function accountNotice(){return 'Study history is stored on our server and may be viewed by authorized administrators. Completion order uses the time our server first records all 41 lessons complete. Your username is visible only to you and administrators. Your browser is linked to its first created account; IP addresses may be recorded for abuse prevention. Choose whether your display name appears publicly.';}
  function showAccount(mode='welcome',message=''){
    const d=$('#account-dialog'),content=$('#account-dialog-content');d.dataset.mode=mode;
    const saved=sessionData?.user;
    const currentId=account?.id||saved?.id;
    const legacy=!currentId?readCache(STORAGE_KEY):null;
    const offerImport=hasProgress(legacy)||!!currentId&&(hasProgress(state)||hasProgress(readCache(accountStorage(currentId)))||hasProgress(sessionData?.progress?.state));
    const importCheck=offerImport?'<label class="account-check"><input type="checkbox" id="account-import"> Import study progress from this browser into the account (only if it is yours)</label>':'';
    const publicCheck='<label class="account-check"><input type="checkbox" id="account-public"> Display my chosen name on the public leaderboard (otherwise shown as Private learner)</label>';
    const form=mode==='guest'?'<label for="account-name">Guest username / display name</label><input id="account-name" name="name" required minlength="2" maxlength="40" autocomplete="nickname" placeholder="e.g. StudyNinja">':
      mode==='register'?'<label for="account-name">Display name</label><input id="account-name" name="name" required minlength="2" maxlength="40" autocomplete="nickname"><label for="account-username">Unique username</label><input id="account-username" name="username" required minlength="3" maxlength="30" pattern="[A-Za-z0-9_]+" autocomplete="username"><label for="account-password">Password (15+ characters)</label><input id="account-password" name="password" type="password" required minlength="15" maxlength="128" autocomplete="new-password"><p class="tiny muted">Use a unique password or long passphrase. Password recovery is not available without a verified recovery method.</p>':
      mode==='login'?'<label for="account-username">Username or account ID</label><input id="account-username" name="username" required maxlength="40" autocomplete="username"><label for="account-password">Password</label><input id="account-password" name="password" type="password" required maxlength="128" autocomplete="current-password"><label for="account-code">Authenticator or recovery code (if enabled)</label><input id="account-code" name="code" type="password" maxlength="40" autocomplete="one-time-code">':'';
    const resume=saved||account;
    content.innerHTML='<div class="eyebrow">SYLLABUS QUEST · CLOUD ACCOUNTS</div><h2 id="account-title">'+(mode==='guest'?'Continue as guest':mode==='register'?'Create your account':mode==='login'?'Welcome back':'Choose how to study')+'</h2><p class="section-sub">'+(mode==='welcome'?'Keep your progress, study across devices and race to complete the syllabus.':escapeHTML(accountNotice()))+'</p>'+
      '<p id="account-error" role="alert" class="account-error">'+escapeHTML(message)+'</p>'+
      (mode==='welcome'?
        (resume?'<button class="btn account-wide" data-action="account-resume">Continue as '+escapeHTML(resume.name)+'</button><p class="tiny muted">Username: '+escapeHTML(resume.username?'@'+resume.username:resume.name+' (guest)')+'<br>Account ID: '+escapeHTML(resume.id)+'</p>':'')+
        (resume?'':'<button class="btn account-wide" data-action="account-guest">Enter guest username</button>')+'<button class="btn secondary account-wide" data-action="account-login">Log in with username &amp; password</button>'+(resume?.kind==='registered'?'':'<button class="btn secondary account-wide" data-action="account-register">'+(resume?.kind==='guest'?'Register this guest account':'Create a registered account')+'</button>')+'<button class="btn ghost account-wide" data-action="account-public-leaderboard">View public leaderboard</button>'+
        '<p class="tiny muted">Guest access is tied to this browser session. Registered accounts work on other devices.</p>':
        '<form id="account-form" data-mode="'+mode+'" class="account-form">'+form+(mode!=='login'?publicCheck:'')+importCheck+'<button type="submit" class="btn account-wide">'+(mode==='guest'?'Start as guest':mode==='register'?'Create account':'Sign in')+'</button><button type="button" class="btn ghost account-wide" data-action="account-back">Back</button></form>')+
      '<p class="tiny muted">'+escapeHTML(accountNotice())+'</p>'+
      (mode==='welcome'&&resume?.kind==='registered'?'<button class="btn secondary account-wide" data-action="account-security-settings">Account security settings</button>':'')+
      (mode==='welcome'&&resume?'<button class="btn ghost account-wide" data-action="account-logout">Sign out of this browser</button>':'')+
      (message?'<button class="btn ghost account-wide" data-action="account-offline">Continue offline (local only)</button>':'');
    if(!d.open)d.showModal();
  }
  async function initAccount(){
    checkingSession=true;sessionCheckError='';cloudStatus='Checking session…';updateAccountChrome();render();
    let result;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    try{result=await requestCloud('session',{},controller.signal);}
    catch(e){
      checkingSession=false;sessionCheckError=e.name==='AbortError'?'The session check timed out. Retry or choose offline study.':e.message;
      cloudStatus='Session check unavailable';updateAccountChrome();render();return;
    }finally{clearTimeout(timeout);}
    checkingSession=false;sessionData=result;
    if(result?.user){activateAccount(result);return;}
    cloudStatus='Local only';updateAccountChrome();render();
    // Only a confirmed absence of a valid session triggers the welcome popup.
    if(!$('#account-dialog').open)showAccount('welcome');
  }
  async function submitAccount(e){
    e.preventDefault();if(accountBusy)return;accountBusy=true;const f=e.target,mode=f.dataset.mode;
    const btn=f.querySelector('button[type=submit]');btn.disabled=true;
    const previous=account||sessionData?.user,checked=$('#account-import')?.checked===true;
    const legacy=readCache(STORAGE_KEY);
    const importSource=checked?(previous?(account?state:readCache(accountStorage(previous.id))||sessionData?.progress?.state):legacy):null;
    const upgrade=mode==='register'&&previous?.kind==='guest';
    try{
      if(account){clearTimeout(cloudTimer);await flushCloud();}
      const body={name:$('#account-name')?.value,username:$('#account-username')?.value,password:$('#account-password')?.value,code:$('#account-code')?.value,publicName:$('#account-public')?.checked===true,upgradeGuest:upgrade,accountId:previous?.id};
      const result=await requestCloud(mode,body);
      // Upgrading an existing guest retains its server identity. Explicit imports only for cross-account or legacy data.
      activateAccount(result,importSource,!!importSource&&!upgrade);signalSessionChange();
      if(result.reused)toast('You are using your first registered account.','success');
      if(importSource)toast('Your selected study history is being merged.','success');
    }catch(err){const error=$('#account-error');if(error)error.textContent=err.message;btn.disabled=false;}
    finally{accountBusy=false;}
  }
  async function logoutAccount(){
    if(accountBusy)return;accountBusy=true;
    try{
      if(account){await flushCloud();if(cloudPending&&!confirm('Some progress has not synced. Keep it locally and sign out?'))return;}
      const current=account||sessionData?.user;if(current)await requestCloud('logout',{accountId:current.id});
      clearAccount();signalSessionChange();
    }catch(e){toast(e.message,'error');}finally{accountBusy=false;}
  }
  // Secrets are typed into a dedicated modal and are never stored in localStorage.
  function closeSecurity(){
    securityContext=null;const dialog=$('#security-dialog');
    if(dialog?.open)dialog.close();
    const content=$('#security-dialog-content');if(content)content.innerHTML='';
  }
  function clearAccount(message=''){
    resetCourseView();
    verifiedRun=null;verifiedAnswers=[];verifiedOwner=null;verifiedResult=null;verifiedStatus=null;
    // Preserve account-scoped cached progress; never import it into a different identity.
    clearTimeout(cloudTimer);accountEpoch++;closeSecurity();offlineMode=false;checkingSession=false;sessionCheckError='';account=null;sessionData=null;cloudPending=false;importedPending=false;lastCloudFingerprint='';storageKey=STORAGE_KEY;state=blankState();cloudStatus='Local only';adminRows=null;adminDetail=null;adminBans=[];adminError='';updateAccountChrome();render();showAccount('welcome',message);
  }
  async function refreshIdentity(){
    if(checkingSession)return;const epoch=accountEpoch;
    try{
      const result=await requestCloud('session');
      if(epoch!==accountEpoch)return;
      if(!result.user){if(account)clearAccount('Session ended. Sign in again to resume your account.');return;}
      if(!account||result.user.id!==account.id||result.user.admin!==account.admin||result.user.mfaEnabled!==account.mfaEnabled){activateAccount(result);return;}
      account=result.user;sessionData=result;updateAccountChrome();
    }catch{/* A network error does not establish that the session ended. */}
  }
  const credentialField=(label,id,autocomp='current-password',extra='')=>'<label for="'+id+'">'+label+'</label><input id="'+id+'" type="password" required maxlength="128" autocomplete="'+autocomp+'" '+extra+'>';
  function showSecurity(action,details={}){
    if(!account||!account.username||securityBusy)return;
    if((action==='mfa-start'||action==='mfa-confirm'||action.startsWith('admin-'))&&!account.admin)return;
    const modal=$('#security-dialog'),content=$('#security-dialog-content');
    securityContext={action,...details};
    const heading={
      'password-change':'Change password','logout-all':'Sign out all devices','mfa-start':account.mfaEnabled?'Replace authenticator':'Set up administrator 2FA','mfa-confirm':'Verify authenticator',
      'admin-delete':'Confirm account deletion','admin-reset':'Confirm progress reset','admin-ban':'Confirm IP ban','admin-unban':'Confirm IP removal'
    }[action];
    let description=details.description||'Confirm your identity to continue.';
    let fields='';
    if(action==='mfa-confirm'){
      description='In your authenticator, add a time-based account named Syllabus Quest. Enter the setup key manually and then type the current six-digit code. The setup expires in ten minutes.';
      fields='<div class="notice"><strong>Setup key</strong><code class="security-code">'+escapeHTML(details.seed)+'</code><small>Keep this private. Do not share or screenshot it.</small></div>'+credentialField('Six-digit authenticator code','security-code','one-time-code','inputmode="numeric" pattern="[0-9]{6}"');
      // The setup secret remains only in the modal, not in persistent state.
      securityContext={action};
    }else{
      fields=credentialField('Current password','security-current');
      if(account.mfaEnabled)fields+=action==='mfa-start'?'<label for="security-code">Authenticator or recovery code (leave blank only after recent recovery-code login)</label><input id="security-code" type="password" maxlength="40" autocomplete="one-time-code">':credentialField('Authenticator or unused recovery code','security-code','one-time-code');
      if(action==='password-change'){
        description='Use a unique password or passphrase of at least 15 characters. All existing sessions will be revoked; this browser receives a new session.';
        fields+=credentialField('New password','security-new','new-password','minlength="15"')+credentialField('Confirm new password','security-confirm','new-password','minlength="15"');
      }
      if(action==='logout-all')description='Sign out of this browser and every other signed-in device. Your study progress stays saved.';
      if(action==='mfa-start')description='Optional second-factor protection for administrators. You will verify an authenticator before it is enabled and receive ten one-time recovery codes. Replacing it invalidates previous codes only after verification.';
    }
    content.innerHTML='<div class="eyebrow">ACCOUNT SECURITY</div><h2 id="security-title">'+escapeHTML(heading)+'</h2><p class="section-sub">'+escapeHTML(description)+'</p><p id="security-error" role="alert" class="account-error"></p><form id="security-form" class="account-form">'+fields+'<button class="btn account-wide" type="submit">'+(action==='mfa-start'?'Generate setup key':action==='mfa-confirm'?'Enable 2FA':'Confirm')+'</button><button type="button" class="btn ghost account-wide" data-action="security-close">Cancel</button></form>';
    if(!modal.open)modal.showModal();
  }
  function showRecoveryCodes(codes){
    securityContext=null;const modal=$('#security-dialog'),content=$('#security-dialog-content');
    content.innerHTML='<div class="eyebrow">ACCOUNT SECURITY</div><h2 id="security-title">Two-factor authentication enabled</h2><p class="section-sub">Save these one-time recovery codes in a password manager or secure offline location. They appear only once. Each code can be used with your password when you lose your authenticator.</p><div class="recovery-codes">'+codes.map(c=>'<code>'+escapeHTML(c)+'</code>').join('')+'</div><button class="btn account-wide" data-action="security-close">I have saved my recovery codes</button>';
    if(!modal.open)modal.showModal();
  }
  async function submitSecurity(e){
    e.preventDefault();if(securityBusy||!securityContext||!account)return;
    const {action,target,ip}=securityContext,epoch=accountEpoch,accountId=account.id;
    const form=e.target,submit=form.querySelector('button[type=submit]');
    const currentPassword=$('#security-current')?.value,code=$('#security-code')?.value,newPassword=$('#security-new')?.value;
    const error=$('#security-error');
    if(action==='password-change'&&newPassword!==$('#security-confirm')?.value){error.textContent='New passwords do not match.';return;}
    submit.disabled=true;securityBusy=true;
    try{
      if(action==='password-change'||action==='logout-all'||action==='mfa-confirm'){await flushCloud();if(cloudPending&&!confirm('Some progress is still saved locally. Continue and sync after signing in?'))return;}
      const result=await requestCloud(action,{accountId,currentPassword,code,newPassword,target,ip});
      if(epoch!==accountEpoch)return;
      form.reset();
      if(action==='mfa-start'){securityBusy=false;showSecurity('mfa-confirm',{seed:result.seed});return;}
      if(action==='mfa-confirm'){activateAccount(result);signalSessionChange();showRecoveryCodes(result.recoveryCodes);return;}
      if(action==='password-change'){activateAccount(result);signalSessionChange();toast('Password changed. Other sessions revoked.','success');return;}
      if(action==='logout-all'){clearAccount();signalSessionChange();toast('Signed out on every device.','success');return;}
      closeSecurity();adminDetail=null;toast('Admin action completed.','success');loadAdmin(adminOffset);
    }catch(err){if(epoch===accountEpoch){if(error)error.textContent=err.message;submit.disabled=false;if(err.status===401&&action!=='mfa-confirm')refreshIdentity();}}
    finally{securityBusy=false;submit.disabled=false;}
  }
  function accountSecurityCard(){
    if(!account?.username)return '';
    return '<div class="card card-pad account-summary"><h2 class="section-heading">Account security</h2><p class="section-sub">Change your password or revoke all active sessions.</p><div class="page-header-actions"><button class="btn secondary" data-action="security-password">Change password</button><button class="btn secondary" data-action="security-logout-all">Sign out all devices</button></div>'+(account.admin?'<div class="notice '+(account.mfaEnabled?'success':'warning')+'"><strong>Administrator 2FA: '+(account.mfaEnabled?'Enabled':'Not enrolled')+'</strong><p>'+(account.mfaEnabled?'Use your authenticator or an unused recovery code when signing in.':'Set up an authenticator and save your recovery codes before relying on 2FA.')+'</p><button class="btn secondary" data-action="security-mfa" '+(account.mfaAvailable?'':'disabled')+'>'+(account.mfaEnabled?'Replace authenticator / recovery codes':'Set up two-factor authentication')+'</button>'+(!account.mfaAvailable?'<p class="tiny muted">MFA service configuration is unavailable.</p>':'')+'</div>':'')+'</div>';
  }
  function renderLeaderboard(){
    const rows=leaderboardRows||[];
    return pageHead('COMMUNITY · COMPLETION ORDER','Leaderboards','Verified finishers rank first in completion order; in-progress learners are ranked by completed topics. Study progress stays visible separately.')+
      '<div class="notice" style="margin-bottom:16px">Verified checks are scored on the server. Historical study progress is learner-reported, not competitive proof. Names are shown only with permission.</div>'+
      '<div class="card card-pad"><div class="section-head-row"><div><h2 class="section-heading">'+(leaderboardView==='verified'?'Verified progress':'Historical &amp; study progress')+'</h2><p class="section-sub">Progress updates as learners complete topics.</p><button class="btn secondary small" data-action="leaderboard-switch">'+(leaderboardView==='verified'?'View study progress':'View verified progress')+'</button></div><button class="btn secondary small" data-action="leaderboard-refresh">Refresh</button></div>'+
      (leaderboardError?'<div class="notice warning">'+escapeHTML(leaderboardError)+'</div>':leaderboardRows===null?'<p>Loading rankings…</p>':!rows.length?'<p class="muted">No progress recorded on this page yet.</p>':
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Rank</th><th>Learner</th><th>Completed</th><th>Recorded at</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><strong>#'+escapeHTML(r.rank)+'</strong></td><td>'+escapeHTML(r.name)+(r.imported?' <span class="pill">Imported history</span>':'')+'</td><td>'+escapeHTML(r.completed_count??41)+' / 41</td><td>'+escapeHTML(r.completed_at?fmtDate(r.completed_at):'In progress')+'</td></tr>').join('')+'</tbody></table></div>')+
      '<div class="bank-pagination"><button class="btn secondary" data-action="leaderboard-prev" '+(leaderboardOffset===0?'disabled':'')+'>Previous</button><span>Page '+(leaderboardOffset/50+1)+'</span><button class="btn secondary" data-action="leaderboard-next" '+(rows.length<50?'disabled':'')+'>Next</button></div></div>'+
      (account?'<div class="card card-pad" style="margin-top:15px"><h2 class="section-heading">Your leaderboard privacy</h2><p>Your display name is '+(account.publicName?'public on the leaderboard.':'private; your entry will be anonymous.')+'</p><button class="btn secondary" data-action="leaderboard-privacy">'+(account.publicName?'Hide my name':'Show my display name')+'</button></div>':'');
  }
  let leaderboardRequest=0;
  async function loadLeaderboard(offset=0){const request=++leaderboardRequest;leaderboardOffset=Math.max(0,offset);leaderboardError='';try{const r=await requestCloud('leaderboard',{offset:leaderboardOffset,view:leaderboardView});if(request!==leaderboardRequest)return;leaderboardRows=r.rows;}catch(e){if(request!==leaderboardRequest)return;leaderboardError=e.message;}if(route().parts[0]==='leaderboards')render();}
  function renderAdmin(){
    if(!account?.admin)return pageHead('RESTRICTED','Administration','Administrator sign-in is required.')+emptyState('◇','Access restricted','Only authorized administrators may view student data.');
    const rows=adminRows||[];
    let detail='';
    if(adminDetail){
      const r=adminDetail,s=r.state||{},attempts=s.attempts||[],stats=attempts.reduce((acc,a)=>{acc.total+=a.total;acc.score+=a.score;return acc;},{total:0,score:0});
      detail='<div class="card card-pad" style="margin-top:15px"><h2 class="section-heading">'+escapeHTML(r.display_name)+' · '+escapeHTML(r.public_id)+'</h2><p>Username: '+escapeHTML(r.username?'@'+r.username:'Guest · '+r.display_name)+' · Last IP: '+escapeHTML(r.last_ip||'Not recorded')+'</p>'+(r.role==='admin'?'':'<div class="page-header-actions admin-actions"><button class="btn secondary" data-action="admin-reset" data-target="'+escapeHTML(r.public_id)+'">Reset study data</button><button class="btn danger" data-action="admin-delete" data-target="'+escapeHTML(r.public_id)+'">Delete account</button>'+(r.last_ip?'<button class="btn danger" data-action="admin-ban" data-ip="'+escapeHTML(r.last_ip)+'">Ban last IP</button>':'')+'</div>')+'<p>Completed lessons: '+Number(r.completed_count||0)+'/41 · Attempts: '+attempts.length+' · Answer accuracy: '+(stats.total?Math.round(100*stats.score/stats.total)+'%':'—')+'</p><div class="activity-list">'+modules.map(m=>'<div class="activity-item"><strong>'+escapeHTML(m.title)+'</strong><span>'+m.topics.filter(t=>s.lessons?.[t.id]?.completed).length+'/'+m.topics.length+'</span></div>').join('')+'</div><h3>Recent battle history</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Battle</th><th>Score</th><th>Completed</th></tr></thead><tbody>'+attempts.slice(-50).reverse().map(a=>'<tr><td>'+escapeHTML(a.label)+'</td><td>'+Number(a.score)+'/'+Number(a.total)+'</td><td>'+escapeHTML(fmtDate(a.completedAt))+'</td></tr>').join('')+'</tbody></table></div></div>';
    }
    return pageHead('ADMIN ONLY','Student progress','Manage guest and registered accounts, study data and IP bans. Actions are recorded in the server audit log.')+accountSecurityCard()+
      '<div class="card card-pad"><div class="field"><label for="admin-search">Search username, display name or account ID</label><input id="admin-search" value="'+escapeHTML(adminSearch)+'"></div><button class="btn small" data-action="admin-search">Search</button>'+
      (adminError?'<p class="account-error">'+escapeHTML(adminError)+'</p>':adminRows===null?'<p>Loading accounts…</p>':'<div class="table-wrap"><table class="data-table"><thead><tr><th>Account</th><th>Type</th><th>Lessons</th><th>Attempts</th><th>Last active</th><th></th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+escapeHTML(r.display_name)+'<br><strong>'+escapeHTML(r.username?'@'+r.username:'Guest · '+r.display_name)+'</strong><br><small>'+escapeHTML(r.public_id)+'</small></td><td>'+(r.username?'Registered':'Guest')+'</td><td>'+Number(r.completed_count)+'/41</td><td>'+Number(r.attempts)+'</td><td>'+escapeHTML(fmtDate(r.last_seen_at))+'</td><td><button class="btn small secondary" data-action="admin-detail" data-target="'+escapeHTML(r.public_id)+'">View</button></td></tr>').join('')+'</tbody></table></div>')+
      '<div class="bank-pagination"><button class="btn secondary" data-action="admin-prev" '+(adminOffset===0?'disabled':'')+'>Previous</button><button class="btn secondary" data-action="admin-next" '+(rows.length<50?'disabled':'')+'>Next</button></div></div>'+detail+'<div class="card card-pad admin-actions"><h2 class="section-heading">IP bans</h2><p class="section-sub">Bans block cloud access for everyone sharing that IP. They do not remove accounts.</p><div class="field"><label for="ban-ip">IPv4 or IPv6 address</label><input id="ban-ip" placeholder="IP address"></div><button class="btn danger" data-action="admin-ban">Ban IP</button><div class="activity-list">'+(adminBans.length?adminBans.map(b=>'<div class="activity-item"><strong>'+escapeHTML(b.ip)+'</strong><button class="btn secondary small" data-action="admin-unban" data-ip="'+escapeHTML(b.ip)+'">Unban</button></div>').join(''):'<p class="muted">No banned IPs.</p>')+'</div></div>';
  }
  async function loadAdmin(offset=0){if(!account?.admin)return;const epoch=accountEpoch;adminOffset=Math.max(0,offset);adminError='';try{const r=await requestCloud('admin-list',{accountId:account.id,offset:adminOffset,search:adminSearch});if(epoch!==accountEpoch)return;adminRows=r.rows;const bans=await requestCloud('admin-bans',{accountId:account.id});if(epoch!==accountEpoch)return;adminBans=bans.rows;}catch(e){if(epoch!==accountEpoch)return;adminError=e.message;}if(route().parts[0]==='admin')render();}

  function render(){
    const r=route(); const p=r.parts; let content=''; let active='/dashboard'; let crumb='Overview';
    if(checkingSession){updateSidebar('');setTopbar('','Connecting');$('#app-content').innerHTML=pageHead('WELCOME','Restoring your session','Checking your secure account session.');return;}
    if(!account&&!offlineMode&&p[0]!=='leaderboards'){
      updateSidebar('');setTopbar('','Welcome');
      if(sessionCheckError){$('#app-content').innerHTML=pageHead('WELCOME','Could not check your session',escapeHTML(sessionCheckError),btn('Retry session','account-retry')+' '+btn('Choose account','account-open','secondary')+' '+btn('Study offline','account-offline','ghost'));return;}
      $('#app-content').innerHTML=pageHead('WELCOME','Choose your account','Sign in or enter a guest username to study.',btn('Choose account','account-open'));if(!$('#account-dialog').open)showAccount('welcome');return;
    }
    if(p[0]==='dashboard'||!p.length){active='/dashboard';crumb='Overview';content=renderDashboard();}
    else if(p[0]==='groups'){active='/groups';crumb='Study groups';content=renderGroups(p[1]);}
    else if(p[0]==='lab'){active='/lab';crumb='Study Lab';content=renderLab();}
    else if(p[0]==='courses'){active='/courses';crumb='Course library';content=renderCourses(p[1]);}
    else if(p[0]==='study'){active='/study';crumb='Smart Study';content=renderStudy();}
    else if(p[0]==='campaign'){active='/campaign';crumb='Syllabus Quest';content=renderCampaign();}
    else if(p[0]==='module'){active=`/module/${p[1]}`;const m=byModule(p[1]);crumb=m?`Module ${m.roman}`:'Module';content=m?renderModule(m):emptyState('◇','Module not found','Choose a module from the campaign map.',btn('Open campaign','go-campaign'));}
    else if(p[0]==='lesson'){active=`/module/${(byTopic(p[1])||{}).moduleId||'m1'}`;const t=byTopic(p[1]);crumb=t?.title||'Lesson';content=t?renderLesson(t):emptyState('▤','Topic not found','Choose a topic from a module.',btn('Open campaign','go-campaign'));}
    else if(p[0]==='battle'){active=state.activeBattle?.kind==='notes'?'/notes':state.activeBattle?.kind==='mistakes'?'/mistakes':'/bank';crumb='Battle in progress';content=renderBattle();}
    else if(p[0]==='result'){active='/history';crumb='Battle results';content=renderResult(p[1]);}
    else if(p[0]==='practice'){active='/bank';crumb='Question Bank';content=renderQuestionBank();}
    else if(p[0]==='leaderboards'){active='/leaderboards';crumb='Leaderboards';content=renderLeaderboard();}
    else if(p[0]==='admin'){active='/admin';crumb='Administration';content=renderAdmin();}
    else if(p[0]==='notes'){active='/notes';crumb='Notes Questions';content=renderNotes();}
    else if(p[0]==='bank'){active='/bank';crumb='Question Bank';content=renderQuestionBank();}
    else if(p[0]==='verified'){active='/mock';crumb='Verified assessment';content=renderVerified();}
    else if(p[0]==='mock'){active='/mock';crumb='Final Mock Exam';content=renderMock();}
    else if(p[0]==='history'){active='/history';crumb='Battle History';content=renderHistory();}
    else if(p[0]==='mistakes'){active='/mistakes';crumb='Mistake Review';content=renderMistakes();}
    else if(p[0]==='analytics'){active='/analytics';crumb='Progress & Analytics';content=renderAnalytics();}
    else if(p[0]==='papers'){active='/papers';crumb='Question Paper Analysis';content=renderPapers();}
    else if(p[0]==='settings'){active='/settings';crumb='Settings & backup';content=renderSettings();}
    else {active='/dashboard';crumb='Overview';content=renderDashboard();}
    updateSidebar(active);const badge=$('#mistake-count');if(badge){const n=latestMistakes().length;badge.textContent=n;badge.hidden=!n;}setTopbar(crumb);$('#app-content').innerHTML=content;document.documentElement.dataset.theme=state.theme==='dark'?'dark':'light';syncTimer();
  }

  function renderDashboard(){
    const prog=overallProgress(),stats=getAnsweredStats(),mistakes=latestMistakes();
    const continueTopic=allTopics.find(t=>!state.lessons[t.id]?.completed)||allTopics[0];
    const recent=[...state.attempts].slice(-4).reverse();
    const continueCard=state.activeBattle?`<div class="continue-card card"><div class="continue-icon">⚔</div><div class="continue-copy"><div class="eyebrow">PICK UP WHERE YOU LEFT OFF</div><h3>${escapeHTML(state.activeBattle.label)}</h3><p>${state.activeBattle.questionIds.length} questions · ${Object.keys(state.activeBattle.answers||{}).filter(k=>(state.activeBattle.answers[k]||[]).length).length} answered</p></div>${btn('Continue battle','continue-battle','small')}</div>`:`<div class="continue-card card"><div class="continue-icon">▤</div><div class="continue-copy"><div class="eyebrow">CONTINUE LEARNING</div><h3>${escapeHTML(continueTopic.title)}</h3><p>Module ${continueTopic.moduleRoman} · Topic ${continueTopic.number} · ${state.lessons[continueTopic.id]?.completed?'Replay lesson':'Not completed yet'}</p></div><button class="btn small" data-action="open-topic" data-topic="${continueTopic.id}">${state.lessons[continueTopic.id]?.completed?'Replay':'Continue'} <span>→</span></button></div>`;
    const modCards=modules.map(m=>{const p=moduleProgress(m);return `<div class="card module-card"><div class="module-card-top"><div class="module-symbol">${m.roman}</div><span class="pill ${p.done===p.total?'green':p.done?'primary':''}">${p.done===p.total?'Completed':p.done?'In progress':'Not started'}</span></div><h3>${escapeHTML(m.title)}</h3><p>${escapeHTML(m.description)}</p><div class="module-meta"><span>${p.done}/${p.total} topics</span><span>${m.hours} experiential hrs</span></div>${progressBar(p.pct,p.pct===100)}<div class="module-card-foot"><span class="tiny muted">${p.pct}% complete</span><button class="btn ghost small" data-action="open-module" data-module="${m.id}">Open module →</button></div></div>`;}).join('');
    return `${`<section class="hero"><div><div class="hero-kicker">2025CSET202 · YOUR STUDY CAMPAIGN</div><h1>Your 40/40 journey<br>starts here.</h1><p>Learn one topic at a time, test what you know in a battle, and clear all four modules before the final 40-mark quest.</p><div class="hero-actions"><button class="btn" data-action="go-campaign">Start Syllabus Quest <span>→</span></button><button class="btn secondary" data-action="go-practice">Practice MCQs</button></div></div><div class="hero-progress"><div class="hero-ring" style="--pct:${prog.pct}%"><div class="hero-ring-inner"><strong>${prog.pct}%</strong><small>SYLLABUS CLEARED</small></div></div><div class="hero-progress-label">${prog.done} of ${prog.total} topics completed</div></div></section>`}
      <div class="grid grid-4" style="margin-top:17px"><div class="card stat-card"><div class="stat-top"><span class="stat-label">Topics completed</span><span class="stat-icon">▤</span></div><div class="stat-value">${prog.done}<span class="muted" style="font-size:14px">/${prog.total}</span></div><div class="stat-detail">Across all four modules</div></div><div class="card stat-card"><div class="stat-top"><span class="stat-label">Questions attempted</span><span class="stat-icon">⚡</span></div><div class="stat-value">${stats.attempted}</div><div class="stat-detail">${stats.correct} correct answers</div></div><div class="card stat-card"><div class="stat-top"><span class="stat-label">Answer accuracy</span><span class="stat-icon">◎</span></div><div class="stat-value">${stats.accuracy===null?'—':stats.accuracy+'%'}</div><div class="stat-detail">Based on submitted answers</div></div><div class="card stat-card"><div class="stat-top"><span class="stat-label">XP earned</span><span class="stat-icon">✦</span></div><div class="stat-value">${state.xp}</div><div class="stat-detail">Lessons and battles completed</div></div></div>
      ${renderStudySummary()}
      ${renderActivityDashboard()}
      <div class="card review-callout"><div><strong>Review mistakes</strong><p>${mistakes.length?mistakes.length+' questions need another look.':'Your latest incorrect answers will appear here.'}</p></div><button class="btn ${mistakes.length?'':'secondary'}" data-action="go-mistakes">${mistakes.length?'Review '+mistakes.length+' mistakes':'Open review'} →</button></div>
      <div class="dashboard-lower"><div>${continueCard}<div class="module-section"><div class="section-head-row"><div><h2 class="section-heading">Your campaign map</h2><p class="section-sub">Four modules. One topic at a time.</p></div><button class="btn ghost small" data-action="go-campaign">View all →</button></div><div class="grid grid-2">${modCards}</div></div></div><div><div class="section-head-row"><div><h2 class="section-heading">Quick actions</h2><p class="section-sub">Jump straight into your next task.</p></div></div><div class="quick-links"><button class="quick-link" data-action="go-practice"><span>⚡</span>Question Bank</button><button class="quick-link" data-action="go-mock"><span>▤</span>40-mark mock</button><button class="quick-link" data-action="go-mistakes"><span>◎</span>Review mistakes <b>${mistakes.length||''}</b></button><button class="quick-link" data-action="go-analytics"><span>▥</span>My progress</button></div><div class="card card-pad" style="margin-top:15px"><div class="section-head-row"><div><h3 class="section-heading">Recent battles</h3><p class="section-sub">Your latest submitted attempts</p></div><button class="btn ghost small" data-action="go-history">All →</button></div>${recent.length?`<div class="activity-list">${recent.map(a=>`<div class="activity-item"><div class="activity-dot">⚔</div><div style="flex:1;min-width:0"><strong>${escapeHTML(a.label)}</strong><small>${fmtDate(a.completedAt)}</small></div><span class="pill ${a.percentage>=70?'green':'amber'}">${a.score}/${a.total}</span></div>`).join('')}</div>`:`<div class="tiny muted" style="padding:12px 0">No battles submitted yet. Your first score will appear here.</div>`}</div></div></div>
      <div class="module-section card card-pad"><div class="section-head-row"><div><h2 class="section-heading">Achievements</h2><p class="section-sub">Earned only when you actually complete the milestone.</p></div><span class="pill">${achievementList().filter(a=>a.earned).length}/${achievementList().length} unlocked</span></div>${achievementList().map(a=>`<span class="achievement ${a.earned?'earned':''}" title="${escapeHTML(a.desc)}">${a.earned?'✦':'◇'} ${escapeHTML(a.name)}</span>`).join('')}</div>
      <div class="notice" style="margin-top:16px"><strong>Practice bank:</strong> ${questions.length} questions currently available — ${DATA.counts.sourceQuestions} extracted from your two uploaded note files and ${DATA.counts.aiQuestions} AI-generated practice questions. Generated questions are not previous-year questions.</div>`;
  }






  async function loadGroups(){
    if(!account?.username||route().parts[0]!=='groups')return;
    const id=route().parts[1],epoch=accountEpoch,seq=++groupRequest;groupError='';
    try{
      const r=await requestCloud(id?'group-get':'groups-list',{accountId:account.id,...(id?{groupId:id}:{})});
      if(epoch!==accountEpoch||seq!==groupRequest)return;
      if(id)groupData=r.group;else{groupRows=r.groups;const courses=await requestCloud('courses-list',{accountId:account.id});if(epoch!==accountEpoch||seq!==groupRequest)return;groupCourses=courses.courses;}
    }catch(e){if(epoch!==accountEpoch||seq!==groupRequest)return;groupError=e.message;}
    if(route().parts[0]==='groups'&&route().parts[1]===id)render();
  }
  function renderGroups(id){
    const head=pageHead('LEARN TOGETHER','Study groups','Create an invite-only study group or join classmates. Joining shares your current topic-completion count with members. If your public name is off, members see Private learner rather than your username.');
    if(!account?.username)return head+emptyState('◇','Registered account required','Sign in or upgrade your guest account to create or join a private study group.',btn('Account options','account-open','secondary'));
    const err=groupError?'<div class="notice warning">'+escapeHTML(groupError)+'</div>':'';
    if(id){
      if(groupData?.id!==id)return head+err+'<p class="muted">Loading group…</p><button class="btn secondary" data-route="/groups">Back to groups</button>';
      const g=groupData,total=Number(g.total)||0;
      return pageHead('INVITE-ONLY STUDY GROUP',escapeHTML(g.name),escapeHTML(g.course)+' · '+g.members.length+' members','<button class="btn secondary" data-route="/groups">Back to groups</button> <button class="btn secondary" data-route="'+(g.courseId?'/courses/'+escapeHTML(g.courseId):'/campaign')+'">Open course</button>')+err+
       `<section class="card card-pad"><div class="section-head-row"><div><h2 class="section-heading">Group progress</h2><p class="section-sub">Study completion only. This is not a verified competitive leaderboard.</p></div><button class="btn small secondary" data-action="group-refresh">Refresh</button></div>${g.members.map(m=>`<div class="smart-topic"><div><strong>${escapeHTML(m.name)}</strong><small>${Number(m.completed)||0} / ${total} topics</small></div><div>${progressBar(total?Math.round(100*Number(m.completed)/total):0)}</div></div>`).join('')}</section>${g.owner?`<section class="card card-pad custom-module"><h2 class="section-heading">Invite classmates</h2><p class="section-sub">Invite codes expire in 7 days. Generating a new code invalidates the old one, but existing members stay.</p>${groupInvite?.id===id?`<div class="notice"><strong>Copy this invite code now</strong><p class="custom-notes"><code>${escapeHTML(groupInvite.code)}</code></p><button class="btn small secondary" data-action="group-copy">Copy invite</button></div>`:''}<button class="btn secondary" data-action="group-rotate">Generate new invite</button> <button class="btn danger" data-action="group-archive">Archive group</button></section>`:'<section class="card card-pad custom-module"><p>You can stop sharing your progress by leaving the group.</p><button class="btn danger" data-action="group-leave">Leave group</button></section>'}`;
    }
    return head+err+`<div class="grid grid-2"><section class="card card-pad"><h2 class="section-heading">Create a group</h2><p class="section-sub">For a course you and your classmates are studying. Maximum 3 active owned groups.</p><div class="field smart-plan-fields"><label for="group-name">Group name</label><input id="group-name" maxlength="70" placeholder="Semester study group"></div><div class="field"><label for="group-course">Course</label><select id="group-course"><option value="original">Engineering Reports</option>${groupCourses.map(c=>`<option value="${escapeHTML(c.id)}">${escapeHTML(c.title)} · ${escapeHTML(c.university)}</option>`).join('')}</select></div><button class="btn" data-action="group-create">Create private group</button></section>
    <section class="card card-pad"><h2 class="section-heading">Join a group</h2><p class="section-sub">Ask the owner for their invitation. Only members can view the group's progress.</p><div class="field smart-plan-fields"><label for="group-code">Invite code</label><input id="group-code" maxlength="48" autocomplete="off" placeholder="48-character invitation"></div><button class="btn" data-action="group-join">Join group</button></section></div><section class="card card-pad custom-module"><h2 class="section-heading">My groups</h2>${groupRows===null?'<p>Loading groups…</p>':groupRows.length?groupRows.map(g=>`<div class="topic-row"><div class="topic-info"><strong>${escapeHTML(g.name)}</strong><small>${escapeHTML(g.course)} · ${g.owner?'Owner':'Member'}</small></div><button class="btn small secondary" data-route="/groups/${escapeHTML(g.id)}">Open</button></div>`).join(''):'<p class="muted">No groups joined yet.</p>'}</section>`;
  }
  async function groupAction(action,el){
    if(!account?.username||groupBusy)return;
    const epoch=accountEpoch,id=route().parts[1],body={accountId:account.id};let endpoint;
    if(action==='group-create'){endpoint=action;body.name=$('#group-name')?.value;body.courseId=$('#group-course')?.value;}
    else if(action==='group-join'){endpoint=action;body.inviteCode=$('#group-code')?.value.trim();if(!confirm('Join and share your topic-completion count with this group?'))return;}
    else if(['group-rotate','group-leave','group-archive'].includes(action)){endpoint=action;body.groupId=id;if(!id)return;if(action!=='group-rotate'&&!confirm(action==='group-archive'?'Archive this group for all members? Existing study progress remains.':'Leave this group and stop sharing progress?'))return;}
    else return;
    groupBusy=true;el.disabled=true;
    try{const r=await requestCloud(endpoint,body);if(epoch!==accountEpoch)return;
      if(r.inviteCode)groupInvite={id:r.id||id,code:r.inviteCode};
      if(r.id){go('/groups/'+r.id);return;}
      if(action==='group-rotate'){render();return;}
      groupInvite=null;groupData=null;go('/groups');
    }catch(e){if(epoch===accountEpoch)toast(e.message,'error');}
    finally{if(epoch===accountEpoch)groupBusy=false;el.disabled=false;}
  }
  function copyStudyText(value){if(!value)return;if(navigator.clipboard?.writeText)navigator.clipboard.writeText(value).then(()=>toast('Copied.','success')).catch(()=>toast('Copy the displayed text manually.','error'));else toast('Copy the displayed text manually.','error');}

  function renderLab(){
    const docs=lab.normalizeDocs(state.labDocs),matches=lab.pyqMatches(docs,allTopics);
    return pageHead('SOURCE-BASED REVISION','Study Lab','Import plain-text notes or past-paper text. Search extracts matching source passages, not generated answers. Your documents stay on this browser, separate from cloud study data.')+
    `<section class="card card-pad lab-section"><h2 class="section-heading">Your sources</h2><p class="section-sub">Up to 6 files, 120,000 characters each. Supports TXT and Markdown. Copy text from PDFs or lecture slides if needed.</p><div class="form-grid smart-plan-fields"><div class="field"><label for="lab-kind">Document type</label><select id="lab-kind"><option value="notes">Lecture notes / syllabus</option><option value="pyq">Previous-year paper</option></select></div><div class="field"><label for="lab-file">Choose a text file</label><input type="file" id="lab-file" accept=".txt,.md,text/plain,text/markdown"></div><div class="field"><label for="lab-name">Or name pasted text</label><input id="lab-name" maxlength="120" placeholder="Module notes"></div><div class="field full"><label for="lab-paste">Paste source text</label><textarea id="lab-paste" rows="5" maxlength="120000"></textarea></div></div><button class="btn" data-action="lab-import">Add source</button>${docs.map(d=>`<div class="topic-row"><div class="topic-info"><strong>${escapeHTML(d.name)}</strong><small>${d.kind==='pyq'?'Past paper':'Notes'} · ${d.text.length} characters</small></div><button class="btn small secondary" data-action="lab-remove" data-doc="${escapeHTML(d.id)}">Remove</button></div>`).join('')}</section>
    <section class="card card-pad lab-section"><h2 class="section-heading">Ask your sources</h2><p class="section-sub">Keyword-based relevance search with source references. It does not invent answers when evidence is missing.</p><div class="field smart-plan-fields"><label for="lab-query">Question or topic</label><input id="lab-query" value="${escapeHTML(labQuery)}" maxlength="160" placeholder="e.g. Research methodology"></div><button class="btn" data-action="lab-search">Find evidence</button> <button class="btn secondary" data-action="lab-exercise">Generate recall exercises</button>${labQuery&&!labResults.length?'<p class="muted">No matching source passage found. Try a more specific term or add a source.</p>':''}${labResults.map(r=>`<article class="lab-result"><strong>${escapeHTML(r.name)} · passage ${r.index}</strong><p class="custom-notes">${escapeHTML(r.text)}</p></article>`).join('')}</section>
    <section class="card card-pad lab-section"><h2 class="section-heading">Recall practice</h2><p class="section-sub">Fill in the missing word from an actual source sentence. These are revision exercises, not predicted exam questions.</p>${labExercise.length?labExercise.map((q,i)=>`<article class="lab-result"><strong>${i+1}. ${escapeHTML(q.prompt)}</strong><p class="section-sub">${escapeHTML(q.source)} · passage ${q.index}</p><button class="btn small secondary" data-action="lab-reveal" data-index="${i}">${labRevealed.has(i)?'Hide':'Reveal'} answer</button>${labRevealed.has(i)?`<p><strong>${escapeHTML(q.answer)}</strong> · ${escapeHTML(q.excerpt)}</p>`:''}</article>`).join(''):'<p class="muted">Add notes and generate exercises to begin.</p>'}</section>
    <section class="card card-pad lab-section"><h2 class="section-heading">Past-paper topic matches</h2><p class="section-sub">Counts distinct uploaded past-paper files with overlapping Engineering Reports topic keywords. Review the source papers before making study decisions; these are not verified question counts or predictions.</p>${matches.length?matches.map(m=>`<div class="topic-row"><div class="topic-info"><strong>${escapeHTML(m.title)}</strong><small>${escapeHTML(m.papers.join(', '))}</small></div><span class="pill">${m.count} paper(s)</span><button class="btn small secondary" data-action="open-topic" data-topic="${escapeHTML(m.id)}">Study</button></div>`).join(''):'<p class="muted">No matching past-paper text yet.</p>'}</section>`;
  }
  async function importLab(){
    const epoch=accountEpoch,owner=storageKey,docs=lab.normalizeDocs(state.labDocs);
    if(docs.length>=lab.MAX_DOCS){toast('Remove a source before adding another.','error');return;}
    const file=$('#lab-file')?.files?.[0],kind=$('#lab-kind')?.value,name=file?.name||$('#lab-name')?.value||'Pasted notes';
    let source=$('#lab-paste')?.value||'';
    try{if(file){if(!/\.(txt|md)$/i.test(file.name)||file.size>lab.MAX_LENGTH*4)throw Error('Choose a bounded TXT or Markdown file.');source=await file.text();}
    if(epoch!==accountEpoch||owner!==storageKey)return;
    if(!source.trim()||source.length>lab.MAX_LENGTH||source.includes('\0'))throw Error('Source must contain 1–120,000 plain-text characters.');
    const current=lab.normalizeDocs(state.labDocs);if(current.length>=lab.MAX_DOCS)throw Error('Source limit reached.');if(current.some(d=>d.text===source&&d.kind===kind))throw Error('This source is already added.');
    state.labDocs=[...current,{id:'doc-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),name:name.slice(0,120),kind:kind==='pyq'?'pyq':'notes',text:source}];labResults=[];labExercise=[];labQuery='';labRevealed.clear();saveLocal();render();}
    catch(e){if(epoch===accountEpoch)toast(e.message,'error');}
  }

  function resetCourseView(){groupRows=null;groupData=null;groupCourses=[];groupError='';groupBusy=false;groupRequest++;groupInvite=null;courseFilter='';labQuery='';labResults=[];labExercise=[];labRevealed=new Set();courseData=null;courseRows=null;courseError='';courseBusy=false;courseRequest++;courseAnswers=new Map();}
  async function loadCourses(){
    if(!account||route().parts[0]!=='courses')return;
    const id=route().parts[1],epoch=accountEpoch,seq=++courseRequest;courseError='';
    try{const r=await requestCloud(id?'course-get':'courses-list',{accountId:account.id,...(id?{courseId:id}:{})});if(epoch!==accountEpoch||seq!==courseRequest)return;if(id)courseData=r.course;else courseRows=r.courses;}
    catch(e){if(epoch!==accountEpoch||seq!==courseRequest)return;courseError=e.message;}
    if(route().parts[0]==='courses'&&route().parts[1]===id)render();
  }
  function renderCourses(id){
    const head=pageHead('MULTI-COURSE LEARNING','Course library','The original Engineering Reports course and its competitive leaderboard are unchanged. Additional courses use independent study progress and open-book practice.');
    if(!account)return head+emptyState('▤','Sign in to access courses','New course content and progress require an online session.');
    const error=courseError?'<div class="notice warning">'+escapeHTML(courseError)+'</div>':'';
    if(id){
      if(courseData?.id!==id)return head+error+'<p class="muted">Loading course…</p><button class="btn secondary" data-route="/courses">Back to library</button>';
      const c=courseData,total=c.content.modules.reduce((n,m)=>n+m.topics.length,0);
      return pageHead(escapeHTML(c.university),escapeHTML(c.title),c.completed.length+' / '+total+' topics completed','<button class="btn secondary" data-route="/courses">Back to library</button> <button class="btn secondary" data-action="course-share">Copy course link</button>')+error+
        '<div class="card card-pad" style="margin-bottom:15px">'+progressBar(Math.round(100*c.completed.length/total))+'<p class="section-sub">Separate study progress · not part of verified competition</p></div>'+
        c.content.modules.map(m=>`<section class="card card-pad custom-module"><h2 class="section-heading">${escapeHTML(m.title)}</h2>${m.topics.map(t=>`<details class="custom-topic"><summary>${escapeHTML(t.title)} ${c.completed.includes(t.id)?'✓':''}</summary><p class="custom-notes">${escapeHTML(t.notes)}</p><button class="btn small secondary" data-action="course-mark" data-topic="${escapeHTML(t.id)}" ${c.completed.includes(t.id)?'disabled':''}>${c.completed.includes(t.id)?'Completed':'Mark complete'}</button>${t.questions.map(q=>{const key=c.id+':'+t.id+':'+q.id,selected=courseAnswers.get(key);return `<div class="custom-question"><strong>${escapeHTML(q.prompt)}</strong><div class="custom-options">${q.options.map((o,i)=>`<button class="option ${selected===i?'selected':''}" data-action="course-answer" data-topic="${escapeHTML(t.id)}" data-question="${escapeHTML(q.id)}" data-index="${i}">${escapeHTML(o)}</button>`).join('')}</div><p class="custom-feedback" data-feedback="${escapeHTML(key)}" aria-live="polite">${selected===undefined?'':(selected===q.correct?'Correct. ':'Incorrect. ')+escapeHTML(q.explanation)}</p></div>`;}).join('')}</details>`).join('')}</section>`).join('');
    }
    const example=JSON.stringify({title:'Example course',university:'Example university',modules:[{title:'Module 1',topics:[{title:'Topic 1',notes:'Write the lesson notes here.',questions:[{prompt:'Example question?',options:['Option A','Option B'],correct:0,explanation:'Explain why option A is correct.'}]}]}]},null,2);
    const builder=account.admin?`<section class="card card-pad custom-module"><h2 class="section-heading">Publish a course</h2><p class="section-sub">Provide content you own or have permission to share. Published courses are visible to all signed-in learners; their practice answers are not confidential. Publishing creates a new course without editing existing content.</p><form id="course-publish-form" class="account-form"><div class="field"><label for="course-json">Course JSON (correct uses zero-based option index)</label><textarea id="course-json" rows="12" required placeholder="${escapeHTML(example)}"></textarea></div><button type="button" class="btn secondary" data-action="course-template">Insert example template</button><div class="field"><label for="course-password">Current administrator password</label><input id="course-password" type="password" autocomplete="current-password" required></div>${account.mfaEnabled?'<div class="field"><label for="course-code">Authenticator or recovery code</label><input id="course-code" autocomplete="one-time-code" required></div>':''}<button class="btn" type="submit">Publish new course</button></form></section>`:'';
    const matching=(courseRows||[]).filter(c=>!courseFilter||((c.title+' '+c.university).toLowerCase().includes(courseFilter.toLowerCase())));
    return head+error+`<div class="card card-pad" style="margin-bottom:15px"><div class="field"><label for="course-filter">Find a course or university</label><input id="course-filter" value="${escapeHTML(courseFilter)}" maxlength="100" placeholder="Search courses"></div><button class="btn small secondary" data-action="course-filter">Search</button></div><div class="grid grid-2"><div class="card card-pad"><h2 class="section-heading">Engineering Reports and Research Publishing</h2><p>Original study campaign · 41 topics · 282 revision questions</p><button class="btn" data-route="/campaign">Open original course</button></div>${matching.map(c=>`<div class="card card-pad"><h2 class="section-heading">${escapeHTML(c.title)}</h2><p>${escapeHTML(c.university)} · ${Number(c.completed)||0} topics completed</p><button class="btn" data-route="/courses/${escapeHTML(c.id)}">Open course</button></div>`).join('')}</div>${courseRows===null?'<p class="muted">Loading additional courses…</p>':courseRows.length===0?'<p class="muted">No additional courses have been published yet.</p>':''}${builder}`;
  }
  async function publishCourse(e){
    e.preventDefault();if(courseBusy||!account?.admin)return;
    let course;try{course=JSON.parse($('#course-json').value);}catch{toast('Enter valid course JSON.','error');return;}
    if(!confirm('Publish this course to all signed-in learners?'))return;
    const epoch=accountEpoch,button=e.target.querySelector('button[type=submit]');courseBusy=true;button.disabled=true;
    const password=$('#course-password'),code=$('#course-code'),currentPassword=password.value,authCode=code?.value;password.value='';if(code)code.value='';
    try{const r=await requestCloud('course-publish',{accountId:account.id,course,currentPassword,code:authCode});if(epoch!==accountEpoch)return;toast('Course published.','success');go('/courses/'+r.id);}
    catch(e){if(epoch===accountEpoch)toast(e.message,'error');}
    finally{if(epoch===accountEpoch)courseBusy=false;button.disabled=false;}
  }

  function renderActivityDashboard(){
    const m=learning.activity(state),a=studyAnalysis();
    return `<div class="activity-dashboard"><section class="card card-pad activity-overview"><div class="section-head-row"><div><h2 class="section-heading">Your study activity</h2><p class="section-sub">Personal progress, not competitive points.</p></div><span class="pill primary">Level ${m.level} · ${escapeHTML(m.rank)}</span></div><div class="activity-stats"><div><strong>${m.streak}</strong><small>Day streak</small></div><div><strong>${m.longest}</strong><small>Best streak</small></div><div><strong>${m.xp}</strong><small>Personal XP</small></div></div>${progressBar(100*(m.xp%100)/100)}<p class="section-sub">${m.nextXP-m.xp} XP to next level</p><div class="study-heatmap" role="img" aria-label="Study activity over the last 84 days">${m.heatmap.map(d=>`<span class="heat-cell heat-${Math.min(4,d.count)}" title="${escapeHTML(d.date)}: ${d.count} study activities"></span>`).join('')}</div><div class="heat-legend"><span>Last 12 weeks</span><span>Less ■ ■ ■ ■ More</span></div></section>
    <section class="card card-pad"><div class="section-head-row"><div><h2 class="section-heading">Daily challenge</h2><p class="section-sub">10 questions selected from your current revision priorities.</p></div><span class="pill ${m.challengeDone?'green':'primary'}">${m.challengeDone?'Completed':'Available'}</span></div><button class="btn" data-action="daily-challenge">${m.challengeDone?'Practice again':'Start challenge'} →</button><h3 class="section-heading activity-week-heading">Last 7 days · answer accuracy</h3><div class="weekly-chart">${m.week.map(d=>`<div class="weekly-column"><span class="weekly-value">${d.accuracy===null?'—':d.accuracy+'%'}</span><div class="weekly-track"><div class="weekly-bar" style="height:${d.accuracy||0}%"></div></div><small>${escapeHTML(d.date.slice(5))}</small></div>`).join('')}</div><p class="section-sub">${a.mastered}/${a.rows.length} topics mastered. No-data days are shown as a dash.</p></section></div>`;
  }
  function studyAnalysis(){return learning.analyze(DATA,state);}
  function renderStudySummary(){
    const a=studyAnalysis(),next=a.ordered.find(t=>!t.mastered);
    return `<section class="card card-pad smart-summary"><div><div class="eyebrow">SMART STUDY</div><h2 class="section-heading">${next?'Next: '+escapeHTML(next.title):'All topics up to date'}</h2><p class="section-sub">${next?escapeHTML(next.reason):'Keep revising as reviews become due.'} · ${a.due} questions due</p></div><div class="smart-readiness"><strong>${a.readiness}%</strong><small>Readiness estimate</small></div><button class="btn" data-route="/study">Open Smart Study →</button></section>`;
  }
  function renderStudy(){
    const a=studyAnalysis(),p=learning.preferences(state.studyPlan),plan=learning.plan(a,p),top=a.ordered.filter(t=>!t.mastered).slice(0,5);
    const deadline=plan.valid?`${plan.available} study days before exam · ${plan.capacity>=plan.total?'Enough time for first-pass tasks':'Available time is below estimated first-pass workload'}`:'Choose a future exam date to generate a schedule.';
    return pageHead('PERSONALIZED REVISION','Smart Study','Recommendations use your actual revision answers and completed lessons. Readiness is a study indicator, not a predicted score or verified ranking.')+
    `<div class="grid grid-3 smart-metrics"><div class="card stat-card"><div class="stat-label">Readiness estimate</div><div class="stat-value">${a.readiness}%</div><div class="stat-detail">Lesson completion + correct question coverage</div></div><div class="card stat-card"><div class="stat-label">Mastered topics</div><div class="stat-value">${a.mastered}/${a.rows.length}</div><div class="stat-detail">Completed, sufficient accuracy and coverage, no overdue reviews</div></div><div class="card stat-card"><div class="stat-label">Questions due</div><div class="stat-value">${a.due}</div><button class="btn small" data-action="smart-revision">Start personalized revision</button> <button class="btn small secondary" data-action="adaptive-mock">Adaptive 40-mark mock</button></div></div>
    <section class="card card-pad"><div class="section-head-row"><div><h2 class="section-heading">Recommended next topics</h2><p class="section-sub">Incorrect and overdue answers first, then incomplete or under-practiced topics.</p></div></div>${top.length?top.map(t=>`<div class="topic-row"><div class="topic-info"><strong>${escapeHTML(t.title)}</strong><small>${escapeHTML(t.reason)} · ${t.attempted}/${t.total} distinct questions practiced</small></div><span class="pill">${t.mastery}%</span><button class="btn small secondary" data-action="open-topic" data-topic="${escapeHTML(t.id)}">Study</button></div>`).join(''):'<p>All topics up to date. Check back when reviews become due.</p>'}</section>
    <section class="card card-pad"><h2 class="section-heading">Exam planner</h2><p class="section-sub">Your exam settings stay on this device. A topic block is an estimated 25 minutes; adjust your pace as needed.</p><div class="form-grid smart-plan-fields"><div class="field"><label for="smart-date">Exam date</label><input id="smart-date" type="date" min="${learning.dayKey()}" value="${escapeHTML(p.examDate)}"></div><div class="field"><label for="smart-minutes">Daily study minutes (25–240)</label><input id="smart-minutes" type="number" min="25" max="240" value="${p.minutes}"></div><div class="field"><label for="smart-target">Target marks (out of 40)</label><input id="smart-target" type="number" min="1" max="40" value="${p.target}"></div></div><button class="btn" data-action="smart-plan">Save and generate plan</button><p class="section-sub">${escapeHTML(deadline)}${plan.valid?' · Target '+p.target+'/40':''}</p>${plan.days.map(d=>`<div class="smart-day"><strong>${escapeHTML(d.date)} · ${d.minutes} min</strong>${d.items.map(t=>`<div class="topic-row"><div class="topic-info"><strong>${escapeHTML(t.title)}</strong><small>${escapeHTML(t.reason)}</small></div><button class="btn small secondary" data-action="open-topic" data-topic="${escapeHTML(t.id)}">Study</button></div>`).join('')}</div>`).join('')}${plan.remaining?`<p class="notice">${plan.remaining} topics remain beyond the displayed schedule. Recalculate after studying or increase time if practical.</p>`:''}</section>
    <section class="card card-pad"><h2 class="section-heading">Topic mastery</h2><p class="section-sub">Mastery uses distinct current-bank answers, not repeated XP. Correct answers are recalculated from selected choices.</p>${a.rows.map(t=>`<div class="smart-topic"><div><strong>${escapeHTML(t.title)}</strong><small>${t.attempted}/${t.total} questions · ${t.accuracy===null?'Not tested':t.accuracy+'% accuracy'} · ${t.due} due</small></div><div>${progressBar(t.mastery,t.mastered)}<small>${t.mastery}% mastery</small></div></div>`).join('')}</section>`;
  }

  function renderCampaign(){
    const prog=overallProgress();
    return `${pageHead('THE FOUR-CHAPTER CAMPAIGN','Syllabus Quest','Follow the suggested order, but enter or replay any module whenever you want. No module is locked.')}
      <div class="card card-pad" style="margin-bottom:17px"><div class="section-head-row"><div><h2 class="section-heading">Campaign progress</h2><p class="section-sub">${prog.done} of ${prog.total} topic lessons completed</p></div><strong style="font-family:var(--display);font-size:24px">${prog.pct}%</strong></div>${progressBar(prog.pct,true)}</div>
      <div class="grid grid-2">${modules.map(m=>{const p=moduleProgress(m),best=bestScore('boss',m.id);return `<div class="card module-card"><div class="module-card-top"><div class="module-symbol">${m.roman}</div><span class="pill ${p.done===p.total?'green':p.done?'primary':''}">${p.done===p.total?'All lessons done':p.done?'In progress':'Ready when you are'}</span></div><h3>Module ${m.roman}: ${escapeHTML(m.title)}</h3><p>${escapeHTML(m.description)}</p><div class="module-meta"><span>${p.done}/${p.total} topics complete</span><span>${m.hours} hrs</span></div>${progressBar(p.pct,p.pct===100)}<div class="module-card-foot"><span class="tiny muted">${best?`Boss best: ${best.percentage}%`:'Boss battle available'}</span><button class="btn small" data-action="open-module" data-module="${m.id}">Enter module →</button></div></div>`;}).join('')}</div>
      <div class="notice" style="margin-top:17px">Suggested workflow: <strong>Learn a topic → complete its Topic Battle → continue to the next topic → take the Module Boss Battle → replay weak areas → Final 40-mark Mock.</strong></div>`;
  }

  function renderModule(m){
    const p=moduleProgress(m),best=bestScore('boss',m.id),isCleared=p.done===p.total&&best&&best.percentage>=70;
    return `${pageHead(`MODULE ${m.roman} · ${m.hours} EXPERIENTIAL HOURS`,m.title,m.description,`<button class="btn" data-action="boss-battle" data-module="${m.id}">⚔ ${best?'Replay':'Start'} Boss Battle</button>`)}
      <div class="grid grid-3" style="margin-bottom:16px"><div class="card stat-card"><div class="stat-label">Lesson progress</div><div class="stat-value">${p.done}/${p.total}</div><div class="stat-detail">Topics completed</div>${progressBar(p.pct)}</div><div class="card stat-card"><div class="stat-label">Module boss battle</div><div class="stat-value">${best?best.percentage+'%':'—'}</div><div class="stat-detail">${best?`Best score ${best.score}/${best.total}`:'Not attempted yet'}</div></div><div class="card stat-card"><div class="stat-label">Module status</div><div class="stat-value" style="font-size:20px">${isCleared?'Cleared':p.pct===100?'Ready for boss':'In progress'}</div><div class="stat-detail">${isCleared?'Boss score at least 70%':'Complete lessons and battle to clear'}</div></div></div>
      <div class="grid module-layout" style="align-items:start"><div class="card"><div class="card-pad" style="padding-bottom:9px"><div class="section-head-row" style="margin:0"><div><h2 class="section-heading">Topic pathway</h2><p class="section-sub">Every topic has a slide lesson and a matching MCQ battle.</p></div><span class="pill primary">${m.topics.length} topics</span></div></div>${m.topics.map(t=>{const done=!!state.lessons[t.id]?.completed;const qs=questions.filter(q=>q.topicId===t.id).length;return `<div class="topic-row"><div class="topic-num ${done?'done':''}">${done?'✓':String(t.number).padStart(2,'0')}</div><div class="topic-info"><strong>${escapeHTML(t.title)}</strong><small>${qs} questions · ${t.slides.length} lesson slides · ${done?'Lesson completed':'Lesson not completed'}</small></div><div class="topic-actions"><button class="btn secondary small" data-action="open-topic" data-topic="${t.id}">${done?'Replay':'Learn'}</button><button class="btn ghost small" data-action="topic-battle" data-topic="${t.id}">Battle</button></div></div>`;}).join('')}</div>
      <div class="card card-pad"><div class="section-head-row"><div><h2 class="section-heading">Quick revision notes</h2><p class="section-sub">Condensed companion notes from your Revision Short Notes file.</p></div></div><div class="quick-revision slide-content">${m.shortRevisionHtml}</div></div></div>
      <div class="notice" style="margin-top:16px">Replay is unlimited. Replaying lessons and battles never deletes your best scores or previous attempts.</div>`;
  }

  function renderLesson(t){
    const m=byModule(t.moduleId),slides=t.slides;let idx=Number(state.lessonPositions[t.id]||0);idx=Math.max(0,Math.min(slides.length-1,idx));const s=slides[idx];const pct=Math.round((idx+1)/slides.length*100);const completed=!!state.lessons[t.id]?.completed;
    const nav=slides.map((x,i)=>`<div class="slide-nav-item ${i===idx?'active':''}" data-action="lesson-goto" data-topic="${t.id}" data-slide="${i}"><span>${i+1}</span><span>${escapeHTML(x.title)}</span></div>`).join('');
    const final=idx===slides.length-1;
    return `<div class="lesson-shell">${pageHead(`MODULE ${m.roman} · TOPIC ${t.number}`,t.title,`Learn the concept in short slides, then test yourself in a topic-specific battle. ${completed?'This lesson is already marked complete — replay freely.':''}`,`<button class="btn secondary" data-action="open-module" data-module="${m.id}">← Module overview</button>`)}
      <div class="lesson-topline"><span class="pill primary">${escapeHTML(m.title)}</span><div class="lesson-progress"><div class="lesson-progress-label"><span>Slide ${idx+1} of ${slides.length}</span><span>${pct}%</span></div>${progressBar(pct)}</div><span class="pill ${completed?'green':'amber'}">${completed?'Lesson completed':'In progress'}</span></div>
      <div class="lesson-grid"><article class="card slide-card"><div class="slide-overline">${s.kind==='revision'?'QUICK REVISION':s.kind==='battle'?'READY FOR THE BATTLE':'LEARNING SLIDE'} · ${String(idx+1).padStart(2,'0')}</div><h2 class="slide-title">${escapeHTML(s.title)}</h2><div class="slide-content">${s.html}</div>
        <div class="lesson-controls"><button class="btn secondary" data-action="lesson-prev" data-topic="${t.id}" ${idx===0?'disabled':''}>← Previous</button><div class="right">${final?`<button class="btn secondary" data-action="mark-lesson" data-topic="${t.id}">${completed?'✓ Completed':'Mark lesson complete'}</button><button class="btn" data-action="topic-battle" data-topic="${t.id}">Start Topic Battle ⚔</button><button class="btn secondary" data-action="verify-start" data-scope="${t.id}">Verify topic</button>`:`<button class="btn" data-action="lesson-next" data-topic="${t.id}">Next slide →</button>`}</div></div>
      </article><aside class="card slide-nav"><h4>LESSON CONTENTS</h4>${nav}<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:12px"><div class="tiny muted" style="line-height:1.7">Source: Comprehensive Detailed Notes and Revision Short Notes. Content is organized from the uploaded course material.</div><button class="btn secondary small" style="width:100%;margin-top:10px" data-action="topic-battle" data-topic="${t.id}">Replay topic battle</button></div></aside></div></div>`;
  }

  function getBattleQuestions(b){return (b.questionIds||[]).map(id=>qById(id)).filter(Boolean);}
  function renderBattle(){
    const b=state.activeBattle;if(!b)return `${pageHead('PRACTICE MODE','No active battle','Start a topic battle, module boss battle or question bank run.')}${emptyState('⚔','No battle in progress','Choose a topic or start a practice set. Your submitted scores will be saved in Battle History.',btn('Open Question Bank','go-practice'))}`;
    const qs=getBattleQuestions(b);if(!qs.length)return emptyState('⚔','Question set unavailable','The active question set could not be restored.',btn('Open Question Bank','go-practice'));
    const idx=Math.max(0,Math.min(qs.length-1,b.current||0));const q=qs[idx];const selected=b.answers?.[q.id]||[];const answered=Object.values(b.answers||{}).filter(a=>a?.length).length;const flags=b.flags||[];
    const options=q.options.map((o,i)=>`<button class="option ${selected.includes(i)?'selected':''}" data-action="select-option" data-index="${i}" data-question="${q.id}"><span class="option-letter">${String.fromCharCode(65+i)}</span><span>${escapeHTML(o)}</span>${selected.includes(i)?'<span style="margin-left:auto;color:var(--primary);font-weight:800">✓</span>':''}</button>`).join('');
    const map=qs.map((x,i)=>`<button class="map-number ${i===idx?'current':''} ${(b.answers?.[x.id]||[]).length?'answered':''} ${flags.includes(x.id)?'flagged':''}" data-action="battle-goto" data-index="${i}" title="Question ${i+1}">${i+1}</button>`).join('');
    const remaining=qs.length-answered;
    const run=b.kind==='bank'||b.kind==='notes';
    if(run)return `<div class="run-shell"><div class="section-head-row"><div><h1 class="page-title">${escapeHTML(b.label)}</h1><p class="page-description">Question ${idx+1} of ${qs.length} · ${answered} answered · saved on this device</p></div><button class="btn secondary small" data-action="${b.kind==='notes'?'go-notes':'go-bank'}">Save & leave</button></div>${progressBar(answered/qs.length*100,true)}<section class="card question-card run-card"><div class="question-meta"><span class="pill primary">${idx+1} / ${qs.length}</span><span class="pill">${q.sourceKind==='notes'?'From notes':'AI practice'}</span><span class="pill">${q.type==='multiple'?'Select all that apply':'Choose one answer'}</span></div><h2 class="question-prompt">${escapeHTML(q.prompt)}</h2><div class="option-list">${options}</div><div class="question-footer run-footer"><button class="btn secondary" data-action="battle-prev" ${idx===0?'disabled':''}>← Previous</button>${idx===qs.length-1?'<button class="btn" data-action="submit-battle">Finish run →</button>':'<button class="btn" data-action="battle-next">Next →</button>'}</div></section><details class="card card-pad run-navigator"><summary>Question navigator · ${remaining} unanswered</summary><div class="question-map">${map}</div><button class="btn secondary small" data-action="battle-review">Find unanswered</button> <button class="btn secondary small" data-action="submit-battle">End run & submit</button></details></div>`;
    return `<div class="battle-header"><div><div class="eyebrow">${b.kind==='topic'?'TOPIC BATTLE':b.kind==='boss'?'MODULE BOSS BATTLE':b.kind==='mock'?'FINAL EXAMINATION':b.kind==='mistakes'?'MISTAKE RETRY':'QUESTION PRACTICE'} · AI-GENERATED / NOTES PRACTICE</div><h1 class="page-title" style="font-size:23px">${escapeHTML(b.label)}</h1><p class="page-description">${answered}/${qs.length} answered · ${flags.length} flagged for review · Answers stay hidden until submission.</p></div><span class="pill primary">${qs.length} questions</span>${b.timeLimitSeconds?`<span class="pill amber" id="battle-timer" data-timer="${b.timeLimitSeconds}">Time remaining</span>`:`<span class="pill">Untimed</span>`}</div>
      <div class="battle-layout"><section class="card question-card"><div class="question-meta"><span class="question-number">QUESTION ${idx+1} / ${qs.length}</span><span class="pill">${q.type==='multiple'?'Select all that apply':q.type==='truefalse'?'True / False':q.type==='not-except'?'NOT / EXCEPT':q.type==='scenario'?'Scenario':q.type==='statement'?'Statement':q.type==='assertion-reason'?'Assertion & Reason':q.type==='match'?'Match the following':q.type==='sequence'?'Sequence / Order':q.type==='fill-blank'?'Fill in the blank':'Single answer'}</span><span class="pill ${q.difficulty==='Advanced'?'red':q.difficulty==='Foundation'?'green':'amber'}">${escapeHTML(q.difficulty)}</span><span class="pill ${q.sourceKind==='ai'?'primary':'green'}">${q.sourceKind==='ai'?'AI practice':'From notes'}</span></div><h2 class="question-prompt">${escapeHTML(q.prompt)}</h2><p class="tiny muted" style="margin:-7px 0 13px">${q.type==='multiple'?'Choose every correct option. Exact-match scoring is used.':'Choose one answer.'}</p><div class="option-list">${options}</div><div class="question-footer"><button class="btn ghost small" data-action="toggle-flag" data-question="${q.id}">${flags.includes(q.id)?'⚑ Remove flag':'⚐ Flag for review'}</button><div style="display:flex;gap:7px"><button class="btn secondary small" data-action="battle-prev" ${idx===0?'disabled':''}>← Prev</button><button class="btn small" data-action="battle-next" ${idx===qs.length-1?'disabled':''}>Next →</button></div></div></section>
      <aside class="card question-side"><div class="question-side-head"><h3>Answer sheet</h3><span class="answer-count">${answered}/${qs.length}</span></div><div class="progress-track" style="margin-top:10px"><div class="progress-fill green" style="width:${answered/qs.length*100}%"></div></div><div class="question-map">${map}</div><div class="map-legend"><span><i class="legend-dot answered"></i>Answered</span><span><i class="legend-dot flagged"></i>Flagged</span><span><i class="legend-dot"></i>Unanswered</span></div><div class="battle-side-actions"><button class="btn secondary" data-action="battle-review">Review unanswered (${remaining})</button><button class="btn" data-action="submit-battle">Submit battle</button></div><p class="tiny muted" style="line-height:1.7;margin:12px 0 0">You can move between questions and change answers until you submit.</p></aside></div>`;
  }

  function renderResult(id){
    const a=state.attempts.find(x=>x.id===id);if(!a)return emptyState('▤','Result not found','This attempt may have been removed from local storage.',btn('Open Battle History','go-history'));
    const answered=a.answers.filter(x=>x.selected?.length).length,wrong=a.answers.filter(x=>x.selected?.length&&!x.correct).length,unanswered=a.total-answered;
    const reviews=a.answers.map((x,i)=>({x,i})).sort((a,b)=>Number(a.x.correct)-Number(b.x.correct)).map(({x,i})=>{const q=qById(x.questionId);if(!q)return '';const your=x.selected?.length?x.selected.map(n=>q.options[n]).join('; '):'Not answered';const correct=q.correct.map(n=>q.options[n]).join('; ');return `<div class="review-question"><div class="question-meta"><span class="pill ${x.correct?'green':x.selected?.length?'red':'amber'}">${x.correct?'Correct':x.selected?.length?'Incorrect':'Unanswered'}</span><span class="pill">Q${i+1}</span><span class="pill">${escapeHTML(moduleTopicLabel(q.topicId))}</span></div><h4>${escapeHTML(q.prompt)}</h4><p class="review-line"><strong>Your answer:</strong> ${escapeHTML(your)}</p><p class="review-line"><strong>Correct answer:</strong> ${escapeHTML(correct)}</p><div class="explanation"><strong>Explanation:</strong> ${escapeHTML(q.explanation)}<br><span class="muted">Source: ${escapeHTML(q.source||'AI-generated practice')}</span></div></div>`;}).join('');
    return `${pageHead('BATTLE COMPLETE','Your results are in',`${escapeHTML(a.label)} · ${fmtDate(a.completedAt)}`,`<button class="btn secondary" data-action="go-history">Battle history</button><button class="btn" data-action="go-mistakes">Review ${latestMistakes().length} mistakes →</button>`)}
      <div class="result-hero"><div><div class="eyebrow" style="color:#b9b7ff">FINAL SCORE</div><div class="result-score">${a.score}<span style="font-size:19px;color:#c6c9e6">/${a.total}</span></div><p>${a.percentage>=80?'Excellent work. Keep this level consistent.':a.percentage>=60?'Good progress. Review the explanations and strengthen weak areas.':'Use the review below to rebuild the concepts, then replay the battle.'}</p></div><div style="display:flex;gap:9px;flex-wrap:wrap"><div class="result-stat"><strong>${a.percentage}%</strong><small>Accuracy</small></div><div class="result-stat"><strong>${fmtDuration(a.durationSeconds)}</strong><small>Time taken</small></div></div></div>
      <div class="grid grid-4" style="margin-top:14px"><div class="card stat-card"><div class="stat-label">Answered</div><div class="stat-value">${answered}</div></div><div class="card stat-card"><div class="stat-label">Correct</div><div class="stat-value" style="color:var(--green)">${a.score}</div></div><div class="card stat-card"><div class="stat-label">Incorrect</div><div class="stat-value" style="color:var(--red)">${wrong}</div></div><div class="card stat-card"><div class="stat-label">Unanswered</div><div class="stat-value">${unanswered}</div></div></div>
      <div class="section-head-row" style="margin-top:25px"><div><h2 class="section-heading">Answer-by-answer review</h2><p class="section-sub">Correct answers and explanations are shown only after submission.</p></div><span class="pill primary">${a.total} reviewed</span></div><div>${reviews}</div>
      <div class="page-header-actions" style="margin-top:18px"><button class="btn" data-action="replay-attempt" data-attempt="${escapeHTML(a.id)}">↻ Replay this battle</button>${wrong?`<button class="btn secondary" data-action="retry-wrong" data-attempt="${a.id}">Retry ${wrong} incorrect</button>`:''}<button class="btn secondary" data-action="go-practice">Practice more</button></div>`;
  }

  function readBankFilters(){
    bankForm={module:$('#bank-module')?.value||'all',topic:$('#bank-topic')?.value||'all',difficulty:$('#bank-difficulty')?.value||'all',type:$('#bank-type')?.value||'all',query:($('#bank-query')?.value||'').trim()};
  }
  function renderQuestionBank(){
    const filtered=filterQuestions(bankForm), pageSize=12, pages=Math.max(1,Math.ceil(filtered.length/pageSize));
    bankPage=Math.min(Math.max(0,bankPage),pages-1);
    const levels=[['Foundation','Easy'],['Intermediate','Medium'],['Advanced','Hard']];
    const types={single:'Single answer',multiple:'Select all that apply',truefalse:'True / False',scenario:'Scenario',statement:'Statement','not-except':'NOT / EXCEPT','assertion-reason':'Assertion & Reason',match:'Match the following',sequence:'Sequence / Order','fill-blank':'Fill in the blank'};
    const option=(value,label,current)=>`<option value="${escapeHTML(value)}" ${current===value?'selected':''}>${escapeHTML(label)}</option>`;
    const cards=filtered.slice(bankPage*pageSize,(bankPage+1)*pageSize).map((q,i)=>`<article class="card bank-card"><div class="question-meta"><span class="pill primary">#${bankPage*pageSize+i+1}</span><span class="pill ${q.difficulty==='Advanced'?'red':q.difficulty==='Foundation'?'green':'amber'}">${escapeHTML(levels.find(l=>l[0]===q.difficulty)?.[1]||q.difficulty)}</span><span class="pill">${escapeHTML(types[q.type]||q.type)}</span><span class="pill">${q.sourceKind==='ai'?'AI practice':'From notes'}</span></div><p class="bank-topic">${escapeHTML(moduleTopicLabel(q.topicId))}</p><h3 class="bank-prompt">${escapeHTML(q.prompt)}</h3><ol class="bank-options" type="A">${q.options.map(o=>`<li>${escapeHTML(o)}</li>`).join('')}</ol><details class="bank-answer"><summary>Reveal answer & explanation</summary><div class="notice success"><strong>Correct: ${q.correct.map(i=>String.fromCharCode(65+i)+'. '+escapeHTML(q.options[i])).join('; ')}</strong><p>${escapeHTML(q.explanation)}</p><small>${escapeHTML(q.source||'Practice question')}</small></div></details></article>`).join('');
    return `${pageHead('REVISION LIBRARY','Question Bank',`Browse all ${questions.length} distinct questions or answer them consecutively in one untimed MCQ run.`)}
      ${runCard("bank",questions.length)}
      <div class="grid grid-3 bank-stats">${levels.map(([level,label])=>`<div class="card stat-card"><div class="stat-label">${label} · ${level}</div><div class="stat-value">${questions.filter(q=>q.difficulty===level).length}</div><div class="stat-detail">Questions available</div></div>`).join('')}</div>
      <div class="card card-pad bank-filters"><h2 class="section-heading">Find questions</h2><div class="form-grid"><div class="field"><label for="bank-module">Module</label><select id="bank-module">${option('all','All modules',bankForm.module)}${modules.map(m=>option(m.id,'Module '+m.roman+' · '+m.title,bankForm.module)).join('')}</select></div><div class="field"><label for="bank-topic">Topic</label><select id="bank-topic">${option('all','All topics',bankForm.topic)}${allTopics.filter(t=>bankForm.module==='all'||t.moduleId===bankForm.module).map(t=>option(t.id,t.title,bankForm.topic)).join('')}</select></div><div class="field"><label for="bank-difficulty">Difficulty</label><select id="bank-difficulty">${option('all','All levels',bankForm.difficulty)}${levels.map(([v,l])=>option(v,l+' · '+v,bankForm.difficulty)).join('')}</select></div><div class="field"><label for="bank-type">Question format</label><select id="bank-type">${option('all','All formats',bankForm.type)}${Object.entries(types).map(([v,l])=>option(v,l,bankForm.type)).join('')}</select></div><div class="field"><label for="bank-query">Search keywords</label><input id="bank-query" placeholder="Search the question bank" value="${escapeHTML(bankForm.query)}"></div></div><div class="page-header-actions bank-actions"><button class="btn secondary" data-action="bank-search">Search</button><button class="btn ghost" data-action="bank-clear">Clear filters</button></div></div>
      <div class="section-head-row bank-heading"><div><h2 class="section-heading">${filtered.length} matching questions</h2><p class="section-sub">${filtered.length?'Showing '+(bankPage*pageSize+1)+'–'+Math.min((bankPage+1)*pageSize,filtered.length):'Change the filters to find more questions.'} · Page ${bankPage+1} of ${pages}</p></div></div><div class="grid bank-list">${cards||emptyState('▤','No matching questions','Try a different topic, level or keyword.')}</div><div class="bank-pagination"><button class="btn secondary" data-action="bank-prev" ${bankPage===0?'disabled':''}>← Previous</button><span class="muted">Page ${bankPage+1} / ${pages}</span><button class="btn secondary" data-action="bank-next" ${bankPage>=pages-1?'disabled':''}>Next →</button></div><p class="tiny muted">Practice questions are based on the course notes; they are not confirmed exam questions.</p>`;
  }

  function runCard(kind,count){
    const active=state.activeBattle?.kind===kind;
    const answered=active?Object.values(state.activeBattle.answers||{}).filter(a=>a?.length).length:0;
    return `<div class="card run-launch"><div><h2>${kind==='notes'?'Notes-only MCQ run':'Full question bank MCQ run'}</h2><p>${active?answered+' / '+count+' answered · resume anytime':count+' questions · untimed · one continuous run'}</p></div><button class="btn" data-action="${active?'continue-battle':kind==='notes'?'start-notes':'start-bank'}">${active?'Resume run':'Start all '+count+' questions'} →</button></div>`;
  }
  function renderNotes(){
    return pageHead('ORIGINAL STUDY MATERIAL','Notes Questions','Only the 45 MCQs extracted from your uploaded notes. No AI-generated questions.')+runCard('notes',notesQuestions.length)+
      '<div class="grid bank-list">'+notesQuestions.map((q,i)=>`<article class="card bank-card"><div class="question-meta"><span class="pill primary">#${i+1}</span><span class="pill green">From notes</span><span class="pill">${escapeHTML(moduleTopicLabel(q.topicId))}</span></div><h3 class="bank-prompt">${escapeHTML(q.prompt)}</h3><ol class="bank-options" type="A">${q.options.map(o=>'<li>'+escapeHTML(o)+'</li>').join('')}</ol><details class="bank-answer"><summary>Reveal answer & explanation</summary><div class="notice success"><strong>${q.correct.map(i=>String.fromCharCode(65+i)+'. '+escapeHTML(q.options[i])).join('; ')}</strong><p>${escapeHTML(q.explanation)}</p><small>${escapeHTML(q.source||'Notes')}</small></div></details></article>`).join('')+'</div>';
  }
  function filterQuestions(f){return questions.filter(q=>(f.module==='all'||q.moduleId===f.module)&&(f.topic==='all'||q.topicId===f.topic)&&(f.difficulty==='all'||q.difficulty===f.difficulty)&&(f.type==='all'||q.type===f.type)&&(!f.query||(`${q.prompt} ${q.options.join(' ')}`).toLowerCase().includes(f.query.toLowerCase())));}
  function renderMock(){
    const last=[...state.attempts].reverse().find(a=>a.kind==='mock');const perModule=modules.map(m=>{const count=questions.filter(q=>q.moduleId===m.id).length;return `<div class="activity-item"><div class="activity-dot">${m.roman}</div><div style="flex:1"><strong>Module ${m.roman}</strong><small>${count} available questions</small></div><span class="pill">10 in mock</span></div>`;}).join('');
    return `${pageHead('FINAL ASSESSMENT','40-mark Mock Examination','A balanced, full-syllabus practice paper with 40 questions and one mark per question. No answers are revealed until submission.')}
      <div class="grid grid-2"><div class="card card-pad"><div class="eyebrow">FINAL QUEST</div><h2 class="page-title" style="font-size:30px">40 questions.<br>40 marks.</h2><p class="page-description">Every new mock contains 40 distinct questions (10 per module). Unseen questions are prioritized until each module’s unused pool runs low. You can review the answer sheet before submitting.</p><div class="grid grid-3" style="margin-top:18px"><div class="stat-card" style="padding:0"><div class="stat-value">40</div><div class="stat-label">Questions</div></div><div class="stat-card" style="padding:0"><div class="stat-value">40</div><div class="stat-label">Total marks</div></div><div class="stat-card" style="padding:0"><div class="stat-value">10</div><div class="stat-label">Per module</div></div></div><div class="field" style="margin-top:17px;max-width:220px"><label>Optional time limit</label><select id="mock-timer"><option value="0">No timer</option><option value="30">30 minutes</option><option value="45" selected>45 minutes</option><option value="60">60 minutes</option></select></div><button class="btn" style="margin-top:12px" data-action="start-mock">Start 40-mark practice mock →</button><button class="btn secondary" data-action="verify-start" data-scope="mock">Start verified 40-mark exam</button><button class="btn ghost" data-action="verify-status">View verified progress</button></div><div class="card card-pad"><h2 class="section-heading">Paper blueprint</h2><p class="section-sub">Equal coverage across the four syllabus modules.</p><div class="activity-list" style="margin-top:17px">${perModule}</div></div></div>
      <div class="notice" style="margin-top:16px">${last?`Your latest mock: <strong>${last.score}/40 (${last.percentage}%)</strong> on ${fmtDate(last.completedAt)}. Best scores are preserved when you replay.`:'No mock attempt yet. Your result will appear here after you submit your first paper.'} New mocks prioritize questions you have not previously seen in mock exams. Replays intentionally revisit a previous set; retired duplicates are replaced.</div>`;
  }

  async function verifiedRequest(action,body={}){
    if(!account){toast('Sign in or continue as guest first.','error');return null;}
    const owner=account.id,epoch=accountEpoch;try{const r=await requestCloud(action,{accountId:owner,...body});if(epoch!==accountEpoch||account?.id!==owner)return null;return r;}catch(e){toast(e.message,'error');return null;}
  }
  document.addEventListener?.('change',e=>{const t=e.target;if(t?.matches('input[type=radio][name^=verified-]'))verifiedAnswers[Number(t.name.slice(9))]=Number(t.value);});
  function renderVerified(){
    if(!account||verifiedOwner!==account.id)return pageHead('VERIFIED','Verified assessment','Start a new assessment from a lesson or final mock.');
    if(verifiedStatus)return pageHead('VERIFIED','Your verified progress',(verifiedStatus.topics||[]).length+' / 41 topics verified')+'<div class="card card-pad">'+(verifiedStatus.topics||[]).map(x=>'<p>'+escapeHTML(byTopic(x)?.title||x)+'</p>').join('')+'<h2>Verified exam results</h2>'+(verifiedStatus.mockResults||[]).map(x=>'<p>'+escapeHTML(x.score)+' / 40 · '+escapeHTML(fmtDate(x.submittedAt))+'</p>').join('')+'</div>';
    if(verifiedResult)return pageHead('VERIFIED','Assessment submitted',verifiedResult.score+' / '+verifiedResult.total+' · Server-scored')+'<button class="btn" data-action="verify-status">View verified progress</button>';
    if(!verifiedRun)return pageHead('VERIFIED','No active assessment','Start from a lesson or mock examination.');
    return pageHead('VERIFIED ASSESSMENT',verifiedRun.scope==='mock'?'40-mark verified examination':'Verify your topic','Submit before '+escapeHTML(new Date(verifiedRun.expiresAt).toLocaleTimeString())+'. Answers are scored on the server.')+'<div class="grid bank-list">'+verifiedRun.questions.map((q,i)=>'<article class="card card-pad"><h3>'+ (i+1)+'. '+escapeHTML(q.prompt)+'</h3>'+q.options.map((o,j)=>'<label class="option"><input type="radio" name="verified-'+i+'" value="'+j+'" '+(verifiedAnswers[i]===j?'checked':'')+'> '+escapeHTML(o)+'</label>').join('')+'</article>').join('')+'</div><button class="btn" data-action="verify-submit">Submit assessment</button>';
  }
  function renderHistory(){
    const attempts=[...state.attempts].reverse();
    return `${pageHead('YOUR RECORD','Battle History','Every submitted attempt is saved on this device. Replaying a battle creates a new attempt and never overwrites your best score.')}
      ${attempts.length?`<div class="card"><div class="table-wrap"><table class="data-table"><thead><tr><th>Battle</th><th>Mode</th><th>Score</th><th>Accuracy</th><th>Time</th><th>Completed</th><th></th></tr></thead><tbody>${attempts.map(a=>`<tr><td><strong>${escapeHTML(a.label)}</strong></td><td><span class="pill">${escapeHTML(a.kind)}</span></td><td>${a.score}/${a.total}</td><td><strong>${a.percentage}%</strong></td><td>${fmtDuration(a.durationSeconds)}</td><td>${fmtDate(a.completedAt)}</td><td><button class="btn secondary small" data-action="open-result" data-attempt="${a.id}">Review</button></td></tr>`).join('')}</tbody></table></div></div>`:emptyState('◷','Your battle history is empty','Only submitted battles appear here. Start with a topic battle or a question bank run.',btn('Start practicing','go-practice'))}`;
  }

  function renderMistakes(){
    const items=latestMistakes();
    return `${pageHead('TARGETED REVISION','Mistake Review','Questions stay in this list while your latest submitted answer is incorrect. Answering correctly in a later attempt removes them from the current review queue.',items.length?`<button class="btn" data-action="retry-mistakes">Retry ${items.length} mistakes</button>`:'')}
      ${items.length?`<div class="grid">${items.map(({question:q,answer})=>`<div class="card card-pad"><div class="question-meta"><span class="pill red">Needs review</span><span class="pill">${escapeHTML(moduleTopicLabel(q.topicId))}</span><span class="pill">${q.difficulty}</span></div><h3 style="font-family:var(--display);font-size:14px;line-height:1.55;margin:12px 0">${escapeHTML(q.prompt)}</h3><div class="grid grid-2"><div class="notice warning"><strong>Your latest answer</strong><br>${escapeHTML(answer.selected.map(i=>q.options[i]).join('; '))}</div><div class="notice success"><strong>Correct answer</strong><br>${escapeHTML(q.correct.map(i=>q.options[i]).join('; '))}</div></div><div class="explanation">${escapeHTML(q.explanation)}</div><button class="btn ghost small" style="margin-top:9px" data-action="open-topic" data-topic="${q.topicId}">Review lesson →</button></div>`).join('')}</div>`:emptyState('◎','No current mistakes','Submit a battle to start your mistake review. If you have already corrected every latest answer, this queue will be empty.',btn('Open Question Bank','go-practice'))}`;
  }

  function renderAnalytics(){
    const prog=overallProgress(),stats=getAnsweredStats(),seconds=state.attempts.reduce((s,a)=>s+a.durationSeconds,0);const recent=[...state.attempts].slice(-8);
    const byModule=modules.map(m=>{const ids=new Set(questions.filter(q=>q.moduleId===m.id).map(q=>q.id));let a=0,c=0;state.attempts.forEach(at=>at.answers.forEach(x=>{if(ids.has(x.questionId)&&x.selected?.length){a++;if(x.correct)c++;}}));return {m,a,c,p:a?Math.round(c/a*100):null};});
    return `${pageHead('MEASURE YOUR MASTERY','Progress & Analytics','All metrics below are calculated from lessons you marked complete and submitted battles. No estimated study streaks or fabricated scores.')}
      <div class="grid grid-4"><div class="card stat-card"><div class="stat-label">Syllabus completion</div><div class="stat-value">${prog.pct}%</div><div class="stat-detail">${prog.done}/${prog.total} lessons</div>${progressBar(prog.pct)}</div><div class="card stat-card"><div class="stat-label">Submitted battles</div><div class="stat-value">${state.attempts.length}</div><div class="stat-detail">All practice modes</div></div><div class="card stat-card"><div class="stat-label">Answer accuracy</div><div class="stat-value">${stats.accuracy===null?'—':stats.accuracy+'%'}</div><div class="stat-detail">${stats.correct}/${stats.attempted} answered correctly</div></div><div class="card stat-card"><div class="stat-label">Recorded battle time</div><div class="stat-value" style="font-size:22px">${state.attempts.length?fmtDuration(seconds):'—'}</div><div class="stat-detail">Elapsed time at submission</div></div></div>
      <div class="grid grid-2" style="margin-top:17px"><div class="card card-pad"><h2 class="section-heading">Module accuracy</h2><p class="section-sub">Based on attempted questions across all submitted battles.</p><div class="chart-bars" style="margin-top:20px">${byModule.map(x=>`<div class="chart-row"><span>Module ${x.m.roman}</span><div class="bar"><span style="width:${x.p??0}%"></span></div><strong>${x.p===null?'—':x.p+'%'}</strong></div>`).join('')}</div></div><div class="card card-pad"><h2 class="section-heading">Recent score trend</h2><p class="section-sub">Latest eight submitted attempts, oldest to newest.</p>${recent.length?`<div style="height:155px;display:flex;align-items:flex-end;gap:9px;margin-top:17px">${recent.map(a=>`<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px"><strong style="font-size:9px">${a.percentage}%</strong><div style="width:100%;max-width:34px;height:105px;background:var(--surface-3);border-radius:7px;display:flex;align-items:flex-end;overflow:hidden"><div style="width:100%;height:${a.percentage}%;background:var(--primary);border-radius:7px"></div></div><span style="font-size:8px;color:var(--muted)">${new Date(a.completedAt).toLocaleDateString(undefined,{month:'numeric',day:'numeric'})}</span></div>`).join('')}</div>`:`<div class="empty-state" style="padding:30px 10px"><div class="empty-icon">▥</div><h3>No score trend yet</h3><p>Submit a battle to begin your real score history.</p></div>`}</div></div>
      <div class="card card-pad" style="margin-top:17px"><h2 class="section-heading">Lesson mastery</h2><p class="section-sub">Lesson completion is tracked separately from MCQ accuracy.</p><div class="grid grid-2" style="margin-top:16px">${modules.map(m=>{const p=moduleProgress(m);return `<div><div style="display:flex;justify-content:space-between;font-size:10px;margin-bottom:7px"><strong>Module ${m.roman} · ${escapeHTML(m.title)}</strong><span class="muted">${p.done}/${p.total}</span></div>${progressBar(p.pct,p.pct===100)}</div>`;}).join('')}</div></div>`;
  }

  function renderPapers(){
    const freq=allTopics.map(t=>({t,count:state.paperQuestions.filter(q=>q.topicId===t.id).length})).filter(x=>x.count>0).sort((a,b)=>b.count-a.count);
    return `${pageHead('REAL PAPERS ONLY','Question Paper Analysis','This section records only examination papers you actually add. It will not invent repeated topics, frequency charts or previous-year patterns.')}
      <div class="notice warning" style="margin-bottom:16px"><strong>No previous-year papers were supplied initially.</strong> AI-generated practice questions elsewhere in this app are not treated as actual examination questions.</div>
      <div class="grid grid-2"><div class="card card-pad"><h2 class="section-heading">Add an examination paper</h2><p class="section-sub">Choose a PDF or image from your device. This offline version records the file name and lets you tag extracted questions manually; it does not upload the file or run OCR.</p><div class="upload-box" style="margin-top:15px"><div style="font-size:24px;color:var(--primary)">⇧</div><strong style="display:block;font-size:11px;margin:7px 0">Select a question paper</strong><input id="paper-upload" type="file" accept=".pdf,image/*"><div class="tiny muted" style="margin-top:8px">PDF, PNG, JPG, WEBP</div></div></div><div class="card card-pad"><div class="section-head-row"><div><h2 class="section-heading">Your paper library</h2><p class="section-sub">${state.papers.length} paper${state.papers.length===1?'':'s'} added on this device.</p></div></div>${state.papers.length?state.papers.map(p=>`<div class="activity-item" style="padding:9px 0;border-bottom:1px solid var(--line)"><div class="activity-dot">▧</div><div style="flex:1;min-width:0"><strong>${escapeHTML(p.name)}</strong><small>${fmtDate(p.addedAt)}</small></div><span class="pill">${state.paperQuestions.filter(q=>q.paperId===p.id).length} tagged</span></div>`).join(''):`<div class="tiny muted" style="padding:20px 0">No previous-year papers added yet.</div>`}</div></div>
      <div class="card card-pad" style="margin-top:16px"><div class="section-head-row"><div><h2 class="section-heading">Tag actual questions</h2><p class="section-sub">After reading a paper, enter its questions and assign each one to a syllabus topic.</p></div><button class="btn small" data-action="toggle-paper-form" ${state.papers.length?'':'disabled'}>${paperFormOpen?'Close':'＋ Add question'}</button></div>${paperFormOpen?`<div class="form-grid"><div class="field"><label>Source paper</label><select id="paper-question-paper">${state.papers.map(p=>`<option value="${escapeHTML(p.id)}" ${paperRecordForm.paperId===p.id?'selected':''}>${escapeHTML(p.name)}</option>`).join('')}</select></div><div class="field"><label>Syllabus topic</label><select id="paper-question-topic">${modules.map(m=>`<optgroup label="Module ${m.roman}">${m.topics.map(t=>`<option value="${t.id}" ${paperRecordForm.topicId===t.id?'selected':''}>${escapeHTML(t.title)}</option>`).join('')}</optgroup>`).join('')}</select></div><div class="field full"><label>Actual question text (optional but recommended)</label><textarea id="paper-question-prompt" placeholder="Type or paste the question from the uploaded paper">${escapeHTML(paperRecordForm.prompt)}</textarea></div></div><button class="btn" style="margin-top:12px" data-action="save-paper-question">Save tagged question</button>`:`<p class="tiny muted">${state.papers.length?'Add a question after selecting a paper above.':'Add a paper first to enable manual question tagging.'}</p>`}</div>
      <div class="card card-pad" style="margin-top:16px"><div class="section-head-row"><div><h2 class="section-heading">Topic frequency</h2><p class="section-sub">Counts are based only on manually tagged questions from your uploaded papers.</p></div>${freq.length?'<span class="pill green">Real paper data</span>':''}</div>${freq.length?`<div class="chart-bars">${freq.map(x=>`<div class="chart-row"><span>${escapeHTML(x.t.title)}</span><div class="bar"><span style="width:${x.count/Math.max(...freq.map(y=>y.count))*100}%"></span></div><strong>${x.count}</strong></div>`).join('')}</div>`:`<div class="empty-state" style="padding:25px 10px"><div class="empty-icon">▥</div><h3>No frequency data yet</h3><p>Once you add real paper questions and tag their topics, actual counts will appear here. Nothing is estimated.</p></div>`}</div>`;
  }

  function renderSettings(){
    return `${pageHead('YOUR DEVICE · YOUR DATA','Settings & backup','Progress, lesson positions, answers and battle history are stored locally in this browser. Export a backup before changing devices.')}${accountSecurityCard()}
      <div class="card card-pad"><h2 class="section-heading">Install Syllabus Quest</h2><p class="section-sub">Install from your browser for quick access. Public study lessons and revision questions can be available offline after the app shell is cached. Sign in again when online to access cloud progress. ${offlineReady?'Public offline shell is ready.':'Offline availability depends on browser support and a successful first load.'}</p>${installPrompt?'<button class="btn" data-action="pwa-install">Install app</button>':'<p class="tiny muted">Use your browser menu: Install app or Add to Home Screen (on iOS, Share → Add to Home Screen).</p>'}</div>
      ${account?'<div class="card card-pad"><h2 class="section-heading">Account data and privacy</h2><p>Download your synced study records and verified results. Authorized administrators can view account and moderation information. For account deletion, contact the administrator privately. Public leaderboard names are optional.</p><button class="btn secondary" data-action="account-export">Export account data</button></div>':''}
      ${account?'<div class="card card-pad account-summary"><h2 class="section-heading">Your account</h2><p>Username: <strong>'+escapeHTML(account.username?'@'+account.username:account.name+' (guest)')+'</strong></p><p class="muted">Account ID: '+escapeHTML(account.id)+'</p></div>':''}
      <div class="grid grid-2"><div class="card card-pad"><h2 class="section-heading">Appearance</h2><p class="section-sub">Choose a comfortable reading theme.</p><div class="activity-item" style="margin-top:15px"><div class="activity-dot">◐</div><div style="flex:1"><strong>${state.theme==='dark'?'Dark mode':'Light mode'}</strong><small>Theme is saved on this device.</small></div><button class="btn secondary small" data-action="theme-toggle">Switch theme</button></div></div><div class="card card-pad"><h2 class="section-heading">Progress backup</h2><p class="section-sub">Export your progress and import it later on this or another browser.</p><div class="page-header-actions" style="margin-top:15px"><button class="btn" data-action="export-data">↓ Export backup (.json)</button><label class="btn secondary" for="import-data" style="cursor:pointer">↑ Import backup</label><input id="import-data" type="file" accept="application/json,.json" style="display:none"></div></div></div>
      <div class="card card-pad" style="margin-top:16px"><h2 class="section-heading">Local storage summary</h2><div class="grid grid-3" style="margin-top:15px"><div><div class="stat-value">${Object.keys(state.lessons).length}</div><div class="stat-label">Lesson records</div></div><div><div class="stat-value">${state.attempts.length}</div><div class="stat-label">Battle attempts</div></div><div><div class="stat-value">${state.paperQuestions.length}</div><div class="stat-label">Tagged paper questions</div></div></div><p class="tiny muted" style="margin-top:14px">This standalone version does not require an account or send your study data to a server. Clearing browser data may erase progress unless you export a backup.</p></div>
      <div class="card card-pad" style="margin-top:16px;border-color:#f0c7cb"><h2 class="section-heading">Reset progress</h2><p class="section-sub">This removes lesson completion, attempts, best scores and local paper tags from this browser. It cannot be undone unless you have a backup.</p><button class="btn danger" style="margin-top:13px" data-action="reset-progress">Reset all local progress</button></div>`;
  }

  function beginBattle(kind,opts={}){
    let qs=[];
    if(kind==='mock'){qs=selection.selectMock(questions,modules.map(m=>m.id),mockHistoryIds(),aliases,opts.questionIds||[]);}
    else if(opts.questionIds){qs=uniqueQuestions(opts.questionIds.map(freshQuestion).filter(Boolean));}
    else if(kind==='topic'){qs=questions.filter(q=>q.topicId===opts.topicId);}
    else if(kind==='boss'){qs=shuffle(questions.filter(q=>q.moduleId===opts.moduleId)).slice(0,10);}
    else if(kind==='mistakes'){qs=(opts.questionIds||[]).map(qById).filter(Boolean);}
    else if(kind==='bank'){qs=questions;}
    else if(kind==='notes'){qs=notesQuestions;}
    else if(kind==='practice'){qs=questions.slice(0,20);}
    qs=uniqueQuestions(qs);if(kind!=='bank'&&kind!=='notes')qs=shuffle(qs);
    if(kind==='mock'&&qs.length!==40){toast('A complete 40-question paper could not be built.','error');return;}
    if(!qs.length){toast('No questions available for this battle.','error');return;}
    const m=opts.moduleId?byModule(opts.moduleId):opts.topicId?byModule(byTopic(opts.topicId)?.moduleId):null;
    const t=opts.topicId?byTopic(opts.topicId):null;
    const label=opts.label||(kind==='topic'?`${t?.title||'Topic'} · Topic Battle`:kind==='boss'?`Module ${m?.roman} · Boss Battle`:kind==='mock'?'Final 40-mark Mock Exam':kind==='mistakes'?'Mistake Retry':'Custom Practice Set');
    if(state.activeBattle&&!confirm('Starting a new run will replace your unfinished session. Continue?'))return;
    state.activeBattle={kind,label,moduleId:opts.moduleId||t?.moduleId||null,topicId:opts.topicId||null,questionIds:qs.map(q=>q.id),answers:{},flags:[],current:0,startedAt:Date.now(),timeLimitSeconds:opts.timeLimitSeconds||0,replay:{kind,moduleId:opts.moduleId||t?.moduleId||null,topicId:opts.topicId||null,questionIds:qs.map(q=>q.id)}};
    save();go('/battle');
  }
  function submitBattle(force=false){
    const b=state.activeBattle;if(!b)return;const qs=getBattleQuestions(b);const unanswered=qs.filter(q=>!(b.answers[q.id]||[]).length).length;
    if(unanswered&&!force&&!confirm(`You have ${unanswered} unanswered question${unanswered===1?'':'s'}. Submit anyway?`))return;
    const answers=qs.map(q=>{const selected=[...(b.answers[q.id]||[])].sort((a,b)=>a-b);const correct=[...q.correct].sort((a,b)=>a-b);return {questionId:q.id,selected,correct:JSON.stringify(selected)===JSON.stringify(correct)};});
    const score=answers.filter(a=>a.correct).length;const attempt={id:`att-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,kind:b.kind,label:b.label,moduleId:b.moduleId,topicId:b.topicId,score,total:qs.length,percentage:Math.round(score/qs.length*100),durationSeconds:Math.round((Date.now()-b.startedAt)/1000),completedAt:new Date().toISOString(),answers,replay:b.replay};
    state.attempts.push(attempt);setBest(attempt);state.xp+=5+score;state.activeBattle=null;save();toast(`Battle submitted · ${score}/${qs.length}`,'success');go(`/result/${attempt.id}`);
  }
  function retryAttempt(id,wrongOnly=false){const a=state.attempts.find(x=>x.id===id);if(!a)return;let ids=wrongOnly?a.answers.filter(x=>!x.correct&&x.selected.length).map(x=>x.questionId):a.replay?.questionIds||a.answers.map(x=>x.questionId);if(!ids.length){toast('There are no incorrect answered questions to retry.');return;}beginBattle(wrongOnly?'mistakes':(a.replay?.kind||a.kind),{questionIds:ids,label:wrongOnly?'Retry incorrect answers':`Replay · ${a.label}`,moduleId:a.moduleId,topicId:a.topicId});}

  let timerHandle=null;
  function syncTimer(){
    if(timerHandle){clearInterval(timerHandle);timerHandle=null;}
    const b=state.activeBattle;
    if(!b||!b.timeLimitSeconds)return;
    const update=()=>{
      if(!state.activeBattle){if(timerHandle)clearInterval(timerHandle);timerHandle=null;return;}
      const left=Math.max(0,b.timeLimitSeconds-Math.floor((Date.now()-b.startedAt)/1000));
      const node=$('#battle-timer');
      if(node){const mm=String(Math.floor(left/60)).padStart(2,'0'),ss=String(left%60).padStart(2,'0');node.textContent=`Time left ${mm}:${ss}`;node.classList.toggle('red',left<=60);}
      if(left<=0){if(timerHandle)clearInterval(timerHandle);timerHandle=null;submitBattle(true);}
    };
    update();timerHandle=setInterval(update,1000);
  }

  document.addEventListener('click',e=>{
    const routeEl=e.target.closest('[data-route]');if(routeEl){go(routeEl.dataset.route);if(routeEl.dataset.route==='/leaderboards')loadLeaderboard(0);if(routeEl.dataset.route==='/admin')loadAdmin(0);return;}
    const el=e.target.closest('[data-action]');if(!el)return;const a=el.dataset.action;

    if(a==='group-refresh')return loadGroups();
    if(a==='group-copy'&&groupInvite?.id===route().parts[1])return copyStudyText(groupInvite.code);
    if(['group-create','group-join','group-rotate','group-leave','group-archive'].includes(a))return groupAction(a,el);
    if(a==='course-share'&&courseData)return copyStudyText(location.origin+'/#/courses/'+courseData.id);
    if(a==='course-filter'){courseFilter=$('#course-filter')?.value.trim().slice(0,100)||'';render();return;}
    if(a==='pwa-install'&&installPrompt){const prompt=installPrompt;installPrompt=null;prompt.prompt().then(()=>render()).catch(()=>toast('Use your browser install menu.','error'));return;}
    if(a==='lab-import')return importLab();
    if(a==='lab-remove'){state.labDocs=lab.normalizeDocs(state.labDocs).filter(d=>d.id!==el.dataset.doc);labResults=[];labExercise=[];labQuery='';labRevealed.clear();saveLocal();render();return;}
    if(a==='lab-search'||a==='lab-exercise'){labQuery=$('#lab-query')?.value.trim().slice(0,160)||'';labResults=lab.retrieve(state.labDocs,labQuery);if(a==='lab-exercise'){labExercise=lab.exercise(state.labDocs,labQuery);labRevealed.clear();}render();return;}
    if(a==='lab-reveal'){const i=Number(el.dataset.index);if(Number.isInteger(i)&&i>=0&&i<labExercise.length){if(labRevealed.has(i))labRevealed.delete(i);else labRevealed.add(i);render();}return;}
    if(a==='course-template'&&account?.admin){const field=$('#course-json');if(!field.value||confirm('Replace your current draft with the example?'))field.value=field.placeholder;return;}
    if(a==='course-mark'&&account&&courseData&&!courseBusy){const epoch=accountEpoch,id=courseData.id,openTopics=$$('.custom-topic').map(n=>n.open);courseBusy=true;el.disabled=true;requestCloud('course-mark',{accountId:account.id,courseId:id,topicId:el.dataset.topic}).then(r=>{if(epoch!==accountEpoch||route().parts[1]!==id)return;courseData=r.course;render();$$('.custom-topic').forEach((n,i)=>n.open=!!openTopics[i]);}).catch(e=>{if(epoch===accountEpoch)toast(e.message,'error');}).finally(()=>{if(epoch===accountEpoch)courseBusy=false;el.disabled=false;});return;}
    if(a==='course-answer'&&courseData){const t=courseData.content.modules.flatMap(m=>m.topics).find(t=>t.id===el.dataset.topic),q=t?.questions.find(q=>q.id===el.dataset.question),i=Number(el.dataset.index);if(!q||!Number.isInteger(i)||i<0||i>=q.options.length)return;courseAnswers.set(courseData.id+':'+t.id+':'+q.id,i);const card=el.closest('.custom-question');card.querySelectorAll('.custom-options button').forEach(b=>b.classList.toggle('selected',b===el));card.querySelector('.custom-feedback').textContent=(i===q.correct?'Correct. ':'Incorrect. ')+q.explanation;return;}
    if(a==='daily-challenge'){return beginBattle('daily',{questionIds:studyAnalysis().revision.slice(0,10),label:'Daily challenge · '+learning.dayKey()});}
    if(a==='adaptive-mock'){const ids=learning.adaptiveMock(DATA,state);return beginBattle('mock',{questionIds:ids,label:'Adaptive 40-mark practice mock',timeLimitSeconds:45*60});}
    if(a==='smart-revision'){const ids=studyAnalysis().revision.slice(0,15);return beginBattle('practice',{questionIds:ids,label:'Personalized revision'});}
    if(a==='smart-plan'){const date=$('#smart-date')?.value,minutes=Number($('#smart-minutes')?.value),target=Number($('#smart-target')?.value);const p=learning.preferences({examDate:date,minutes,target});if(!p.examDate||p.examDate<=learning.dayKey()||p.minutes!==minutes||p.target!==target){toast('Choose a future date, 25–240 minutes and 1–40 target marks.','error');return;}state.studyPlan=p;saveLocal();render();return;}
    if(a==='account-retry'&&!checkingSession)return initAccount();
    if(a==='account-open'&&!checkingSession)return showAccount('welcome',sessionCheckError);
    if(a==='account-guest'||a==='account-register'||a==='account-login')return showAccount(a.split('-')[1]);
    if(a==='account-back')return showAccount('welcome');
    if(a==='account-resume'){if(account){$('#account-dialog').close();return;}if(sessionData?.user)return activateAccount(sessionData);}
    if(a==='account-logout')return logoutAccount();
    if(a==='account-security-settings'){$('#account-dialog').close();return go('/settings');}
    if(a==='security-password')return showSecurity('password-change');
    if(a==='security-logout-all')return showSecurity('logout-all');
    if(a==='security-mfa')return showSecurity('mfa-start');
    if(a==='security-close'&&!securityBusy)return closeSecurity();
    if(a==='account-offline'){if(account){$('#account-dialog').close();return;}offlineMode=true;storageKey=STORAGE_KEY;state=loadState();cloudStatus='Offline · local only';if($('#account-dialog').open)$('#account-dialog').close();updateAccountChrome();render();return;}
    if(a==='account-public-leaderboard'){$('#account-dialog').close();go('/leaderboards');loadLeaderboard(0);return;}
    if(a==='leaderboard-switch'){leaderboardView=leaderboardView==='verified'?'study':'verified';leaderboardRows=null;render();return loadLeaderboard(0);}
    if(a==='verify-start'){el.disabled=true;verifiedRequest('verified-start',{scope:el.dataset.scope}).then(r=>{el.disabled=false;if(!r)return;verifiedOwner=account.id;if(verifiedRun?.id!==r.id)verifiedAnswers=[];verifiedRun=r;verifiedResult=null;verifiedStatus=null;go('/verified');render();});return;}
    if(a==='verify-submit'&&verifiedRun&&verifiedOwner===account?.id){el.disabled=true;const answers=verifiedRun.questions.map((_,i)=>{const input=document.querySelector('input[name="verified-'+i+'"]:checked');return input?Number(input.value):null;});verifiedRequest('verified-submit',{attemptId:verifiedRun.id,answers}).then(r=>{el.disabled=false;if(!r)return;verifiedRun=null;verifiedResult=r;render();});return;}
    if(a==='verify-status'){verifiedRequest('verified-status').then(r=>{if(!r)return;verifiedOwner=account.id;verifiedStatus=r;verifiedRun=null;verifiedResult=null;go('/verified');render();});return;}
    if(a==='leaderboard-refresh')return loadLeaderboard(leaderboardOffset);
    if(a==='leaderboard-prev'||a==='leaderboard-next')return loadLeaderboard(leaderboardOffset+(a==='leaderboard-next'?50:-50));
    if(a==='leaderboard-privacy'&&account){const epoch=accountEpoch;requestCloud('privacy',{accountId:account.id,publicName:!account.publicName}).then(r=>{if(epoch!==accountEpoch)return;account=r.user;updateAccountChrome();loadLeaderboard(leaderboardOffset);}).catch(e=>toast(e.message,'error'));return;}
    if(['admin-delete','admin-reset','admin-ban','admin-unban'].includes(a)&&account?.admin){
      const target=el.dataset.target,ip=el.dataset.ip||$('#ban-ip')?.value.trim();
      if((a==='admin-ban'||a==='admin-unban')&&!ip){toast('Enter an IP address.','error');return;}
      const description=a==='admin-delete'?'Permanently delete the selected account '+target+' and its cloud progress?':a==='admin-reset'?'Reset all cloud study progress for '+target+'?':a==='admin-ban'?'Block cloud access from '+ip+'? Other users sharing this IP will also be affected.':'Unban '+ip+'?';
      return showSecurity(a,{target,ip,description});
    }
    if(a==='admin-search'){adminSearch=$('#admin-search')?.value||'';adminDetail=null;return loadAdmin(0);}
    if(a==='admin-prev'||a==='admin-next'){adminDetail=null;return loadAdmin(adminOffset+(a==='admin-next'?50:-50));}
    if(a==='admin-detail'&&account?.admin){const epoch=accountEpoch;requestCloud('admin-detail',{accountId:account.id,target:el.dataset.target}).then(r=>{if(epoch!==accountEpoch)return;adminDetail=r.record;render();}).catch(e=>toast(e.message,'error'));return;}
    if(a==='open-sidebar')return openSidebar();if(a==='close-sidebar')return closeSidebar();if(a==='theme-toggle'){state.theme=state.theme==='dark'?'light':'dark';save();render();return;}
    if(a==='go-campaign')return go('/campaign');if(a==='go-practice'||a==='go-bank')return go('/bank');if(a==='go-notes')return go('/notes');if(a==='go-mock')return go('/mock');if(a==='go-history')return go('/history');if(a==='go-mistakes')return go('/mistakes');if(a==='go-analytics')return go('/analytics');
    if(a==='open-module')return go(`/module/${el.dataset.module}`);if(a==='open-topic')return go(`/lesson/${el.dataset.topic}`);
    if(a==='topic-battle')return beginBattle('topic',{topicId:el.dataset.topic});if(a==='boss-battle')return beginBattle('boss',{moduleId:el.dataset.module});if(a==='continue-battle'){if(state.activeBattle)return go('/battle');return;}
    if(a==='lesson-prev'||a==='lesson-next'||a==='lesson-goto'){
      const t=byTopic(el.dataset.topic);if(!t)return;const max=t.slides.length-1;let idx=Number(state.lessonPositions[t.id]||0);if(a==='lesson-prev')idx=Math.max(0,idx-1);else if(a==='lesson-next')idx=Math.min(max,idx+1);else idx=Math.max(0,Math.min(max,Number(el.dataset.slide)));state.lessonPositions[t.id]=idx;save();render();return;
    }
    if(a==='mark-lesson'){const t=byTopic(el.dataset.topic);if(!t)return;if(!state.lessons[t.id]?.completed){state.lessons[t.id]={completed:true,completedAt:new Date().toISOString()};state.xp+=10;save();toast('Lesson completed · +10 XP','success');}else toast('Lesson is already complete. Replay whenever you like.');render();return;}
    if(a==='select-option'){
      const b=state.activeBattle;if(!b)return;const q=qById(el.dataset.question);if(!q)return;const i=Number(el.dataset.index);const prev=b.answers[q.id]||[];if(q.type==='multiple'){b.answers[q.id]=prev.includes(i)?prev.filter(x=>x!==i):[...prev,i].sort((x,y)=>x-y);}else b.answers[q.id]=[i];save();render();return;
    }
    if(a==='battle-goto'){if(state.activeBattle){state.activeBattle.current=Number(el.dataset.index);save();render();}return;}
    if(a==='battle-prev'||a==='battle-next'){if(state.activeBattle){state.activeBattle.current=Math.max(0,Math.min(state.activeBattle.questionIds.length-1,state.activeBattle.current+(a==='battle-next'?1:-1)));save();render();}return;}
    if(a==='toggle-flag'){const b=state.activeBattle;if(!b)return;const id=el.dataset.question;b.flags=b.flags||[];b.flags=b.flags.includes(id)?b.flags.filter(x=>x!==id):[...b.flags,id];save();render();return;}
    if(a==='battle-review'){if(!state.activeBattle)return;const qs=getBattleQuestions(state.activeBattle);const idx=qs.findIndex(q=>!(state.activeBattle.answers[q.id]||[]).length);state.activeBattle.current=idx>=0?idx:0;save();render();return;}
    if(a==='submit-battle')return submitBattle();if(a==='replay-attempt')return retryAttempt(el.dataset.attempt,false);if(a==='retry-wrong')return retryAttempt(el.dataset.attempt,true);if(a==='retry-mistakes'){const ids=latestMistakes().map(x=>x.question.id);return beginBattle('mistakes',{questionIds:ids,label:'Mistake Review Battle'});}if(a==='open-result')return go(`/result/${el.dataset.attempt}`);
    if(a==='start-bank')return beginBattle('bank',{label:'Full Question Bank · '+questions.length+' questions'});
    if(a==='start-notes')return beginBattle('notes',{label:'Notes MCQ Run · '+notesQuestions.length+' questions'});
    if(a==='bank-search'){readBankFilters();bankPage=0;render();return;}
    if(a==='bank-clear'){bankForm={module:'all',topic:'all',difficulty:'all',type:'all',query:''};bankPage=0;render();return;}
    if(a==='bank-prev'||a==='bank-next'){bankPage+=a==='bank-next'?1:-1;render();return;}
    if(a==='start-mock')return beginBattle('mock',{timeLimitSeconds:Number($('#mock-timer')?.value||0)*60});
    if(a==='toggle-paper-form'){paperFormOpen=!paperFormOpen;render();return;}
    if(a==='save-paper-question'){
      const paperId=$('#paper-question-paper')?.value;const topicId=$('#paper-question-topic')?.value;const prompt=$('#paper-question-prompt')?.value.trim();if(!paperId||!topicId){toast('Choose a source paper and topic.','error');return;}state.paperQuestions.push({id:`pq-${Date.now()}`,paperId,topicId,prompt:prompt||'(Question text not entered)',addedAt:new Date().toISOString()});save();paperFormOpen=false;paperRecordForm={paperId:'',topicId:'',prompt:''};toast('Actual paper question tagged.','success');render();return;
    }
    if(a==='account-export'&&account){const epoch=accountEpoch;requestCloud('account-export',{accountId:account.id}).then(r=>{if(epoch!==accountEpoch)return;const url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='syllabus-quest-account-export.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}).catch(e=>toast(e.message,'error'));return;}
    if(a==='export-data'){const blob=new Blob([JSON.stringify({...state,exportedAt:new Date().toISOString()},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='syllabus-quest-progress-backup.json';link.click();URL.revokeObjectURL(url);toast('Progress backup exported.','success');return;}
    if(a==='reset-progress'&&account){toast('Cloud history is preserved. Export a backup or sign out to study separately.','error');return;}
    if(a==='reset-progress'){if(!confirm('Reset all local progress, attempts, scores and paper tags? This cannot be undone.'))return;const theme=state.theme;state=blankState();state.theme=theme;save();toast('Local progress reset.');go('/dashboard');return;}
  });

  document.addEventListener('change',e=>{
    if(['bank-module','bank-topic','bank-difficulty','bank-type'].includes(e.target.id)){readBankFilters();if(e.target.id==='bank-module')bankForm.topic='all';bankPage=0;render();return;}
    if(e.target.id==='paper-upload'){
      const file=e.target.files?.[0];if(!file)return;
      const allowedType=file.type==='application/pdf'||file.type.startsWith('image/');
      const allowedName=/\.(pdf|png|jpe?g|webp)$/i.test(file.name);
      if(!allowedType&&!allowedName){toast('Choose a PDF or image file.','error');e.target.value='';return;}
      if(file.size>25*1024*1024){toast('Please choose a paper smaller than 25 MB.','error');e.target.value='';return;}
      const id=`paper-${Date.now()}`;
      state.papers.push({id,name:file.name.slice(0,180),type:file.type||'unknown',size:file.size,addedAt:new Date().toISOString()});
      save();toast(`Added paper record: ${file.name}. Tag questions manually below.`,'success');render();return;
    }
    if(e.target.id==='import-data'){
      const file=e.target.files?.[0];if(!file)return;
      if(!file.name.toLowerCase().endsWith('.json')){toast('Choose a Syllabus Quest JSON backup.','error');e.target.value='';return;}
      if(file.size>5*1024*1024){toast('Backup files must be smaller than 5 MB.','error');e.target.value='';return;}
      const importEpoch=accountEpoch,importOwner=storageKey,reader=new FileReader();
      reader.onload=()=>{
        if(importEpoch!==accountEpoch||importOwner!==storageKey){e.target.value='';return;}
        try{
          const incoming=JSON.parse(String(reader.result||''));
          if(!isRecord(incoming)||incoming.version!==1||!Array.isArray(incoming.attempts))throw new Error('This does not look like a Syllabus Quest backup.');
          if(!confirm('Import this backup and replace the current local progress?'))return;
          state=normalizeImportedState(incoming);labQuery='';labResults=[];labExercise=[];labRevealed.clear();
          state.attempts.forEach(setBest);
          save();toast('Backup imported and validated.','success');render();
        }catch(err){toast(err.message||'Could not import backup.','error');}
        finally{e.target.value='';}
      };
      reader.onerror=()=>{toast('Could not read the selected backup file.','error');e.target.value='';};
      reader.readAsText(file);return;
    }
  });
  document.addEventListener('keydown',e=>{if(e.target.id==='bank-query'&&e.key==='Enter'){e.preventDefault();readBankFilters();bankPage=0;render();}});
  document.addEventListener('submit',e=>{if(e.target.id==='account-form')submitAccount(e);else if(e.target.id==='security-form')submitSecurity(e);else if(e.target.id==='course-publish-form')publishCourse(e);});
  $('#account-dialog').addEventListener('cancel',e=>{if(!account&&!offlineMode)e.preventDefault();});
  $('#security-dialog').addEventListener('cancel',e=>{if(securityBusy){e.preventDefault();return;}closeSecurity();});
  window.addEventListener('storage',e=>{if(e.key===sessionSignalKey)refreshIdentity();});
  window.addEventListener('online',()=>{if(account){cloudPending=true;flushCloud();}});
  window.addEventListener('focus',()=>{if(account&&!$('#account-dialog').open&&!$('#security-dialog').open){cloudPending=true;flushCloud();}});
  window.setInterval?.(()=>{if(route().parts[0]==='leaderboards'&&!document.hidden)loadLeaderboard(leaderboardOffset);},60000);
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;if(route().parts[0]==='settings')render();});
  window.addEventListener('appinstalled',()=>{installPrompt=null;if(route().parts[0]==='settings')render();});
  if(typeof navigator!=='undefined'&&'serviceWorker' in navigator&&window.isSecureContext){navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{offlineReady=true;if(route().parts[0]==='settings')render();}).catch(()=>{});}
  window.addEventListener('hashchange',()=>{render();if(route().parts[0]==='courses')loadCourses();if(route().parts[0]==='groups'){if(groupInvite&&groupInvite.id!==route().parts[1])groupInvite=null;loadGroups();}if(route().parts[0]==='leaderboards')loadLeaderboard(0);if(route().parts[0]==='admin'&&adminRows===null&&account?.admin)loadAdmin(0);});
  $('#mobile-scrim').addEventListener('click',closeSidebar);
  // Restore an active battle and saved theme without losing answers.
  document.documentElement.dataset.theme=state.theme==='dark'?'dark':'light';
  if(!location.hash)location.hash='/dashboard';else render();
  initAccount();
})();
