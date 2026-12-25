/* Personal study analytics. Advisory only; never used for competitive ranks. */
(() => {
  'use strict';
  const DAY=86400000;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const dayKey=(time=Date.now())=>new Date(time).toISOString().slice(0,10);
  function dateValue(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
    const time=Date.parse(value+'T00:00:00Z');
    return Number.isFinite(time)&&dayKey(time)===value?time:null;
  }
  function preferences(input){
    const date=dateValue(input?.examDate);
    return {examDate:date===null?'':dayKey(date),minutes:Number.isInteger(input?.minutes)?clamp(input.minutes,25,240):60,target:Number.isInteger(input?.target)?clamp(input.target,1,40):40};
  }
  function analyze(catalog,state,now=Date.now()){
    const topics=catalog.modules.flatMap(m=>m.topics),questions=catalog.questions;
    const active=new Map(questions.map(q=>[q.id,q])),history=new Map(),seen=new Set();
    const attempts=(Array.isArray(state?.attempts)?state.attempts:[]).filter(a=>a&&Array.isArray(a.answers)&&Number.isFinite(Date.parse(a.completedAt))).slice().sort((a,b)=>Date.parse(a.completedAt)-Date.parse(b.completedAt));
    for(const a of attempts){
      if(a.id&&seen.has(a.id))continue;if(a.id)seen.add(a.id);
      const time=Math.min(now,Date.parse(a.completedAt)),inAttempt=new Set();
      for(const x of a.answers){
        if(!x||!Array.isArray(x.selected)||!x.selected.length||!active.has(x.questionId)||inAttempt.has(x.questionId))continue;
        inAttempt.add(x.questionId);
        const q=active.get(x.questionId),expected=[...q.correct].sort((a,b)=>a-b),actual=[...new Set(x.selected)].sort((a,b)=>a-b);
        const correct=actual.length===expected.length&&actual.every((n,i)=>n===expected[i]);
        const prior=history.get(q.id),streak=correct?Math.min(5,(prior?.streak||0)+1):0;
        // Only a later calendar day advances the interval; rapid replay doesn't inflate it.
        const effective=correct&&prior?.correct&&dayKey(prior.time)===dayKey(time)?prior.streak:streak;
        const interval=correct?[0,1,3,7,14,30][effective]:0;
        history.set(q.id,{correct,streak:effective,time,due:time+interval*DAY});
      }
    }
    const rows=topics.map(t=>{
      const qs=questions.filter(q=>q.topicId===t.id),records=qs.map(q=>history.get(q.id)).filter(Boolean);
      const correct=records.filter(r=>r.correct).length,attempted=records.length,due=records.filter(r=>r.due<=now).length;
      const completed=state?.lessons?.[t.id]?.completed===true;
      const coverage=qs.length?attempted/qs.length:0,accuracy=attempted?correct/attempted:0;
      const mastery=Math.round((completed?20:0)+80*(qs.length?correct/qs.length:0));
      const mastered=completed&&coverage>=.7&&accuracy>=.8&&due===0;
      const reason=records.some(r=>!r.correct)?'Review incorrect answers':due?'Spaced review due':!completed?'Finish the lesson':coverage<.7?'Practice unseen questions':!mastered?'Build accuracy':'Up to date';
      return {id:t.id,title:t.title,moduleId:t.moduleId,mastery,mastered,completed,attempted,total:qs.length,accuracy:attempted?Math.round(accuracy*100):null,due,reason};
    });
    const ordered=rows.slice().sort((a,b)=>Number(b.due>0)-Number(a.due>0)||a.mastery-b.mastery||a.id.localeCompare(b.id));
    const byId=new Map(rows.map(t=>[t.id,t]));
    const revision=questions.map(q=>{const r=history.get(q.id),t=byId.get(q.topicId);return {id:q.id,priority:r?(!r.correct?0:r.due<=now?1:3):2,mastery:t?.mastery||0,due:r?.due||0};}).sort((a,b)=>a.priority-b.priority||a.mastery-b.mastery||a.due-b.due||a.id.localeCompare(b.id));
    return {rows,ordered,revision:revision.map(x=>x.id),due:[...history.values()].filter(r=>r.due<=now).length,mastered:rows.filter(t=>t.mastered).length,readiness:rows.length?Math.round(rows.reduce((n,t)=>n+t.mastery,0)/rows.length):0,attempted:history.size};
  }
  function plan(analysis,input,today=dayKey()){
    const p=preferences(input),start=dateValue(today),end=dateValue(p.examDate);
    if(start===null||end===null||end<=start)return {valid:false,days:[],remaining:0};
    const available=Math.floor((end-start)/DAY),duration=25,perDay=Math.floor(p.minutes/duration);
    const tasks=analysis.ordered.filter(t=>!t.mastered).map(t=>({id:t.id,title:t.title,reason:t.reason,minutes:duration}));
    // A review day can intentionally use less than the daily budget.
    const days=[];let i=0;
    for(let d=0;d<Math.min(available,14)&&i<tasks.length;d++){
      const items=tasks.slice(i,i+perDay);if(!items.length)break;i+=items.length;
      days.push({date:dayKey(start+d*DAY),items,minutes:items.length*duration});
    }
    return {valid:true,days,available,remaining:tasks.length-i,total:tasks.length,capacity:available*perDay,target:p.target,minutes:p.minutes};
  }
  function adaptiveMock(catalog,state,now=Date.now()){
    const ordered=analyze(catalog,state,now).revision,byId=new Map(catalog.questions.map(q=>[q.id,q]));
    return catalog.modules.flatMap(m=>ordered.filter(id=>byId.get(id)?.moduleId===m.id).slice(0,10));
  }
  function activity(state,now=Date.now()){
    const today=dayKey(now),todayTime=dateValue(today),days=new Map(),seen=new Set();
    const bucket=time=>{const timeNum=Date.parse(time);if(!Number.isFinite(timeNum)||timeNum>now)return null;const key=dayKey(timeNum);if(!days.has(key))days.set(key,{lessons:0,attempts:0,answered:0,correct:0});return days.get(key);};
    for(const l of Object.values(state?.lessons||{}))if(l?.completed===true){const d=bucket(l.completedAt);if(d)d.lessons++;}
    for(const a of Array.isArray(state?.attempts)?state.attempts:[]){if(!a?.id||seen.has(a.id)||!Array.isArray(a.answers))continue;seen.add(a.id);const d=bucket(a.completedAt);if(!d)continue;d.attempts++;const answered=a.answers.filter(x=>x&&Array.isArray(x.selected)&&x.selected.length);d.answered+=answered.length;d.correct+=answered.filter(x=>x.correct===true).length;}
    let streak=0,offset=days.has(today)?0:1;while(days.has(dayKey(todayTime-offset*DAY))){streak++;offset++;}
    let longest=0,run=0,last=null;for(const key of [...days.keys()].sort()){const time=dateValue(key);run=last!==null&&time-last===DAY?run+1:1;longest=Math.max(longest,run);last=time;}
    const heatmap=Array.from({length:84},(_,i)=>{const date=dayKey(todayTime-(83-i)*DAY),d=days.get(date);return {date,count:d?d.lessons+d.attempts:0};});
    const week=Array.from({length:7},(_,i)=>{const date=dayKey(todayTime-(6-i)*DAY),d=days.get(date);return {date,answered:d?.answered||0,accuracy:d?.answered?Math.round(d.correct/d.answered*100):null};});
    const xp=Object.values(state?.lessons||{}).filter(l=>l?.completed===true).length*10+[...days.values()].reduce((n,d)=>n+d.attempts*5+d.correct,0);
    const level=Math.floor(xp/100)+1,rank=level>=20?'Grandmaster':level>=12?'Expert':level>=6?'Scholar':level>=3?'Explorer':'Beginner';
    return {streak,longest,heatmap,week,xp,level,rank,nextXP:level*100,challengeDone:(state?.attempts||[]).some(a=>a?.kind==='daily'&&Array.isArray(a.answers)&&a.answers.length===10&&Number.isFinite(Date.parse(a.completedAt))&&dayKey(Date.parse(a.completedAt))===today)};
  }
  globalThis.SQ_LEARNING=Object.freeze({analyze,plan,preferences,dayKey,activity,adaptiveMock});
})();
