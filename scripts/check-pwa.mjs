import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const manifest=JSON.parse(readFileSync('manifest.webmanifest','utf8'));
assert.equal(manifest.display,'standalone');assert.equal(manifest.scope,'/');
for(const icon of manifest.icons){const image=readFileSync(icon.src.slice(1));assert.equal(image.readUInt32BE(16),parseInt(icon.sizes));assert.equal(image.readUInt32BE(20),parseInt(icon.sizes));}
const handlers={},stored=new Map(),deleted=[],installed=[];let available=true,header='',writes=0;
const origin='https://test.invalid';
const req=(path,method='GET',mode='cors')=>({url:new URL(path,origin).href,method,mode});
const cache={addAll:async files=>{installed.push(...files.map(f=>new URL(f.url).pathname));},match:async r=>stored.get(typeof r==='string'?new URL(r,origin).href:r.url),put:async(r,v)=>{writes++;stored.set(r.url,v);}};
const ctx={self:{location:{origin},clients:{claim:async()=>{}},addEventListener:(name,fn)=>handlers[name]=fn},URL,Set,Request:class{constructor(path){Object.assign(this,req(path));}},Response,fetch:async request=>{if(!available)throw Error('offline');return {ok:true,type:'basic',headers:{get:()=>header},clone:()=>({cached:true})};},caches:{open:async()=>cache,keys:async()=>['sq-public-old','different-app','sq-public-v3.4.0'],delete:async k=>deleted.push(k)}};
runInNewContext(readFileSync('sw.js','utf8'),ctx);
let pending;handlers.install({waitUntil:p=>pending=p});await pending;
assert.ok(installed.includes('/assets/data.js')&&installed.includes('/manifest.webmanifest'));assert.ok(installed.every(p=>!p.startsWith('/api/')));
handlers.activate({waitUntil:p=>pending=p});await pending;assert.deepEqual(deleted,['sq-public-old']);
function fetchEvent(request){let result;handlers.fetch({request,respondWith:p=>result=p});return result;}
assert.equal(fetchEvent(req('/api/sq')),undefined);assert.equal(fetchEvent(req('/api/sq','POST')),undefined);assert.equal(fetchEvent(req('https://external.invalid/assets/app.js')),undefined);assert.equal(fetchEvent(req('/assets/app.js?token=x')),undefined);assert.equal(fetchEvent(req('/assets/app.js','POST')),undefined);
await fetchEvent(req('/assets/app.js'));assert.equal(writes,1);
header='private, no-store';await fetchEvent(req('/assets/learning.js'));assert.equal(writes,1);
available=false;assert.equal((await fetchEvent(req('/assets/app.js'))).cached,true);
assert.equal((await fetchEvent(req('/assets/learning.js'))).status,503);
console.log('PWA manifest, icon dimensions, public-only install, cache isolation, API bypass, private response exclusion, offline fallback passed.');
