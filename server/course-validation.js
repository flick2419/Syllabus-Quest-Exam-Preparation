'use strict';
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function keys(x,allowed){
 if(!plain(x)||Object.keys(x).some(k=>!allowed.includes(k)))throw Error('Invalid course structure.');
}
function text(x,max){
 if(typeof x!=='string'||!x.trim()||x.length>max)throw Error('Invalid or oversized course text.');
 return x.trim();
}
function list(x,max,min=1){
 if(!Array.isArray(x)||x.length<min||x.length>max)throw Error('Invalid course item count.');
 return x;
}
function normalizeCourse(input){
 keys(input,['title','university','modules']);
 let topics=0,questions=0;
 const result={title:text(input.title,120),university:text(input.university,120),modules:list(input.modules,12).map((m,i)=>{
  keys(m,['title','topics']);
  return {id:'m'+(i+1),title:text(m.title,100),topics:list(m.topics,30).map((t,j)=>{
   keys(t,['title','notes','questions']);
   if(++topics>80)throw Error('Limit: 80 topics per course.');
   return {id:'m'+(i+1)+'-t'+(j+1),title:text(t.title,140),notes:text(t.notes,4000),questions:list(t.questions,20,0).map((q,k)=>{
    keys(q,['prompt','options','correct','explanation']);
    if(++questions>300)throw Error('Limit: 300 questions per course.');
    const options=list(q.options,6,2).map(o=>text(o,500));
    if(!Number.isInteger(q.correct)||q.correct<0||q.correct>=options.length)throw Error('Correct answer should be a zero-based option index.');
    return {id:'q'+(k+1),prompt:text(q.prompt,1000),options,correct:q.correct,explanation:text(q.explanation,2000)};
   })};
  })};
 })};
 if(Buffer.byteLength(JSON.stringify(result))>300000)throw Error('Course is too large.');
 return result;
}
module.exports={normalizeCourse};
