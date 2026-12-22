/* Shared unique question selection. */
(() => {
  'use strict';
  const normalize = text => String(text).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const canonical = (id, aliases={}) => Object.hasOwn(aliases,id) ? aliases[id] : id;
  function uniqueQuestions(items, aliases={}) {
    const ids=new Set(), prompts=new Set();
    return items.filter(q=>{
      if(!q)return false;
      const id=canonical(q.id,aliases), prompt=normalize(q.prompt);
      if(ids.has(id)||prompts.has(prompt))return false;
      ids.add(id);prompts.add(prompt);return true;
    });
  }
  function shuffled(items, random=Math.random) {
    const result=[...items];
    for(let i=result.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}
    return result;
  }
  function selectMock(bank,moduleIds,previousIds=[],aliases={},preferredIds=[],random=Math.random) {
    const pool=uniqueQuestions(bank,aliases), used=new Set(previousIds.map(id=>canonical(id,aliases)));
    const preferred=new Set(preferredIds.map(id=>canonical(id,aliases)));
    const result=[];
    for(const moduleId of moduleIds){
      const candidates=shuffled(pool.filter(q=>q.moduleId===moduleId),random);
      const chosen=candidates.filter(q=>preferred.has(q.id)).slice(0,10);
      const ids=new Set(chosen.map(q=>q.id));
      const add=(items,limit)=>{
        for(const q of items){if(chosen.length>=10||limit<=0)break;if(ids.has(q.id))continue;chosen.push(q);ids.add(q.id);limit--;}
      };
      const fresh=candidates.filter(q=>!used.has(q.id));
      for(const [level,target] of [['Foundation',3],['Intermediate',5],['Advanced',2]])add(fresh.filter(q=>q.difficulty===level),Math.max(0,target-chosen.filter(q=>q.difficulty===level).length));
      add(fresh,10-chosen.length);
      for(const [level,target] of [['Foundation',3],['Intermediate',5],['Advanced',2]])add(candidates.filter(q=>q.difficulty===level),Math.max(0,target-chosen.filter(q=>q.difficulty===level).length));
      add(candidates,10-chosen.length);
      result.push(...chosen);
    }
    return shuffled(uniqueQuestions(result,aliases),random);
  }
  globalThis.SQ_SELECTION={normalize,canonical,uniqueQuestions,selectMock};
})();
