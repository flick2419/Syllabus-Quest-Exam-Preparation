/* Public app shell only. Never handle API, credentials, user data or navigation to other sites. */
'use strict';
const VERSION='sq-public-v4.0.0';
const PUBLIC_FILES=['/','/index.html','/assets/styles.css','/assets/data.js','/assets/question-selection.js','/assets/learning.js','/assets/study-lab.js','/assets/app.js','/manifest.webmanifest','/assets/icon-192.png','/assets/icon-512.png'];
const allowed=new Set(PUBLIC_FILES);
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(VERSION).then(cache=>cache.addAll(PUBLIC_FILES.map(path=>new Request(path,{cache:'reload',credentials:'same-origin'})))));
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('sq-public-')&&key!==VERSION)await caches.delete(key);await self.clients.claim();})());
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||!allowed.has(url.pathname)||url.search)return;
 event.respondWith((async()=>{
  const cache=await caches.open(VERSION);
  try{
   const response=await fetch(request);
   if(response.ok&&response.type==='basic'&&!/\b(?:no-store|private)\b/i.test(response.headers.get('cache-control')||'')){
    try{await cache.put(request,response.clone());}catch{}
   }
   if(response.ok)return response;
   return await cache.match(request)||response;
  }catch{
   return await cache.match(request)||(request.mode==='navigate'?await cache.match('/index.html'):undefined)||new Response('This public resource is unavailable offline.',{status:503,headers:{'Content-Type':'text/plain'}});
  }
 })());
});
