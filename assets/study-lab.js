/* Local extractive study assistant. No uploads to servers and no generative model. */
(() => {
 'use strict';
 const STOP=new Set('the a an and or but in on of for to at by from with is are was were be been being as it this that these those what which when where who how why do does did can could should would will may might not no yes its their your our have has had than then there into about also such each more'.split(' '));
 const words=s=>String(s).toLowerCase().normalize('NFKD').match(/[\p{L}\p{N}][\p{L}\p{N}-]{2,}/gu)||[];
 const tokens=s=>words(s).filter(w=>!STOP.has(w));
 const MAX_DOCS=6,MAX_LENGTH=120000;
 function normalizeDocs(input){
  if(!Array.isArray(input))return [];
  const seen=new Set();
  return input.slice(0,MAX_DOCS).filter(d=>d&&typeof d.id==='string'&&/^[a-z0-9-]{1,80}$/i.test(d.id)&&typeof d.name==='string'&&typeof d.text==='string'&&d.text.trim()&&d.text.length<=MAX_LENGTH&&!seen.has(d.id)&&!!seen.add(d.id)).map(d=>({id:d.id,name:d.name.slice(0,120),kind:d.kind==='pyq'?'pyq':'notes',text:d.text}));
 }
 function chunks(docs){
  return normalizeDocs(docs).flatMap(d=>{
   const result=[];let sequence=0;
   for(const p of d.text.split(/\n\s*\n|(?<=[.!?])\s+(?=[A-Z0-9])/u)){
    const s=p.trim();
    for(let i=0;i<s.length;i+=800){const excerpt=s.slice(i,i+800).trim();if(excerpt.length>=12)result.push({docId:d.id,name:d.name,kind:d.kind,index:++sequence,text:excerpt});}
   }
   return result;
  }).slice(0,4000);
 }
 function retrieve(docs,query,limit=5){
  const q=[...new Set(tokens(query))].slice(0,20);if(!q.length)return [];
  const entries=chunks(docs),maps=entries.map(e=>{const t=tokens(e.text),freq=new Map();for(const w of t)freq.set(w,(freq.get(w)||0)+1);return {e,freq,length:t.length};});
  const df=new Map(q.map(w=>[w,maps.filter(m=>m.freq.has(w)).length]));
  return maps.map(({e,freq,length})=>({ ...e,score:q.reduce((n,w)=>n+(freq.has(w)?(1+Math.log(freq.get(w)))*Math.log(1+entries.length/(1+df.get(w))):0),0)/Math.sqrt(Math.max(5,length))})).filter(e=>e.score>0).sort((a,b)=>b.score-a.score||a.docId.localeCompare(b.docId)||a.index-b.index).slice(0,Math.min(10,limit));
 }
 function exercise(docs,query='',limit=10){
  const entries=query.trim()?retrieve(docs,query,10):chunks(docs).filter(e=>e.kind==='notes');
  const terms=new Map();
  for(const e of entries)for(const w of tokens(e.text))if(w.length>=5&&!/^\d/.test(w))terms.set(w,(terms.get(w)||0)+1);
  const pool=[...terms.keys()];const used=new Set(),out=[];
  for(const e of entries){
   const snippets=e.text.split(/(?<=[.!?])\s+|\n/);
   for(const sentence of snippets){
    const count=words(sentence).length;if(count<6||count>48||sentence.length>300)continue;
    const choices=[...new Set(tokens(sentence))].filter(w=>w.length>=5&&terms.has(w)&&!used.has(w)).sort((a,b)=>Math.abs(a.length-8)-Math.abs(b.length-8)||a.localeCompare(b));
    const answer=choices[0];if(!answer)continue;
    const occurrence=sentence.match(/[\p{L}\p{N}][\p{L}\p{N}-]{2,}/gu)?.find(w=>w.toLowerCase().normalize('NFKD')===answer);if(!occurrence)continue;
    const start=sentence.indexOf(occurrence);if(start<0)continue;
    const prompt=sentence.slice(0,start)+'____'+sentence.slice(start+occurrence.length);
    // Exact source-word recall, not inferred correctness or predicted exam questions.
    out.push({id:e.docId+':'+e.index+':'+out.length,prompt,answer:occurrence,source:e.name,index:e.index,excerpt:sentence});used.add(answer);
    if(out.length>=limit)return out;
   }
  }
  return out;
 }
 function pyqMatches(docs,topics){
  const papers=normalizeDocs(docs).filter(d=>d.kind==='pyq');
  return topics.map(t=>{
   const keywords=[...new Set(tokens(t.title))];if(!keywords.length)return {id:t.id,title:t.title,count:0,papers:[]};
   const matching=papers.filter(p=>{const set=new Set(tokens(p.text));const hits=keywords.filter(k=>set.has(k)).length;return hits>=Math.max(1,Math.ceil(keywords.length*.67));});
   return {id:t.id,title:t.title,count:matching.length,papers:matching.map(p=>p.name)};
  }).filter(t=>t.count).sort((a,b)=>b.count-a.count||a.title.localeCompare(b.title));
 }
 globalThis.SQ_STUDY_LAB=Object.freeze({normalizeDocs,retrieve,exercise,pyqMatches,MAX_LENGTH,MAX_DOCS});
})();
