/* Voices — shell + catalog precached, search/details warmed in the background,
   audio network-first with offline-download fallback (Range included).
   Cache names: bump SHELL version on every deploy that changes shell/data;
   AUDIO must stay wfw-audio-v1 forever, or Samuel's downloads vanish. */
const SHELL='wfw-shell-v11', AUDIO='wfw-audio-v1';
const PRECACHE=['./','./index.html','./app.css?v=11','./app.js?v=11','./manifest.webmanifest',
  './data/manifest.json','./data/catalog.json'];
const WARM=['./data/search.en.json','./data/details/archive.json','./data/details/podcasts.json','./audio/water-bed-loop.mp3'];
const AUDIO_HOSTS=['raw.githubusercontent.com','pub-8e7922afef144c8a81b657a25e424b0d.r2.dev'];
self.addEventListener('install',e=>{e.waitUntil((async()=>{
  const c=await caches.open(SHELL);
  /* cache:'reload' — the new shell must come from the network, never from
     the phone's HTTP cache of the previous deploy. */
  await Promise.all(PRECACHE.map(async u=>{
    const r=await fetch(u,{cache:'reload'});
    if(!r.ok)throw new Error('precache '+u+' '+r.status);
    await c.put(u,r);
  }));
  await self.skipWaiting();
  /* Warm the lazy tiers without blocking activation: full offline browse,
     search and details after one online visit, podcasts included. */
  WARM.forEach(u=>fetch(u,{cache:'reload'}).then(r=>r.ok&&c.put(u,r)).catch(()=>{}));
})())});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys()
  .then(ks=>Promise.all(ks.filter(k=>k!==SHELL&&k!==AUDIO).map(k=>caches.delete(k))))
  .then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const req=e.request,url=new URL(req.url);
  if(req.method!=='GET')return;
  const same=url.origin===self.location.origin, audioHost=AUDIO_HOSTS.includes(url.host);
  if(!same&&!audioHost)return; /* L/L's S3 stays out of the worker entirely */
  if((req.destination==='audio'||url.pathname.endsWith('.mp3'))&&(same||audioHost)){
    e.respondWith((async()=>{
      try{return await fetch(req)}catch(err){
        const hit=await (await caches.open(AUDIO)).match(url.href)||await caches.match(url.href);
        if(!hit)throw err;
        const range=req.headers.get('range'); if(!range)return hit;
        const buf=await hit.arrayBuffer(),m=/^bytes=(\d+)-(\d*)$/.exec(range.trim());
        if(!m)return new Response(buf,{headers:{'Content-Type':'audio/mpeg','Accept-Ranges':'bytes'}});
        const start=+m[1],last=Math.min(m[2]===''?buf.byteLength-1:+m[2],buf.byteLength-1);
        if(start>=buf.byteLength)return new Response(null,{status:416});
        return new Response(buf.slice(start,last+1),{status:206,headers:{
          'Content-Type':'audio/mpeg','Accept-Ranges':'bytes',
          'Content-Length':String(last-start+1),
          'Content-Range':`bytes ${start}-${last}/${buf.byteLength}`}});
      }})());
    return;
  }
  if(req.mode==='navigate'){e.respondWith(fetch(req).catch(()=>caches.match('./index.html')));return}
  e.respondWith(caches.match(req).then(hit=>{
    const net=fetch(req).then(r=>{if(r&&r.ok){const cp=r.clone();caches.open(SHELL).then(c=>c.put(req,cp))}return r}).catch(()=>hit);
    return hit||net;
  }));
});
