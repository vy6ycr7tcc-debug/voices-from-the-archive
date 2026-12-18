"use strict";
/* Voices from the Archive — revised interface, 2026-12-18. Engine unchanged from the rebuild;
   One permanent plain <audio> element (in index.html). No Web Audio anywhere
   in playback, no element churn, hide/show touches nothing but a save.
   Narrations and podcasts are the same kind of episode and share every path:
   progress, played, Continue, queue, auto-advance, Media Session. */
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=s=>{s=Math.max(0,Math.round(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+":"+String(m).padStart(2,"0"):m)+":"+String(x).padStart(2,"0")};
const I={play:'<svg viewBox="0 0 24 24"><path d="M8.6 6.7c0-.8.9-1.3 1.6-.9l8.6 5.3c.7.4.7 1.4 0 1.8l-8.6 5.3c-.7.4-1.6-.1-1.6-.9Z"/></svg>',
pause:'<svg viewBox="0 0 24 24"><rect x="7.4" y="5" width="3.4" height="14" rx="1.4"/><rect x="13.2" y="5" width="3.4" height="14" rx="1.4"/></svg>',
prev:'<svg class="ic" viewBox="0 0 24 24"><path d="M6 5v14"/><path d="M19 5v14L9 12z" style="fill:currentColor;stroke:none"/></svg>',
next:'<svg class="ic" viewBox="0 0 24 24"><path d="M18 5v14"/><path d="M5 5v14l10-7z" style="fill:currentColor;stroke:none"/></svg>',
close:'<svg class="ic" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'};
function toast(m){const t=$("toast");t.textContent=m;t.classList.add("show");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("show"),2400)}

/* =====================================================================
   The shape of the glass — iPhone Duo geometry the web won't tell us.

   The cover camera is a hole the page doesn't know about. There is no
   CSS env var for it, env(safe-area-inset-right) reports 0 in Safari
   and 0 again in a status-kept installed app, and an installed app
   launches in either of two layouts we don't control. So the insets
   can't come from env() alone: the viewport's own shape says which
   screen this is, and the measured hardware (HARDWARE.md, 2026-12-18)
   says what to stay out of. env() still counts — every side takes the
   larger of what the system reports and what the shape implies.

   Width alone never decides. A normal tall iPhone is 390–440 wide,
   right in the cover's range, but it's twice as tall as it is wide
   and the cover never is, so height and ratio do the distinguishing.
   The bands are ratios with slack rather than exact pixels, because
   Display Zoom's point sizes were never published; the reserved
   columns scale with the width for the same reason.

   Where the shape can't say which side the hardware went, both sides
   stay clear. Cover landscape is 678×466 held either way, with the
   lens at the foot of the right column one way and the top of the
   left the other, and an installed Split View half is 469×669 with
   its rail on whichever edge is outer. Guessing a side would be
   wrong half the time, so those shapes keep both columns empty and
   the content lives between them. */
const STANDALONE=()=>!!(window.navigator.standalone||
  (window.matchMedia&&matchMedia("(display-mode: standalone)").matches));
function duoShape(w,h){
  const r=h/w, coarse=STANDALONE()||!window.matchMedia||matchMedia("(pointer: coarse)").matches;
  const none={name:"plain",t:0,r:0,b:0,l:0};
  if(!coarse)return none;                 /* a resized desktop window isn't a Duo */
  const s=(n,ref)=>Math.round(n*w/ref);   /* columns scale if Display Zoom scaled the points */
  if(w>=900&&w<=1010){                    /* inner, held wide: 951 wide either way */
    if(h>=625)return {name:"inner-land-full",t:0,r:s(84,951),b:34,l:s(84,951)};
    if(h>=500)return {name:"inner-land-safari",t:0,r:0,b:0,l:0};
    return none;                          /* a big iPhone on its side, not the inner display */
  }
  if(w>=820&&w<900&&h>=610&&h<=720)
    return {name:"inner-land-kept",t:0,r:0,b:34,l:0};       /* 867×669: window already excludes the rail */
  if(w>=625&&w<=720&&h>=790){             /* inner portrait, 669 wide */
    if(r>=1.38)return {name:"inner-port-full",t:s(82,669),r:0,b:34,l:0};  /* 669×951: status strip on top */
    return {name:"inner-port",t:0,r:0,b:STANDALONE()?34:0,l:0};           /* kept 869 / Safari 867–902 */
  }
  if(w>=625&&w<=730&&h>=410&&h<=520&&r<.82)
    return {name:"cover-land-full",t:0,r:s(85,678),b:34,l:s(85,678)};     /* 678×466: lens column, side unknown */
  if(w>=540&&w<640&&h>=320&&h<=440)
    return {name:"cover-land-safari",t:0,r:0,b:0,l:0};       /* 594×368/406: Safari keeps the lens outside */
  if(w>=400&&w<=510&&r>=1.34&&r<=1.56&&h>=550&&h<=740){
    /* 466×678 and 469×669 are nine points apart. The ratio tells them
       apart even if Display Zoom moved both: the cover is the taller one. */
    if(r>=1.44)return {name:"cover-full",t:0,r:s(84,466),b:34,l:0};
    return {name:"split-full",t:0,r:s(84,469),b:34,l:s(84,469)};
  }
  if(w>=335&&w<430&&r>=1.42&&r<=1.92)
    /* Cover in Safari (382×580/618), cover kept (382×678), two windows
       (385×571–669). The window already stops at the rail in every one
       of these, so there's no column to reserve — only the home strip
       when this is the installed app. */
    return {name:"compact-port",t:0,r:0,b:(STANDALONE()||h>=640)?34:0,l:0};
  return none;
}
let geoState=null,geoProbe=null,metaFixTO=null;
function envInsets(){
  if(!geoProbe){geoProbe=document.createElement("div");geoProbe.setAttribute("aria-hidden","true");
    geoProbe.style.cssText="position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;"+
      "padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
    document.documentElement.appendChild(geoProbe)}
  const c=getComputedStyle(geoProbe),n=v=>parseFloat(v)||0;
  return {t:n(c.paddingTop),r:n(c.paddingRight),b:n(c.paddingBottom),l:n(c.paddingLeft)};
}
/* WebKit 322083: rotating an installed Duo app in the status-kept layout
   leaves taps offset by ~82pt until something forces relayout, and
   rewriting the viewport meta cleared it every time in the report.
   Orientation flips only — never on a keyboard, never on a toolbar —
   and the original value goes back 50ms later. No reload is involved. */
function relayoutNudge(){
  const m=document.querySelector('meta[name="viewport"]'); if(!m)return;
  const orig=m.getAttribute("content");
  if(!/viewport-fit=cover/.test(orig))return;
  m.setAttribute("content",orig.replace("viewport-fit=cover","viewport-fit=auto"));
  clearTimeout(metaFixTO);
  metaFixTO=setTimeout(()=>{if(m.getAttribute("content")!==orig)m.setAttribute("content",orig)},50);
}
function applyGeometry(reason){
  const w=window.innerWidth,h=window.innerHeight;
  /* A keyboard isn't a new screen. Same width, much less height: keep
     the shape we had, or the rail would vanish mid-note and the sheet
     would jump under his thumbs. */
  if(geoState&&w===geoState.w&&h<geoState.h*.85)return;
  const prev=geoState, shape=duoShape(w,h), env=envInsets();
  const ins={t:Math.max(shape.t,env.t),r:Math.max(shape.r,env.r),
             b:Math.max(shape.b,env.b),l:Math.max(shape.l,env.l)};
  const root=document.documentElement;
  root.style.setProperty("--sat",ins.t+"px"); root.style.setProperty("--sar",ins.r+"px");
  root.style.setProperty("--sab",ins.b+"px"); root.style.setProperty("--sal",ins.l+"px");
  root.dataset.duo=shape.name;
  geoState={w,h,shape:shape.name,ins};
  if(prev&&Math.abs(w-prev.w)>40&&(w>h)!==(prev.w>prev.h)&&
     (STANDALONE()||shape.name!=="plain"||prev.shape!=="plain"))relayoutNudge();
  return geoState;
}
/* A fold is a resize with a timing quirk: innerWidth can still read the
   cover's width right after opening. So never cache a width — measure
   now, next frame, and again shortly after, and let the last honest
   reading win. Playback isn't touched anywhere in here. */
let geoTOs=[];
function geometrySoon(){
  applyGeometry("resize");
  geoTOs.forEach(clearTimeout);
  geoTOs=[0,130,420].map(ms=>setTimeout(()=>{requestAnimationFrame(()=>applyGeometry("settle"))},ms));
}
addEventListener("resize",geometrySoon);
addEventListener("orientationchange",geometrySoon);
if(window.visualViewport)visualViewport.addEventListener("resize",()=>{
  if(!geoState||window.innerWidth!==geoState.w)geometrySoon()});
applyGeometry("boot");

/* ---------- language seam ----------
   Episodes carry languages:{en:{...}} today. Spanish arrives as languages.es
   episode by episode; variant() already falls back to English (and says so)
   for episodes that don't have the chosen language yet. There's deliberately
   no language toggle in the UI until there's Spanish audio to toggle to. */
let LANG="en";
function variant(ep){const v=ep.languages[LANG];if(v&&v.status==="ready")return{v,lang:LANG,fallback:false};
  return{v:ep.languages.en,lang:"en",fallback:LANG!=="en"}}
const titleOf=ep=>variant(ep).v.title;
function audioURL(ep){const a=variant(ep).v.audio;return CAT.hosts[a.host]+a.path+(a.query?"?"+a.query:"")}
const audioPath=ep=>{const a=variant(ep).v.audio;return a.host+a.path+(a.query?"?"+a.query:"")};
const themeName=id=>(THEMES[id]&&(THEMES[id].titles[LANG]||THEMES[id].titles.en))||"";
const collName=id=>{const c=CAT.collections.find(x=>x.id===id);return c?(c.titles[LANG]||c.titles.en):id};

/* ---------- stored state: same keys, same IDs as the live app ----------
   wfw_prog / wfw_played / wfw_saved / vfa:heart:v1 / wfw_sort / wfw_hideplayed
   / wfw_showdl keep their names and shapes, so deploying to the same origin
   keeps Samuel's notes, saved list, played marks and positions.
   New keys are only additions: wfw_last (what was playing), wfw_speed. */
const store={get(k,d){try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}},
 set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){toast("Couldn't save your place — storage is full or blocked.")}}};
let PROG=store.get("wfw_prog",{}), PLAYED=new Set(store.get("wfw_played",[])), SAVED=new Set(store.get("wfw_saved",[]));
let HEART=store.get("vfa:heart:v1",[]); if(!Array.isArray(HEART))HEART=[];
const progKey=(id,lang)=>id+":"+(lang||"en");
function progFor(id,lang){return PROG[progKey(id,lang)]||null}
function migrateProgress(){
  /* One-time, idempotent: legacy {id:{s,t}} -> {"id:en":{s,t,audio_path}}.
     Legacy entries stay put, so a rollback to the old app still finds them.
     The audio path stamp lets the player notice a future re-render instead
     of resuming mid-sentence in audio that changed length under it. */
  let changed=false;
  for(const [k,v] of Object.entries({...PROG})){
    if(k.includes(":")||!v||typeof v.s!=="number")continue;
    if(PROG[progKey(k)])continue;
    const ep=BYID.get(k);
    PROG[progKey(k)]={s:v.s,t:v.t||Date.now(),audio_path:ep?audioPath(ep):null,migrated:true};
    changed=true;
  }
  if(changed)store.set("wfw_prog",PROG);
}
function writeProg(id,lang,s){
  const ep=BYID.get(id);
  PROG[progKey(id,lang)]={s:Math.round(s*10)/10,t:Date.now(),audio_path:ep?audioPath(ep):null};
  PROG[id]={s:Math.round(s),t:Date.now()}; /* keep legacy mirror for rollback */
  store.set("wfw_prog",PROG);
}
function clearProg(id,lang){delete PROG[progKey(id,lang)];delete PROG[id];store.set("wfw_prog",PROG)}
function markPlayed(id){if(!PLAYED.has(id)){PLAYED.add(id);store.set("wfw_played",[...PLAYED])}}

/* ---------- the player ----------
   State is explicit: what's loaded, which queue it came from, and whether a
   restore seek is still pending. Saves are refused while a restore is
   pending or the element hasn't loaded metadata — an unloaded element
   reading 0 can never overwrite a good saved position. That guard, plus
   never replacing the element, is the whole fix for the December bug. */
const audio=$("audio");
const P={id:null,lang:"en",queue:[],queueLabel:"",pending:null, /* {id,target} */
  error:null,buffering:false,lastUserSeek:0,lastSave:0,intended:0};
let speed=parseFloat(localStorage.getItem("wfw_speed"))||1;
const SPEEDS=[1,1.25,1.5,1.75,2,0.75];
const SLEEPS=[0,15,30,60,120]; let sleepIx=0,sleepTO=null;
const currentEp=()=>P.id?BYID.get(P.id):null;
function duration(){return (isFinite(audio.duration)&&audio.duration>0)?audio.duration:(currentEp()?variant(currentEp()).v.duration_sec:0)}
function effectiveTime(){return P.pending?P.pending.target:(audio.readyState>=1?audio.currentTime:P.intended)}

function saveFromElement(reason){
  if(!P.id||P.pending)return false;                       /* restore not landed yet */
  if(audio.dataset.episodeId!==P.id)return false;         /* element isn't this episode */
  if(audio.readyState<1||!isFinite(audio.duration)||audio.duration<=0)return false;
  const pos=audio.currentTime; if(!isFinite(pos))return false;
  const saved=progFor(P.id,P.lang);
  /* A near-zero reading shortly after a load, with a good place saved and no
     explicit seek from Samuel, is a loading artifact — never a real place. */
  if(pos<1.5&&saved&&saved.s>30&&Date.now()-P.lastUserSeek>4000)return false;
  if(audio.duration-pos<=5&&pos>10){markPlayed(P.id);clearProg(P.id,P.lang);return true}
  if(pos<2)return false; /* basically the start; nothing worth resuming */
  writeProg(P.id,P.lang,pos); P.lastSave=Date.now(); return true;
}
function saveExplicit(id,lang,sec){ /* Samuel scrubbed or tapped a timestamp: trust it at once */
  const ep=BYID.get(id),dur=ep?variant(ep).v.duration_sec:0;
  if(dur&&dur-sec<=5&&sec>10){markPlayed(id);clearProg(id,lang);return}
  if(sec<2){clearProg(id,lang);return}
  writeProg(id,lang,sec); P.lastSave=Date.now();
}
function persistLast(){store.set("wfw_last",P.id?{id:P.id,lang:P.lang,queue:P.queue,queueLabel:P.queueLabel,t:Date.now()}:null)}

function loadEpisode(id,opts={}){
  const ep=BYID.get(id); if(!ep)return;
  if(P.id&&P.id!==id)saveFromElement("switch");
  const {lang}=variant(ep);
  P.id=id;P.lang=lang;P.error=null;P.buffering=false;
  if(opts.queue&&opts.queue.includes(id)){P.queue=opts.queue.slice();P.queueLabel=opts.queueLabel||""}
  else if(!P.queue.includes(id)){P.queue=defaultQueue(ep);P.queueLabel=defaultQueueLabel(ep)}
  let target=0;
  if(opts.position!=null)target=opts.position;
  else{const pr=progFor(id,lang);
    if(pr&&pr.s>2){
      if(pr.audio_path&&pr.audio_path!==audioPath(ep)){
        /* Audio was re-rendered under this position; keep the fraction, not the second. */
        target=0; toast("This episode was re-recorded since you left it, so it starts fresh.");
      }else target=pr.s;
    }}
  const dur=variant(ep).v.duration_sec||0;
  if(dur&&dur-target<=5)target=0;
  P.intended=target;
  P.pending=target>0?{id,target}:null;
  audio.dataset.episodeId=id;
  audio.src=audioURL(ep);
  audio.playbackRate=speed;
  audio.load();
  persistLast(); paintPlayer(); paintRowsNow(); setMediaSession(ep);
  if(opts.autoplay)playAudio();
}
function playAudio(){
  if(!P.id)return;
  waterGesture(); /* if he left the water on, this tap is what lets iOS create it */
  P.error=null;
  const r=audio.play();
  if(r&&r.catch)r.catch(err=>{
    if(err&&err.name==="AbortError")return; /* a newer load superseded this play */
    P.error=(err&&err.name==="NotAllowedError")
      ?"The browser wouldn't start playback. Tap play again."
      :"This episode's audio couldn't load. Your place is saved.";
    paintPlayer();
  });
}
function togglePlay(){if(!P.id)return; if(audio.paused)playAudio(); else{audio.pause();saveFromElement("pause")}}
function seekTo(sec,opts={}){
  if(!P.id)return;
  const dur=duration(); sec=Math.max(0,dur?Math.min(sec,dur-0.25):sec);
  P.lastUserSeek=Date.now(); P.intended=sec;
  saveExplicit(P.id,P.lang,sec);          /* durable before the element even moves */
  if(audio.readyState>=1){P.pending=null;try{audio.currentTime=sec}catch(e){P.pending={id:P.id,target:sec}}}
  else P.pending={id:P.id,target:sec};
  if(opts.play)playAudio();
  paintPlayer();
}
function step(d,autoplay=true){
  /* The queue belongs to what's playing, never to the tab on screen. */
  const i=P.queue.indexOf(P.id),n=P.queue[i+d];
  if(i<0||!n){toast(d>0?"End of this queue":"Start of this queue");return false}
  loadEpisode(n,{autoplay,queue:P.queue,queueLabel:P.queueLabel}); return true;
}
function defaultQueue(ep){
  if(ep.series)return CAT.episodes.filter(e=>e.series&&e.series.id===ep.series.id)
    .sort((a,b)=>a.series.index-b.series.index).map(e=>e.id);
  if(ep.theme)return CAT.episodes.filter(e=>e.theme===ep.theme).sort(sorters.old).map(e=>e.id);
  return CAT.episodes.filter(e=>e.collection===ep.collection).sort(sorters.old).map(e=>e.id);
}
function defaultQueueLabel(ep){return ep.series?(ep.collection==="podcasts"?"Law of One Podcast":"Ra — The Law of One")
  :(ep.theme?themeName(ep.theme):collName(ep.collection))}

audio.addEventListener("loadedmetadata",()=>{
  audio.playbackRate=speed;
  if(P.pending&&P.pending.id===P.id&&audio.dataset.episodeId===P.id){
    try{audio.currentTime=Math.min(P.pending.target,Math.max(0,audio.duration-0.25))}catch(e){}
  }
  paintPlayer();
});
audio.addEventListener("seeked",()=>{
  if(P.pending&&P.pending.id===P.id&&Math.abs(audio.currentTime-P.pending.target)<2.5)P.pending=null;
  else if(P.pending&&Date.now()-P.lastUserSeek>4000)P.pending=null; /* element settled somewhere real */
  saveFromElement("seeked"); paintPlayer();
});
audio.addEventListener("timeupdate",()=>{
  if(P.pending&&Math.abs(audio.currentTime-P.pending.target)<2.5)P.pending=null;
  if(Date.now()-P.lastSave>4000&&!audio.paused)saveFromElement("timeupdate");
  paintTimes();
});
audio.addEventListener("play",()=>{P.buffering=false;paintPlayer();updatePositionState()});
audio.addEventListener("playing",()=>{P.buffering=false;P.error=null;paintPlayer()});
audio.addEventListener("pause",()=>{saveFromElement("pause");paintPlayer();updatePositionState()});
audio.addEventListener("waiting",()=>{P.buffering=true;paintPlayer()});
audio.addEventListener("stalled",()=>{P.buffering=true;paintPlayer()});
audio.addEventListener("canplay",()=>{P.buffering=false;paintPlayer()});
audio.addEventListener("ratechange",()=>{if(audio.playbackRate&&Math.abs(audio.playbackRate-speed)>.01&&audio.readyState>=1){/* keep label truthful */}paintSpeed()});
audio.addEventListener("error",()=>{
  if(!P.id||!audio.src)return;
  P.buffering=false;
  P.error=navigator.onLine===false?"You're offline and this episode isn't downloaded."
    :"This episode's audio couldn't load. Your place is saved.";
  paintPlayer();
});
audio.addEventListener("ended",()=>{
  if(!P.id)return;
  const finished=P.id; markPlayed(finished); clearProg(finished,P.lang);
  renderContinue();
  if(!step(1,true)){persistLast();paintPlayer()}
});
/* Hide/show: save, and otherwise leave the element completely alone. */
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")saveFromElement("visibility")});
window.addEventListener("pagehide",()=>saveFromElement("pagehide"));
window.addEventListener("beforeunload",()=>saveFromElement("beforeunload"));

/* ---------- Media Session: lock screen and AirPods ---------- */
function artworkURL(){
  if(artworkURL._u)return artworkURL._u;
  const c=document.createElement("canvas");c.width=c.height=512;const x=c.getContext("2d");
  const g=x.createRadialGradient(256,256,10,256,256,300);
  g.addColorStop(0,"#e8c876");g.addColorStop(.25,"#5a4a28");g.addColorStop(1,"#070b16");
  x.fillStyle=g;x.fillRect(0,0,512,512);x.strokeStyle="rgba(240,234,217,.55)";x.lineWidth=3;
  [92,148,208].forEach(r=>{x.beginPath();x.arc(256,256,r,0,6.2832);x.stroke()});
  return artworkURL._u=c.toDataURL("image/png");
}
function setMediaSession(ep){
  if(!("mediaSession" in navigator))return;
  try{navigator.mediaSession.metadata=new MediaMetadata({title:titleOf(ep),
    artist:ep.collection==="podcasts"?"L/L Research":"Voices from the Archive",
    album:P.queueLabel||collName(ep.collection),
    artwork:[{src:artworkURL(),sizes:"512x512",type:"image/png"}]})}catch(e){}
}
function updatePositionState(){
  if(!("mediaSession" in navigator)||!navigator.mediaSession.setPositionState)return;
  const d=duration(); if(!d||!isFinite(d))return;
  try{navigator.mediaSession.setPositionState({duration:d,playbackRate:audio.playbackRate||1,
    position:Math.min(effectiveTime(),d)})}catch(e){}
}
if("mediaSession" in navigator){
  const h=(a,f)=>{try{navigator.mediaSession.setActionHandler(a,f)}catch(e){}};
  h("play",playAudio); h("pause",()=>{audio.pause();saveFromElement("pause")});
  h("previoustrack",()=>step(-1,true)); h("nexttrack",()=>step(1,true));
  h("seekbackward",d=>seekTo(effectiveTime()-((d&&d.seekOffset)||15)));
  h("seekforward",d=>seekTo(effectiveTime()+((d&&d.seekOffset)||30)));
  h("seekto",d=>{if(d&&d.seekTime!=null)seekTo(d.seekTime)});
  h("stop",()=>{audio.pause();saveFromElement("pause")});
}

/* ---------- data ---------- */
let CAT={episodes:[],collections:[],themes:[],hosts:{}},BYID=new Map(),THEMES={};
let SEARCH=null,DETAILS={archive:null,podcasts:null};
const lazy={};
function fetchJSON(url){return lazy[url]||(lazy[url]=fetch(url).then(r=>{if(!r.ok)throw new Error(url+" "+r.status);return r.json()}).catch(e=>{delete lazy[url];throw e}))}
async function loadSearch(){if(SEARCH)return;const d=await fetchJSON("data/search.en.json");SEARCH=new Map(d.docs.map(x=>[x.id,x.text]))}
async function loadDetails(kind){if(!DETAILS[kind])DETAILS[kind]=await fetchJSON("data/details/"+kind+".json");return DETAILS[kind]}
const fold=s=>String(s||"").replace(/’/g,"'").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
function sortTime(ep){if(ep.date)return Date.parse(ep.date);
  if(ep.series&&ep.series.id==="ra-contact")return Date.UTC(1981,0,15)+ep.series.index*864e5; /* sort proxy only, never displayed */
  return ep.order*864e5}
const sorters={new:(a,b)=>sortTime(b)-sortTime(a)||b.order-a.order,old:(a,b)=>sortTime(a)-sortTime(b)||a.order-b.order,
 long:(a,b)=>variant(b).v.duration_sec-variant(a).v.duration_sec,short:(a,b)=>variant(a).v.duration_sec-variant(b).v.duration_sec};

/* =====================================================================
   Revised interface (DESIGN.md, 2026-12-18). The interface Samuel lived
   in, carried across to the engine above: one episode sheet with two
   states, fifteen topic doorways, rows that can keep things, search that
   behaves like search, the water bed as a second plain element, and 48
   gold bars that are honest atmosphere. Nothing below touches the main
   element's guarantees.
   ===================================================================== */

/* ---------- browse state: search and filters live per tab ---------- */
let view="archive",filtered=[],shown=0,activeTheme=null,activeEntity="All",activeColl="All",topicsOpen=false;
let sortMode=localStorage.getItem("wfw_sort")||"new";
const TAB={
  archive:{q:"",hide:localStorage.getItem("wfw_hideplayed")==="1",
           dl:localStorage.getItem("wfw_showdl")==="1",saved:false},
  podcasts:{q:"",hide:false,dl:false,saved:false}};
const S=()=>TAB[view];
const PAGE=40;
let deepOnly=new Set(), homeScroll=null, wasFiltered=false;
const HUES={Hatonn:222,Latwii:265,Latui:265,Oxal:190};
function hash(s){let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h}
/* artFor verbatim from the old app, third complementary gradient and all */
function artFor(e){
  const ent=(e.entities&&e.entities[0])||"Hatonn";
  const base=HUES[ent.replace(/\s/g,"")]??222;
  const h1=(base+hash(e.id)%36+360)%360, h2=(h1+44)%360;
  return "background:"+
    "radial-gradient(120% 90% at 18% 8%, hsla("+h1+",62%,42%,.85), transparent 55%),"+
    "radial-gradient(110% 100% at 85% 90%, hsla("+h2+",58%,30%,.9), transparent 55%),"+
    "radial-gradient(70% 60% at 60% 30%, hsla("+((h1+180)%360)+",50%,60%,.28), transparent 60%),"+
    "linear-gradient(160deg, hsl("+h1+",45%,13%), hsl("+h2+",48%,7%));";
}
const ORB='<svg class="orb" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;opacity:.5">'
  +'<g fill="none" stroke="rgba(240,234,217,.28)" stroke-width="1">'
  +'<circle cx="100" cy="100" r="34"/><circle cx="100" cy="100" r="58" opacity=".6"/><circle cx="100" cy="100" r="84" opacity=".35"/>'
  +'<circle cx="100" cy="100" r="5" fill="rgba(232,200,118,.9)" stroke="none"/></g></svg>';
I.clock='<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>';
I.check='<svg class="ic" viewBox="0 0 24 24"><path d="M4.5 12.5l5 5 10-11"/></svg>';
I.heart='<svg class="ic" viewBox="0 0 24 24"><path d="M12 20.5C7 16.5 3.5 13.3 3.5 9.6 3.5 7 5.5 5 8 5c1.6 0 3.1.8 4 2.1C12.9 5.8 14.4 5 16 5c2.5 0 4.5 2 4.5 4.6 0 3.7-3.5 6.9-8.5 10.9z"/></svg>';
I.dl='<svg class="ic" viewBox="0 0 24 24"><path d="M12 4v11"/><path d="M7.5 11.5L12 16l4.5-4.5"/><path d="M5 19.5h14"/></svg>';
I.share='<svg class="ic" viewBox="0 0 24 24"><path d="M12 16V5"/><path d="M8.5 8.5L12 5l3.5 3.5"/><path d="M6 12v7a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-7"/></svg>';
I.music='<svg class="ic" viewBox="0 0 24 24"><path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/></svg>';

/* ---------- the shoreline ----------
   Every episode keeps one seeded twilight: the same hue, the same low sun,
   the same glitter path, whether Samuel meets it as the home horizon, a
   row in a list, the sheet, or the mini player. Scenes are painted once
   onto a single canvas each — no SVG node forests in a windowed list, no
   animation in lists, nothing for the battery to notice. Gold only appears
   where light would: the sun, its glitter, the playing bars, the live edge
   of progress. Active things are lit, never painted in. */
const SHORE=new Map();
function shoreRng(s){let a=s>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);
  t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function shoreOf(key){
  if(SHORE.has(key))return SHORE.get(key);
  const ep=BYID.get(key), r=shoreRng(hash("shore~"+key));
  let hue,sun;
  if(ep){
    /* the episode's old artFor hue, carried across so a session still feels
       like itself; the sun stays right of centre, where the words aren't */
    const ent=(ep.entities&&ep.entities[0])||"Hatonn";
    hue=((HUES[ent.replace(/\s/g,"")]??222)-12+hash(ep.id)%60+360)%360;
    sun=.70+r()*.15;
  }else if(key.startsWith("topic:")){
    const fam=[186,198,214,228,244,260,276,322];
    hue=(fam[hash(key)%fam.length]+hash(key+"h")%16)%360;
    sun=.16+r()*.68; /* places along one coast: the sun moves as you walk */
  }else{hue=key==="oracle"?252:key==="heart"?288:206; sun=key==="oracle"?.84:.80}
  const sh={key,hue,sun,warm:.68+r()*.34,head:.24+r()*.14,headH:.7+r()*.6,
    glitterSeed:hash(key+"~glitter"),starSeed:hash(key+"~stars"),waveSeed:hash(key+"~waves")};
  SHORE.set(key,sh); return sh;
}
/* Twilight with the lightness capped where words live. The sky is dark at
   the top for every seed, the rose band never gets bright enough to fight a
   kicker, and only the last few pixels above the water reach amber. A
   contact sheet across the catalog's hues is how these numbers were chosen. */
function shoreSky(ctx,sh,y0,y1){
  const h=sh.hue,w=sh.warm,g=ctx.createLinearGradient(0,y0,0,y1);
  g.addColorStop(0,`hsl(${h},58%,4%)`);
  g.addColorStop(.32,`hsl(${h},50%,9%)`);
  g.addColorStop(.58,`hsl(${(h+14)%360},40%,15%)`);
  g.addColorStop(.77,`hsl(${(h+40)%360},33%,20%)`);
  g.addColorStop(.90,`hsl(338,${Math.round(34*w)}%,${Math.round(26*w+2)}%)`);
  g.addColorStop(.975,`hsl(18,${Math.round(48*w)}%,38%)`);
  g.addColorStop(1,`hsl(34,66%,56%)`);
  return g;
}
function shoreWater(ctx,sh,y0,y1){
  const h=sh.hue,g=ctx.createLinearGradient(0,y0,0,Math.max(y1,y0+1));
  g.addColorStop(0,`hsl(328,24%,15%)`);
  g.addColorStop(.07,`hsl(${(h+8)%360},38%,11%)`);
  g.addColorStop(.30,`hsl(${h},44%,8%)`);
  g.addColorStop(.70,`hsl(218,50%,6%)`);
  g.addColorStop(1,`#050b17`);
  return g;
}
function shoreHzLine(ctx,sh,W,alpha){
  const s=sh.sun,g=ctx.createLinearGradient(0,0,W,0);
  g.addColorStop(0,"rgba(233,176,116,0)");
  g.addColorStop(Math.max(0,s-.42),`rgba(233,176,116,${.22*alpha})`);
  g.addColorStop(s,`rgba(255,232,190,${alpha})`);
  g.addColorStop(Math.min(1,s+.30),`rgba(233,176,116,${.30*alpha})`);
  g.addColorStop(1,"rgba(233,176,116,0)");
  return g;
}
function shoreGlow(ctx,x,y,rx,ry,alpha){
  ctx.save(); ctx.translate(x,y); ctx.scale(1,ry/rx);
  const g=ctx.createRadialGradient(0,0,0,0,0,rx);
  g.addColorStop(0,`rgba(240,178,110,${alpha})`);
  g.addColorStop(.55,`rgba(200,120,110,${alpha*.3})`);
  g.addColorStop(1,"rgba(200,120,110,0)");
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,rx,0,6.29); ctx.fill(); ctx.restore();
}
function shoreSun(ctx,x,y,r){
  shoreGlow(ctx,x,y,r*4.6,r*4.6,.5);
  const g=ctx.createRadialGradient(x,y-r*.16,r*.1,x,y,r);
  g.addColorStop(0,"#fff6e0"); g.addColorStop(.4,"#f9dfae");
  g.addColorStop(.72,"#efbe7e"); g.addColorStop(1,"#dd9a63");
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,r,0,6.29); ctx.fill();
}
function shoreGlitter(ctx,sh,W,hz,depth,dimLeft){
  const r=shoreRng(sh.glitterSeed),sunX=W*sh.sun,rows=Math.max(5,Math.round(depth/4.5));
  for(let i=0;i<rows;i++){
    const t=rows<2?0:i/(rows-1), y=hz+4+Math.pow(t,1.5)*depth;
    const spread=7+t*W*.105, n=1+Math.round(r()*2+t*2);
    for(let j=0;j<n;j++){
      const cx=sunX+(r()-.5)*2*spread;
      const w=(4+r()*14)*(.55+t*1.1)*(1-Math.abs(cx-sunX)/(spread*2.6));
      if(w<2)continue;
      const warm=r();
      ctx.fillStyle=warm<.65?"#f7d79e":warm<.88?"#eeb287":"#e09a8a";
      /* the words win: glitter that would sit behind a title steps back */
      let a=(.95-t*.72)*(.45+r()*.55);
      if(dimLeft&&cx<W*.74&&y<hz+118)a*=.30;
      ctx.globalAlpha=Math.max(0,a);
      const hh=t<.4?1.6:2.2;
      ctx.beginPath();
      if(ctx.roundRect)ctx.roundRect(cx-w/2,y,w,hh,1.2); else ctx.rect(cx-w/2,y,w,hh);
      ctx.fill();
    }
  }
  ctx.globalAlpha=1;
}
function shoreStars(ctx,sh,W,hz,n){
  const r=shoreRng(sh.starSeed);
  for(let i=0;i<n;i++){
    const x=r()*W,y=Math.pow(r(),1.5)*hz*.74,s=r();
    ctx.globalAlpha=(.16+r()*.62)*(1-y/(hz*1.15));
    ctx.fillStyle=s<.8?"#cdd8f5":"#f3e2c0";
    ctx.beginPath(); ctx.arc(x,y,s<.85?.8:1.25,0,6.29); ctx.fill();
  }
  ctx.globalAlpha=1;
}
function shoreHeadland(ctx,sh,W,hz,side,h){
  const w=W*sh.head,x0=side<0?-10:W+10,x1=side<0?w:W-w;
  ctx.beginPath(); ctx.moveTo(x0,hz+2);
  ctx.bezierCurveTo(x0+(x1-x0)*.25,hz-h,x0+(x1-x0)*.55,hz-h*.82,x0+(x1-x0)*.78,hz-h*.34);
  ctx.bezierCurveTo(x0+(x1-x0)*.92,hz-h*.08,x1,hz,x1,hz+2); ctx.closePath();
  ctx.fillStyle="rgba(8,12,34,.94)"; ctx.fill();
  ctx.strokeStyle="rgba(240,190,140,.20)"; ctx.lineWidth=1; ctx.stroke();
}
function shoreWaves(ctx,sh,W,H,hz){
  const r=shoreRng(sh.waveSeed);
  ctx.strokeStyle="rgba(150,195,235,.055)"; ctx.lineWidth=1;
  for(let i=0;i<14;i++){
    const y=hz+10+Math.pow(i/13,1.35)*Math.max(0,H-hz-16),amp=1.1+r()*1.6,len=90+r()*160,ph=r()*7;
    ctx.beginPath();
    for(let x=-10;x<=W+20;x+=14){const yy=y+Math.sin(x/len*6.28+ph)*amp;
      x<0?ctx.moveTo(x,yy):ctx.lineTo(x,yy)}
    ctx.stroke();
  }
}
/* One static painting per canvas. kind: scene (hero/sheet, sun is a DOM orb
   so it can be the button), coast (a topic's or the latest's small horizon),
   thumb (mini player, related). Same seed in, same shore out, at any size. */
function paintShore(cv){
  const kind=cv.dataset.kind||"scene", sh=shoreOf(cv.dataset.shore);
  const W=cv.clientWidth,H=cv.clientHeight; if(!W||!H)return;
  const dpr=Math.min(2,window.devicePixelRatio||1);
  cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr);
  const ctx=cv.getContext("2d"); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,W,H);
  if(kind==="coast"){
    const hz=H*.58,sunX=W*sh.sun;
    /* the sky only gathers near its own sun — the rest stays night */
    ctx.save();
    const m=ctx.createLinearGradient(0,0,W,0);
    m.addColorStop(0,"rgba(0,0,0,0)"); m.addColorStop(Math.max(0,sh.sun-.42),"rgba(0,0,0,0)");
    m.addColorStop(sh.sun,"rgba(0,0,0,1)"); m.addColorStop(Math.min(1,sh.sun+.42),"rgba(0,0,0,0)");
    m.addColorStop(1,"rgba(0,0,0,0)");
    ctx.fillStyle=shoreSky(ctx,sh,0,hz); ctx.fillRect(0,0,W,hz);
    ctx.globalCompositeOperation="destination-in"; ctx.fillStyle=m; ctx.fillRect(0,0,W,hz);
    ctx.restore();
    shoreGlow(ctx,sunX,hz,58,15,.8);
    ctx.fillStyle="#f9e2b4"; ctx.beginPath(); ctx.arc(sunX,hz-3.2,4.4,0,6.29); ctx.fill();
    ctx.fillStyle=shoreHzLine(ctx,sh,W,.95); ctx.fillRect(0,hz,W,1);
    shoreGlitter(ctx,sh,W,hz,H-hz-4,false);
    return;
  }
  if(kind==="thumb"){
    const hz=H*.62;
    ctx.fillStyle=shoreSky(ctx,sh,0,hz); ctx.fillRect(0,0,W,hz);
    ctx.fillStyle=shoreWater(ctx,sh,hz,H); ctx.fillRect(0,hz,W,H-hz);
    shoreStars(ctx,sh,W,hz,16);
    shoreHeadland(ctx,sh,W,hz,-1,5*sh.headH);
    shoreGlow(ctx,W*sh.sun,hz,W*.5,10,.7);
    ctx.fillStyle=shoreHzLine(ctx,sh,W,1); ctx.fillRect(0,hz,W,1);
    shoreSun(ctx,W*sh.sun,hz-4,Math.max(4,W*.11));
    shoreGlitter(ctx,sh,W,hz,H-hz-3,false);
    return;
  }
  const host=cv.closest("[data-hz]")||cv.parentElement;
  const hz=host?Math.round(host.getBoundingClientRect().top-cv.getBoundingClientRect().top
    +(parseFloat(getComputedStyle(host).getPropertyValue("--hz"))||180)):H*.55;
  ctx.fillStyle=shoreSky(ctx,sh,0,hz); ctx.fillRect(0,0,W,hz);
  ctx.fillStyle=shoreWater(ctx,sh,hz,H); ctx.fillRect(0,hz,W,H-hz);
  shoreStars(ctx,sh,W,hz,W>700?150:95);
  shoreHeadland(ctx,sh,W,hz,-1,(kind==="sheet"?18:14)*sh.headH);
  if(kind==="sheet")shoreHeadland(ctx,sh,W,hz,1,8*sh.headH);
  shoreWaves(ctx,sh,W,H,hz);
  shoreGlow(ctx,W*sh.sun,hz,W*.34,26,.75);
  ctx.fillStyle=shoreHzLine(ctx,sh,W,1); ctx.fillRect(0,hz,W,1);
  if(cv.dataset.glitter!=="0")
    shoreGlitter(ctx,sh,W,hz,Math.min(H-hz-6,W>700?200:170),true);
  const fade=ctx.createLinearGradient(0,Math.max(hz,H-70),0,H);
  fade.addColorStop(0,"rgba(5,11,23,0)"); fade.addColorStop(1,"#050b17");
  ctx.fillStyle=fade; ctx.fillRect(0,Math.max(hz,H-70),W,70);
}
function paintShores(root){
  requestAnimationFrame(()=>(root||document).querySelectorAll("canvas[data-shore]").forEach(paintShore));
}
let shoreResizeTO;
addEventListener("resize",()=>{clearTimeout(shoreResizeTO);
  shoreResizeTO=setTimeout(()=>paintShores(),160)});
const sceneHTML=(key,kind,glitter)=>`<div class="scene" aria-hidden="true"><canvas data-shore="${esc(key)}" data-kind="${kind||"scene"}"${glitter===false?' data-glitter="0"':""}></canvas></div>`;
const coastHTML=key=>`<canvas class="coast" data-shore="${esc(key)}" data-kind="coast" aria-hidden="true"></canvas>`;
const orbHTML=key=>`<span class="sun" aria-hidden="true" style="left:${(shoreOf(key).sun*100).toFixed(1)}%"></span>`;
const shoreVars=key=>{const s=shoreOf(key);return `--sunx:${(s.sun*100).toFixed(1)}%;--sh:${s.hue}`};
const titleClass=t=>t.length>62?" t-long":t.length>40?" t-mid":"";

/* Written dates everywhere. 2026-03-28 is for the catalog, not for him. */
function writtenDate(iso){if(!iso)return "";
  const d=new Date(iso+"T00:00:00");
  return isNaN(d)?"":d.toLocaleDateString(undefined,{month:"long",day:"numeric",year:"numeric"})}
function fmtDate(t){try{return new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}catch(e){return ''}}
function summaryOf(ep){const v=variant(ep).v;
  return v.summary||(ep.collection==="podcasts"&&DETAILS.podcasts&&DETAILS.podcasts[ep.id]
    ?DETAILS.podcasts[ep.id].transcript_summary:"")||""}
const isPod=ep=>ep.collection==="podcasts";
function filteredActive(){const s=S();
  return !!(s.q.trim()||s.hide||s.saved||s.dl||
    (view==="archive"&&(activeTheme||activeEntity!=="All"||activeColl!=="All")))}

/* The queue is the room he was standing in: the filtered list when he
   filtered, otherwise the episode's own series or theme, in order. */
function queueForPlay(ep){
  if(filteredActive()&&filtered.some(e=>e.id===ep.id)&&isPod(ep)===(view==="podcasts")){
    const q=S().q.trim();
    return {queue:filtered.map(e=>e.id),
      queueLabel:q?`Search: ${q}`:(view==="archive"&&activeTheme?themeName(activeTheme)
        :S().saved?"Saved":view==="podcasts"?"Law of One Podcast":"Sessions")};
  }
  return {queue:defaultQueue(ep),queueLabel:defaultQueueLabel(ep)};
}

function applyFilters(opts={}){
  const keep=opts.preserve?{y:window.scrollY,shown}:null;
  const s=S(), q=fold(s.q.trim()), tokens=q?q.split(/\s+/):[];
  let list=CAT.episodes.filter(ep=>view==="podcasts"?isPod(ep):!isPod(ep));
  if(view==="archive"){
    if(activeTheme)list=list.filter(e=>e.theme===activeTheme);
    if(activeEntity!=="All")list=list.filter(e=>(e.entities||[]).includes(activeEntity));
    if(activeColl!=="All")list=list.filter(e=>e.collection===activeColl);
  }
  if(s.hide)list=list.filter(e=>!PLAYED.has(e.id));
  if(s.dl)list=list.filter(e=>dlDone.has(e.id));
  if(s.saved)list=list.filter(e=>SAVED.has(e.id));
  deepOnly=new Set();
  const rank=new Map();
  if(tokens.length)list=list.filter(ep=>{
    const shallow=fold([titleOf(ep),(ep.entities||[]).join(" "),themeName(ep.theme),
      summaryOf(ep),ep.date||"",writtenDate(ep.date)].join(" "));
    const deep=SEARCH?(SEARCH.get(ep.id)||""):shallow;
    const hay=shallow+" "+deep;
    if(!tokens.every(t=>hay.includes(t)))return false;
    const lead=tokens.every(t=>shallow.includes(t));
    rank.set(ep.id,lead?0:1); if(!lead)deepOnly.add(ep.id);
    return true});
  /* Title, voice and summary matches lead; deep-text mentions follow. */
  filtered=list.sort((a,b)=>((rank.get(a.id)||0)-(rank.get(b.id)||0))||(sorters[sortMode]||sorters.new)(a,b));

  /* Search behaves like search: the moment anything is active, Continue,
     Latest and the topics step aside and results start under the finder. */
  const active=filteredActive();
  if(active&&!wasFiltered&&view==="archive")homeScroll=window.scrollY;
  const restore=!active&&wasFiltered&&homeScroll!=null&&!opts.noRestore;
  wasFiltered=active;
  if(view==="archive"){
    $("contWrap").hidden=active||!$("contRow").children.length;
    $("latestWrap").hidden=active||!$("featured").children.length;
    $("topicsWrap").hidden=active;
    $("podHead").hidden=true;
  }else{
    $("contWrap").hidden=true; $("latestWrap").hidden=true; $("topicsWrap").hidden=true;
    $("podHead").hidden=active;
  }

  shown=0;$("grid").innerHTML="";
  const noun=view==="podcasts"?"episodes":"sessions";
  if(s.q.trim()){
    $("listTitle").textContent=`${filtered.length} ${filtered.length===1?noun.slice(0,-1):noun} for “${s.q.trim()}”`;
    $("gridCount").textContent="";
  }else{
    $("listTitle").textContent=view==="podcasts"?"Law of One Podcast"
      :(activeTheme&&view==="archive"?themeName(activeTheme):active?"Sessions":"All sessions");
    $("gridCount").textContent=filtered.length+" "+noun;
  }
  $("empty").hidden=filtered.length>0;
  if(s.saved&&!filtered.length){
    $("empty").querySelector("h3").textContent="No saved episodes yet.";
    $("empty").querySelector("p").textContent="Tap the heart on any episode to save it here.";
  }else{
    $("empty").querySelector("h3").textContent="Nothing in this corner of the archive.";
    $("empty").querySelector("p").textContent="Try a different search or theme.";
  }
  /* Every active filter stays visible and removable above the list, even
     when its chip has scrolled out of the chip row. */
  const chips=[];
  if(s.q.trim())chips.push(["q","“"+s.q.trim()+"”"]);
  if(view==="archive"&&activeTheme)chips.push(["theme",themeName(activeTheme)]);
  if(view==="archive"&&activeEntity!=="All")chips.push(["entity",activeEntity]);
  if(view==="archive"&&activeColl!=="All")chips.push(["coll",collName(activeColl)]);
  if(s.saved)chips.push(["saved","Saved"]);
  if(s.hide)chips.push(["hide","Hide played"]);
  if(s.dl)chips.push(["dl","Downloaded"]);
  $("activeFilter").innerHTML=chips.map(([k,l])=>
    `<button class="fchip on" data-clear="${k}">${esc(l)} ✕</button>`).join("");
  $("activeFilter").querySelectorAll("[data-clear]").forEach(b=>b.onclick=()=>{
    const k=b.dataset.clear, cur=navStack[navIx];
    /* Removing the thing that brought him here is just going back, with
       the scroll position he left behind. Anything else is a new place. */
    if(cur&&((k==="q"&&cur.cause==="search")||(k==="theme"&&String(cur.cause).startsWith("theme:"))
      ||cur.cause===k)){goBack();return}
    navigateList("clear:"+k,()=>{
      if(k==="q")S().q="";
      else if(k==="theme")activeTheme=null;
      else if(k==="entity"){activeEntity="All";$("entSel").value="All"}
      else if(k==="coll"){activeColl="All";$("collSel").value="All"}
      else if(k==="saved")S().saved=false;
      else if(k==="hide"){S().hide=false;if(view==="archive")localStorage.setItem("wfw_hideplayed","0")}
      else if(k==="dl"){S().dl=false;localStorage.setItem("wfw_showdl","0")}
    });
  });
  appendRows();
  const want=keep?keep.shown:(opts.shown||0);
  while(shown<want&&shown<filtered.length)appendRows();
  if(keep){window.scrollTo(0,keep.y);requestAnimationFrame(()=>window.scrollTo(0,keep.y))}
  else if(restore){const y=homeScroll;homeScroll=null;requestAnimationFrame(()=>window.scrollTo(0,y))}
}
function goTheme(t){
  const cur=navStack[navIx];
  if(cur&&cur.cause==="theme:"+t&&$("modal").hidden)return;
  navigateList("theme:"+t,()=>{view="archive";activeTheme=t},{scroll:"head"});
}

/* ---------- the list row: choosing by the writing, keeping in place ---------- */
function rowHTML(ep){
  const v=variant(ep).v,pr=progFor(ep.id),f=pr&&v.duration_sec?Math.min(1,pr.s/v.duration_sec):0;
  const pod=isPod(ep), sum=summaryOf(ep);
  const kicker=pod?`<span>L/L Research podcast</span>`
    :(ep.theme?`<button class="tlink" data-theme="${esc(ep.theme)}">${esc(themeName(ep.theme))}</button>`
              :`<span>${esc(collName(ep.collection))}</span>`)
     +`<span> · EP ${String(ep.order).padStart(2,"0")}</span>`;
  const date=ep.date&&!v.title.includes(ep.date.slice(0,4))?writtenDate(ep.date)
             :(pod?writtenDate(ep.date):"");
  const meta=[];
  if(!pod&&(ep.entities||[]).length)meta.push(`<span>${esc(ep.entities.join(" · "))}</span>`);
  if(date)meta.push(`<span>${esc(date)}</span>`);
  meta.push(`<span class="dur">${I.clock} ${fmt(v.duration_sec)}</span>`);
  if(pr&&pr.s>2)meta.push(`<span>${fmt(Math.max(0,v.duration_sec-pr.s))} left</span>`);
  if(deepOnly.has(ep.id))meta.push(`<span class="mentions">mentions “${esc(S().q.trim())}”</span>`);
  return `<div class="row${P.id===ep.id?" now":""}" data-id="${ep.id}" style="${shoreVars(ep.id)}">
   <div class="row-body">
    <div class="row-kicker">${kicker}${PLAYED.has(ep.id)?`<span class="played-inline"> · ${I.check} Played</span>`:""}</div>
    <button class="row-main" data-act="detail" aria-label="Details: ${esc(v.title)}">
     <h3>${esc(v.title)}</h3>${sum?`<div class="row-sum">${esc(sum)}</div>`:""}
     ${f>0?`<div class="row-prog"><i style="width:${(f*100).toFixed(1)}%"></i></div>`:""}
    </button>
    <div class="row-meta">${meta.join("")}
     ${pod?"":`<button class="dlbtn${dlDone.has(ep.id)?" done":""}" data-dl="${ep.id}" data-act="dl" aria-label="Download for offline listening">${dlIcon(ep.id)}</button>`}
    </div>
   </div>
   <div class="row-btns">
    <button class="row-play" data-act="play" aria-label="${pr&&pr.s>2?"Resume":"Play"} ${esc(v.title)}">${P.id===ep.id&&!audio.paused?I.pause:I.play}</button>
    <button class="svbtn${SAVED.has(ep.id)?" on":""}" data-sv="${ep.id}" data-act="save" aria-label="Save episode for later" aria-pressed="${SAVED.has(ep.id)}">${I.heart}</button>
   </div></div>`;
}
function appendRows(){
  if(shown>=filtered.length)return;
  const next=filtered.slice(shown,shown+PAGE);
  $("grid").insertAdjacentHTML("beforeend",next.map(rowHTML).join(""));
  shown+=next.length;
}
new IntersectionObserver(en=>{if(en[0].isIntersecting)appendRows()},{rootMargin:"900px"}).observe($("sentinel"));
$("grid").addEventListener("click",e=>{
  const t=e.target.closest(".tlink[data-theme]");
  if(t){goTheme(t.dataset.theme);return}
  const b=e.target.closest("[data-act]"); if(!b)return;
  const id=b.closest(".row").dataset.id, ep=BYID.get(id);
  if(b.dataset.act==="play"){
    if(P.id===id)togglePlay(); else loadEpisode(id,{autoplay:true,...queueForPlay(ep)});
    paintRowsNow();
  }else if(b.dataset.act==="save")toggleSaved(id);
  else if(b.dataset.act==="dl")toggleDownload(ep);
  else openEpisode(id);
});
function paintRowsNow(){document.querySelectorAll(".row").forEach(r=>{
  r.classList.toggle("now",r.dataset.id===P.id);
  const b=r.querySelector(".row-play"); if(b)b.innerHTML=(r.dataset.id===P.id&&!audio.paused)?I.pause:I.play;})}
function toggleSaved(id){
  const on=!SAVED.has(id);
  on?SAVED.add(id):SAVED.delete(id);
  store.set("wfw_saved",[...SAVED]);
  document.querySelectorAll(`[data-sv="${id}"]`).forEach(el=>{
    el.classList.toggle("on",on); el.setAttribute("aria-pressed",on?"true":"false");
    if(el.id==="dSave")el.textContent=on?"Saved ✓":"Save";});
  toast(on?"Saved for later":"Removed from saved");
  if(S().saved&&!on&&$("modal").hidden)applyFilters({preserve:true});
}

/* ---------- topics: fifteen doorways first, an index for the rest ----------
   Order and essence lines verbatim from the old app (TOPIC_ORDER/TOPIC_ESS),
   unabridged. Q'uo Q&A points at the merged theme, so the doorway is the
   same and the room behind it holds 57 sessions instead of 22. */
const CURATED=[
 ["meditation-stillness","The daily practice — where the deepest contact happens."],
 ["oneness-reality","No separation: time, light, and the single place."],
 ["love","What the word really means, and why it is difficult."],
 ["service","Why they came, and what they can and cannot do."],
 ["contact-the-craft","Ships overhead, promised landings, and how contact works."],
 ["learning-to-channel","Conditioning, instruments, and how to receive."],
 ["the-turning-of-the-age","Planetary transition — and what is coming."],
 ["the-human-condition","Maturity, suffering, and why things are as they are."],
 ["q-uo-q-a","Open questions from seekers — answered in love and light."],
 ["energy-centers","Chakras, rays, and blockages — how energy moves through you."],
 ["the-journey-catalyst","Catalyst, processing, and the path of the spiritual seeker."],
 ["faith-incarnation","Faith, reincarnation, and the journey between lives."],
 ["guidance-for-seekers","Practical guidance for navigating these times."],
 ["ra-the-law-of-one","The original contact — Don’s questions, Ra’s answers."],
 ["out-of-body-exploration","Robert Monroe’s journeys out of the body — Focus levels, Locale Two, and the rings beyond death."]];
function themesById(){const m=new Map();
  CAT.episodes.forEach(e=>{if(e.theme){if(!m.has(e.theme))m.set(e.theme,[]);m.get(e.theme).push(e)}});
  return m}
function topicCountText(eps){
  const mins=Math.round(eps.reduce((a,e)=>a+variant(e).v.duration_sec,0)/60);
  const len=mins>600?((mins/60).toFixed(1).replace(/\.0$/,"")+" h"):(mins+" min");
  return `${eps.length} session${eps.length>1?"s":""} · ${len}`}
function renderTopics(){
  const byT=themesById();
  $("topics").innerHTML=CURATED.filter(([id])=>byT.has(id)).map(([id,ess])=>{
    const eps=byT.get(id),name=themeName(id);
    return `<div class="topic-card${activeTheme===id?" on":""}" data-theme="${esc(id)}">${coastHTML("topic:"+id)}
     <button class="topic-dl" data-tdl="${esc(id)}" aria-label="Download all sessions in ${esc(name)} for offline listening">${topicDlIcon(id)}</button>
     <button class="topic-main"><div class="topic-name">${esc(name)}</div>
     <div class="topic-ess">${esc(ess)}</div>
     <div class="topic-count">${topicCountText(eps)}</div></button></div>`}).join("");
  const rest=[...byT.entries()].filter(([id])=>!CURATED.some(([c])=>c===id))
    .sort((a,b)=>themeName(a[0]).localeCompare(themeName(b[0])));
  $("topicIndex").innerHTML=!topicsOpen?"":rest.map(([id,eps])=>`
    <div class="tix${activeTheme===id?" on":""}" data-theme="${esc(id)}" style="${shoreVars("topic:"+id)}">
     <button class="tix-main"><span class="tix-name">${esc(themeName(id))}</span>
     <span class="tix-count">${eps.length} session${eps.length>1?"s":""}</span></button>
     <button class="topic-dl" data-tdl="${esc(id)}" aria-label="Download all sessions in ${esc(themeName(id))} for offline listening">${topicDlIcon(id)}</button></div>`).join("");
  $("topicsToggle").textContent=topicsOpen?"Show fewer":`All topics · ${byT.size}`;
  $("topicIndex").hidden=!topicsOpen;
  paintTopicsDl(); paintShores($("topicsWrap"));
}
function topicTap(e){
  const dl=e.target.closest("[data-tdl]");
  if(dl){downloadTopic(dl.dataset.tdl);return}
  const c=e.target.closest("[data-theme]"); if(!c)return;
  if(activeTheme===c.dataset.theme){const cur=navStack[navIx];
    if(cur&&String(cur.cause).startsWith("theme:"))goBack();
    else navigateList("clear:theme",()=>{activeTheme=null})}
  else goTheme(c.dataset.theme);
}
$("topics").addEventListener("click",topicTap);
$("topicIndex").addEventListener("click",topicTap);
$("topicsToggle").onclick=()=>{topicsOpen=!topicsOpen;renderTopics()};

/* ---------- Continue and Latest ---------- */
function progressItems(){
  return Object.entries(PROG).filter(([k])=>k.includes(":"))
    .map(([k,v])=>({id:k.split(":")[0],v,ep:BYID.get(k.split(":")[0])}))
    .filter(x=>x.ep&&x.v.s>3&&variant(x.ep).v.duration_sec-x.v.s>10)
    .sort((a,b)=>(b.v.t||0)-(a.v.t||0))}
function contCard({ep,v}){
  /* the podcast room's own resume: a water row, same shore as everywhere */
  const d=variant(ep).v.duration_sec;
  return `<button class="cont-card water-row" data-cont="${ep.id}" style="${shoreVars(ep.id)}">
   <span class="wr-txt"><b>${esc(titleOf(ep))}</b>
   <span class="wr-sub">Resume at ${fmt(v.s)} · ${fmt(d-v.s)} left${isPod(ep)?" · Podcast":""}</span></span>
   <span class="wr-play">${P.id===ep.id&&!audio.paused?I.pause:I.play}</span>
   <span class="cont-bar"><i style="width:${Math.min(99,v.s/d*100)}%"></i></span></button>`}
function heroHTML({ep,v},rest){
  const d=variant(ep).v.duration_sec,sum=summaryOf(ep),sh=shoreOf(ep.id);
  const playing=P.id===ep.id&&!audio.paused;
  return `<div class="hero" data-hz>${sceneHTML(ep.id,"scene")}
   <button class="cont-card hero-main" data-cont="${ep.id}" aria-label="${playing?"Open":"Resume"} ${esc(titleOf(ep))} at ${fmt(v.s)}">
    <span class="kicker">Continue <span class="warm">listening</span>${isPod(ep)?" · Podcast":""}</span>
    <h1 class="${titleClass(titleOf(ep))}">${esc(titleOf(ep))}</h1>
    ${sum?`<span class="hero-sum">${esc(sum)}</span>`:""}
    <span class="tide"><i style="width:${Math.min(99,v.s/d*100)}%"></i></span>
    <span class="resume-line"><b>${playing?"Playing":"Resume at "+fmt(v.s)}</b><span>· ${fmt(d-v.s)} left</span></span>
   </button>
   <button class="sun sun-play" data-cont="${ep.id}" style="left:${(sh.sun*100).toFixed(1)}%"
     aria-label="${playing?"Pause":"Resume"} ${esc(titleOf(ep))}">${playing?I.pause:I.play}</button>
  </div>
  ${rest.length?`<div class="water-rows">${rest.map(contCard).join("")}</div>`:""}`}
function renderContinue(){
  const items=progressItems().slice(0,8);
  /* Hero horizon for the most recent, the rest as plain water rows directly
     beneath it — visible, not hiding behind swipe dots. Eight is the cap:
     beyond that home stops being home, and the older ones still carry their
     tide lines in every list they appear in. */
  $("contRow").innerHTML=items.length?heroHTML(items[0],items.slice(1)):"";
  $("contWrap").hidden=!items.length||filteredActive()||view!=="archive";
  /* The podcast room keeps only its own resume. */
  const pod=progressItems().find(x=>isPod(x.ep));
  $("podResume").innerHTML=pod?contCard(pod):"";
  paintShores($("contWrap"));
  renderLatest();
}
function latestEpisode(){
  /* Real dates only. Ra sessions carry no date in the catalog, so the old
     Date.parse("Session 49") = 2049 bug can't come back through here; a
     test pins the featured date to the catalog maximum. */
  return CAT.episodes.filter(e=>!isPod(e)&&e.date)
    .sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||b.order-a.order)[0]}
function renderLatest(){
  const ep=latestEpisode(); if(!ep){$("featured").innerHTML="";return}
  const v=variant(ep).v,pr=progFor(ep.id);
  $("featured").innerHTML=`<div class="featured" data-id="${ep.id}">${coastHTML(ep.id)}
   <div class="feat-body">
    <button class="feat-main" data-act="detail">
     <div class="feat-kicker">Latest session · ${esc(writtenDate(ep.date))}</div><h3 class="${titleClass(v.title)}">${esc(v.title)}</h3>
     ${v.summary?`<div class="feat-sum">${esc(v.summary)}</div>`:""}</button>
    <div class="feat-meta"><span>${esc((ep.entities||[])[0]||collName(ep.collection))}</span>
     ${ep.theme?`<span>·</span><button class="tlink" data-theme="${esc(ep.theme)}">${esc(themeName(ep.theme))}</button>`:""}
     <span>·</span><span>${pr&&pr.s>2?"Resume at "+fmt(pr.s):fmt(v.duration_sec)}</span>
     ${PLAYED.has(ep.id)?'<span class="played-inline">· Played</span>':""}</div>
   </div>
   <div class="feat-actions">
    <button class="svbtn${SAVED.has(ep.id)?" on":""}" data-sv="${ep.id}" data-act="save" aria-label="Save episode for later" aria-pressed="${SAVED.has(ep.id)}">${I.heart}</button>
    <button class="dlbtn${dlDone.has(ep.id)?" done":""}" data-dl="${ep.id}" data-act="dl" aria-label="Download for offline listening">${dlIcon(ep.id)}</button>
   </div>
   <button class="playring" data-act="play" aria-label="${pr&&pr.s>2?"Resume":"Play"} the latest session">${P.id===ep.id&&!audio.paused?I.pause:I.play}</button>
  </div>`;
  $("latestWrap").hidden=filteredActive()||view!=="archive";
  paintShores($("latestWrap"));
}
$("featured").addEventListener("click",e=>{
  const t=e.target.closest(".tlink[data-theme]"); if(t){goTheme(t.dataset.theme);return}
  const card=e.target.closest(".featured"); if(!card)return;
  const id=card.dataset.id;
  if(e.target.closest('[data-act="save"]'))toggleSaved(id);
  else if(e.target.closest('[data-act="dl"]'))toggleDownload(BYID.get(id));
  else if(e.target.closest('[data-act="play"]')){
    if(P.id===id)togglePlay(); else loadEpisode(id,{autoplay:true,...queueForPlay(BYID.get(id))});
    renderLatest();
  }else openEpisode(id);
});
function contTap(e){const c=e.target.closest("[data-cont]");if(!c)return;
  if(P.id===c.dataset.cont&&c.classList.contains("sun-play")){togglePlay();renderContinue()}
  else if(P.id===c.dataset.cont)openEpisode(c.dataset.cont);
  else loadEpisode(c.dataset.cont,{autoplay:true,queue:defaultQueue(BYID.get(c.dataset.cont)),
    queueLabel:defaultQueueLabel(BYID.get(c.dataset.cont))})}
$("contRow").addEventListener("click",contTap);
$("podResume").addEventListener("click",contTap);

/* ---------- the water bed, safely ----------
   A second plain looping element that exists only for the water, created
   inside a tap and never at boot. It never touches the main element: no
   shared context, no routing, no gain nodes. The loop seam is fixed in
   the asset (audio/water-bed-loop.mp3 carries the old xfadeLoop() four-
   second equal-power crossfade, baked in), so a plain loop doesn't click.
   Volume 0.12 matches the old bedGain; fades ramp volume on a timer.
   If iOS kills one element in the background, the design assumes it kills
   the water — the narration is the point, and the main element wins. */
const MUS={on:localStorage.getItem("wfw_music")==="1",el:null,fade:null};
function ensureWater(){
  if(MUS.el)return MUS.el;
  const el=document.createElement("audio");
  el.src="./audio/water-bed-loop.mp3"; el.loop=true; el.preload="auto"; el.volume=0;
  el.addEventListener("error",()=>{
    MUS.on=false; localStorage.setItem("wfw_music","0");
    document.querySelectorAll(".musicbtn").forEach(b=>b.classList.remove("on"));
    toast("The water couldn't load. The session itself is fine.");});
  MUS.el=el; return el;
}
function fadeWater(to,secs){
  if(!MUS.el)return;
  const el=MUS.el, from=el.volume, t0=Date.now();
  clearInterval(MUS.fade);
  if(to>0&&el.paused){const r=el.play(); if(r&&r.catch)r.catch(()=>{})}
  MUS.fade=setInterval(()=>{
    const k=Math.min(1,(Date.now()-t0)/(secs*1000));
    el.volume=Math.max(0,Math.min(.12,from+(to-from)*(1-Math.pow(1-k,2))));
    if(k>=1){clearInterval(MUS.fade);
      if(to===0)el.pause(); /* a silent element shouldn't hold the audio session all night */ }
  },60);
}
function waterGesture(){
  /* Called from playAudio, which mostly runs inside a tap. A remembered
     preference makes no sound until he touches something; auto-advance
     outside a gesture only fades an element that already exists. */
  if(MUS.on&&!MUS.el&&navigator.userActivation&&navigator.userActivation.isActive)ensureWater();
}
function waterFollow(){
  if(MUS.on&&!audio.paused&&P.id){if(MUS.el)fadeWater(.12,4)}
  else fadeWater(0,2);
}
audio.addEventListener("play",waterFollow);
audio.addEventListener("pause",()=>fadeWater(0,2));
function musicToggle(){
  MUS.on=!MUS.on;
  localStorage.setItem("wfw_music",MUS.on?"1":"0");
  document.querySelectorAll(".musicbtn").forEach(b=>b.classList.toggle("on",MUS.on));
  if(MUS.on){ensureWater(); if(!audio.paused)fadeWater(.12,4); else toast("The water will come in when the session plays")}
  else fadeWater(0,2);
}

/* ---------- the bars, without an analyser ----------
   48 gold bars, the old gradient verbatim, seeded by the episode id so
   each session keeps its own resting shape. While playing they breathe:
   targets move a few times a second, the level swells and settles over
   about six seconds, and nothing jumps on a beat, because there is no
   beat to jump on. The canvas reads playback state only; it never touches
   the audio element or its stream. */
const REDUCED=matchMedia("(prefers-reduced-motion: reduce)").matches;
function restingShape(id){
  let seed=hash(id)||1;
  const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
  const raw=Array.from({length:48},()=>.25+rnd()*.75);
  return raw.map((v,i)=>{
    const a=raw[Math.max(0,i-1)],b=raw[Math.min(47,i+1)];
    const edge=.55+.45*Math.sin(Math.PI*(i+.5)/48); /* quieter at the edges */
    return Math.min(1,((a+2*v+b)/4)*edge+.12)});
}
function startBars(canvas,ep){
  const rest=restingShape(ep.id);
  let cur=rest.slice(), target=rest.slice(), lastTarget=0, seed=hash(ep.id+"~")||7;
  const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
  const ctx=canvas.getContext("2d");
  const sh=shoreOf(ep.id);
  /* The canvas top is the waterline. Each of the 48 bars hangs from it in
     dashes that thin and fade as they sink, brightest near the sun because
     that's where the light is. Drawing only — playback state in, pixels
     out, the audio stream untouched. */
  function draw(level,alpha){
    const dpr=Math.min(2,window.devicePixelRatio||1);
    const w=canvas.clientWidth*dpr,h=canvas.clientHeight*dpr;
    if(!w||!h)return;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.clearRect(0,0,w,h);
    const n=48,bw=w/n,sunX=w*sh.sun;
    /* the sun's column of light, faint, so the dashes have water to be in */
    const col=ctx.createRadialGradient(sunX,0,0,sunX,0,w*.22);
    col.addColorStop(0,`rgba(240,190,120,${.13*alpha})`); col.addColorStop(1,"rgba(240,190,120,0)");
    ctx.fillStyle=col; ctx.fillRect(0,0,w,h);
    for(let i=0;i<n;i++){
      const x=(i+.5)*bw, d=Math.abs(x-sunX)/w;
      const env=.26+.74*Math.exp(-d*d*4.6);
      const total=Math.max(3*dpr,cur[i]*level*(h-2*dpr)*(.48+.52*env));
      let y=2*dpr, left=total, k=0;
      while(left>1.5*dpr&&y<h){
        const seg=Math.min(left,(3+((i*7+k*3)%6)) *dpr);
        const f=1-(y)/(total+12*dpr);
        ctx.globalAlpha=Math.max(.04,Math.min(1,f))*(.22+env*.78)*alpha;
        ctx.fillStyle=d<.16?"#f6d69e":"#dfb47c";
        const wd=Math.max(2.6*dpr,bw*.20);
        ctx.beginPath();
        if(ctx.roundRect)ctx.roundRect(x-wd/2,y,wd,seg,wd/2); else ctx.rect(x-wd/2,y,wd,seg);
        ctx.fill();
        y+=seg+(2+((i+k*2)%3))*dpr; left-=seg+3*dpr; k++;
      }
    }
    ctx.globalAlpha=1;
  }
  if(REDUCED){requestAnimationFrame(()=>draw(1,.8));return}
  let lastDraw=0,settled=false;
  const loop=t=>{
    if(!document.contains(canvas))return; /* sheet moved on; stop quietly */
    requestAnimationFrame(loop);
    if(t-lastDraw<33)return; /* 30fps is plenty for water; the battery matters more */
    const playing=P.id===ep.id&&!audio.paused;
    if(!playing&&settled&&canvas.width===Math.round(canvas.clientWidth*Math.min(2,window.devicePixelRatio||1)))return; /* paused water rests; it doesn't repaint all night */
    lastDraw=t;
    if(playing&&t-lastTarget>320){
      lastTarget=t;
      target=rest.map(v=>Math.max(.1,Math.min(1,v*(.62+rnd()*.62))));
    }
    if(!playing)target=rest;
    cur=cur.map((v,i)=>v+(target[i]-v)*.07);
    settled=!playing&&cur.every((v,i)=>Math.abs(v-rest[i])<.004);
    const swell=playing?.82+.18*Math.sin(t/6000*2*Math.PI):1;
    draw(swell,P.buffering&&P.id===ep.id?.35:playing?1:.5);
  };
  requestAnimationFrame(loop);
}

/* ---------- sleep: the pill says when it ends ---------- */
let sleepEndsAt=0,sleepLabelTO=null,sleepMinsUntil=0;
const sleepClock=()=>new Date(sleepEndsAt).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"});
function paintSleep(){
  const b=$("pSleep"); if(!b)return;
  b.classList.toggle("on",!!SLEEPS[sleepIx]);
  if(Date.now()<sleepMinsUntil&&SLEEPS[sleepIx])return;
  b.textContent=SLEEPS[sleepIx]?("Until "+sleepClock()):"Sleep";
}
function cycleSleep(){
  sleepIx=(sleepIx+1)%SLEEPS.length; clearTimeout(sleepTO); clearTimeout(sleepLabelTO);
  const m=SLEEPS[sleepIx],b=$("pSleep");
  if(m){
    sleepEndsAt=Date.now()+m*60000;
    sleepMinsUntil=Date.now()+1600;
    if(b){b.textContent="Sleep · "+m+" min";b.classList.add("on")}
    sleepLabelTO=setTimeout(paintSleep,1600); /* then it says when, not how long */
    sleepTO=setTimeout(()=>{audio.pause();saveFromElement("pause");
      sleepIx=0;sleepEndsAt=0;toast("Sleep timer ended");paintPlayer()},m*60000);
  }else{sleepEndsAt=0;sleepMinsUntil=0;paintSleep()}
  paintTimes();
}
function cycleSpeed(){
  const i=SPEEDS.indexOf(speed); speed=SPEEDS[(i+1)%SPEEDS.length];
  audio.playbackRate=speed; localStorage.setItem("wfw_speed",String(speed)); paintSpeed(); updatePositionState();
}

/* ---------- painting the mini player and the sheet's player block ---------- */
function paintSpeed(){document.querySelectorAll(".speedbtn").forEach(b=>b.textContent=(audio.playbackRate||speed)+"×")}
let scrubbing=false,miniScrub=null;
function paintTimes(){
  const d=duration(),t=effectiveTime(),f=d?Math.min(1,t/d):0;
  if(miniScrub==null){
    const mf=$("miniFill"); if(mf)mf.style.width=(f*100)+"%";
    const th=$("miniThumb"); if(th)th.style.left=(f*100)+"%";
  }
  const cur=$("pCur"); if(cur&&!scrubbing)cur.textContent=fmt(t);
  const sc=$("pScrub"); if(sc&&!scrubbing){sc.value=Math.round(f*1000);sc.style.setProperty("--f",(f*100)+"%")}
  const sub=$("miniSub");
  if(sub&&P.id&&miniScrub==null)
    sub.textContent=P.error?"Couldn't load — tap for retry":P.buffering?"Loading…":
      sleepEndsAt?`${fmt(t)} · sleep ${sleepClock()}`
        :`${audio.paused?"Paused":"Playing"} · ${fmt(t)} of ${fmt(d)}`+
         (P.queueLabel?` · ${P.queueLabel}`:"");
      /* the sleep time must fit, so it takes the queue's place entirely */
  if(Math.floor(t)%5===0)updatePositionState();
}
function paintPlayer(){
  const ep=currentEp();
  $("minibar").hidden=!ep;
  if(ep){$("miniTitle").textContent=titleOf(ep);
    if($("miniArt").dataset.id!==ep.id){$("miniArt").dataset.id=ep.id;
      $("miniArt").style.cssText="";
      $("miniArt").innerHTML=`<canvas data-shore="${ep.id}" data-kind="thumb" aria-hidden="true"></canvas>`;
      paintShores($("miniArt"))}
    $("mPlay").innerHTML=audio.paused?I.play:I.pause;$("mNext").innerHTML=I.next;}
  /* Auto-advance or a lock-screen skip while he's looking at the listening
     sheet: the sheet follows the episode instead of describing the old one. */
  if(ep&&sheetMode==="episode"&&sheetId&&sheetId!==P.id&&$("playerBox")&&!$("modal").hidden){
    openEpisode(P.id,{keepScroll:true,nav:"replace"});return;
  }
  const box=$("playerBox");
  if(box&&ep){
    box.classList.toggle("buffering",!!P.buffering);
    const pb=$("pPlay"); if(pb)pb.innerHTML=audio.paused?I.play:I.pause;
    const st=$("pStatus"); if(st)st.textContent=P.buffering?"Loading audio…":"";
    const er=$("pError");
    if(er&&er.hidden===!P.error){/* unchanged */}
    else if(er){er.hidden=!P.error;
      if(P.error){er.innerHTML=`${esc(P.error)}<br><button id="pRetry">Retry</button>`;
        $("pRetry").onclick=()=>{const id=P.id,q=P.queue,l=P.queueLabel,pos=effectiveTime();
          P.id=null;loadEpisode(id,{autoplay:true,queue:q,queueLabel:l,position:pos});renderEpState()};}}
    paintSpeed(); paintSleep();
  }
  renderThumbBar();
  paintTimes(); paintRowsNow();
}
function openSheet(html,keepScroll){
  const sc=$("modal").querySelector(".sheet"), y=keepScroll?sc.scrollTop:0;
  sheetCloseFn=null;                       /* each opener may claim it; the note editor does */
  $("sheetInner").innerHTML=html;$("modal").hidden=false;document.body.style.overflow="hidden";
  sc.scrollTop=y;
  renderThumbBar();
}
function closeSheetQuiet(){$("modal").hidden=true;document.body.style.overflow="";sheetId=null;sheetMode=null;$("thumbBar").hidden=true}
/* =====================================================================
   The thumb bar — Samuel's fix, in his words: "just do the freaking
   bar on the lower right hand side." The X used to live top-right,
   which on the cover is exactly where the camera is, and no env var
   was ever going to say so. Now the sheet's way out sits where his
   thumb already is, inside the content area in every layout: its
   right edge stops 16pt before whatever column the shape reserved,
   and its foot stays clear of the home strip. On the full-bleed
   cover that's x 154–366, y 572–636, the rectangle HARDWARE.md
   called safe everywhere.

   Back earns the first place in it, always, spelled out and
   rightmost where the thumb lands. Then, in a sheet, transport:
   play or pause, and −15 for the sentence that went by
   while he was drifting — but only when there's no doubt what they'd
   act on, so a sheet he's merely looking at doesn't borrow another
   episode's transport. Sleep and Note stay in the player where he
   sets them awake; a bar he'd have to read half-asleep would stop
   being a bar and start being a second interface. */
/* =====================================================================
   Navigation — every place has a way back, and the bar holds it.

   This is the pass Samuel had to ask for, and he was right to be
   exhausted: the app had filters, sheets and tabs, but no back
   button anywhere. A topic was a chip you could scroll away from,
   search didn't even get a chip, My Heart opened an episode and
   forgot the heart, related episodes replaced each other, and the
   browser's own back left the app entirely because nothing ever
   pushed a history entry. An installed app has no Safari chrome to
   rescue anyone from that.

   So places go on a stack now. A list place carries its whole state
   — tab, both tabs' searches and filters, topic, voice, collection,
   sort, how many rows were shown, and the scroll position. A sheet
   place carries its episode or its heart search or its Oracle
   conversation, its own scroll, and the list underneath it. Going
   back restores the place, not an approximation of it.

   The stack and the browser history are the same thing: every place
   pushes a history entry, and popstate walks the stack, so Safari's
   back, an edge swipe and the bar's Back button all do one thing.
   ===================================================================== */
let navStack=[],navIx=-1;
const tabPlace={archive:{scroll:0,shown:40},podcasts:{scroll:0,shown:40}};
const sheetEl=()=>$("modal").querySelector(".sheet");
function listSnapshot(){
  return {view,tab:{archive:{...TAB.archive},podcasts:{...TAB.podcasts}},
    activeTheme,activeEntity,activeColl,sortMode,topicsOpen,
    scroll:Math.round(window.scrollY),shown};
}
function listLabel(){
  const s=S();
  if(s.q.trim())return "“"+s.q.trim()+"”";
  if(view==="archive"&&activeTheme)return themeName(activeTheme);
  if(s.saved)return "Saved";
  if(s.dl)return "Downloaded";
  if(view==="archive"&&activeEntity!=="All")return activeEntity;
  if(view==="archive"&&activeColl!=="All")return collName(activeColl);
  if(s.hide)return view==="podcasts"?"Podcasts · unplayed":"Unplayed";
  return view==="podcasts"?"Podcasts":"Home";
}
function restoreList(s){
  view=s.view; TAB.archive={...s.tab.archive}; TAB.podcasts={...s.tab.podcasts};
  activeTheme=s.activeTheme; activeEntity=s.activeEntity; activeColl=s.activeColl;
  sortMode=s.sortMode; topicsOpen=s.topicsOpen;
  if($("entSel").options.length)$("entSel").value=activeEntity;
  if($("collSel").options.length)$("collSel").value=activeColl;
  $("sortSel").value=sortMode;
  syncTabs(); renderTopics(); renderContinue();
  applyFilters({noRestore:true,shown:s.shown});
  wasFiltered=filteredActive(); homeScroll=null;
  const y=s.scroll;
  window.scrollTo(0,y);
  requestAnimationFrame(()=>window.scrollTo(0,y));
  setTimeout(()=>{if($("modal").hidden&&Math.abs(window.scrollY-y)>4)window.scrollTo(0,y)},90);
  paintShores();
}
function captureCurrent(){
  const e=navStack[navIx]; if(!e)return;
  if($("modal").hidden){
    if(e.kind==="list"){e.state=listSnapshot();
      tabPlace[view]={scroll:e.state.scroll,shown:e.state.shown}}
    return;
  }
  e.sheetScroll=sheetEl().scrollTop;
  if(e.kind==="heart"&&$("heartQ"))e.q=$("heartQ").value;
  if(e.kind==="note"&&$("noteText"))e.draft=$("noteText").value;
  if(e.kind==="episode")e.fromNote=sheetNoteTime;
  if(e.kind==="oracle"&&$("oLog"))e.oracle={log:$("oLog").innerHTML,
    attach:$("oAttach")?$("oAttach").checked:false,input:$("oInput")?$("oInput").value:""};
}
function underlyingList(){
  return $("modal").hidden?listSnapshot():((navStack[navIx]&&navStack[navIx].list)||listSnapshot());
}
function entryUrl(e){
  if(e.kind==="episode")return location.pathname+"?ep="+encodeURIComponent(e.id);
  if(e.kind==="list"&&e.state.view==="podcasts")return location.pathname+"?view=podcasts";
  return location.pathname;
}
function navCommit(e){
  navStack.length=navIx+1; navStack.push(e); navIx++;
  try{history.pushState({nav:navIx},"",entryUrl(e))}catch(err){}
  renderThumbBar();
}
function navInit(){
  navStack=[{kind:"list",cause:"home",label:listLabel(),state:listSnapshot()}]; navIx=0;
  try{history.replaceState({nav:0},"",location.pathname+location.search)}catch(err){}
  renderThumbBar();
}
/* Sheets join the stack the same way lists do. Next, Previous and
   auto-advance replace the episode in place instead — playback moving
   on isn't a place he chose, and Back shouldn't retrace the queue. */
function navSheet(e,opts={}){
  if(opts.nav==="none"||!navStack.length)return;
  if(opts.nav==="replace"&&navStack[navIx]&&navStack[navIx].kind===e.kind){
    Object.assign(navStack[navIx],e,{list:navStack[navIx].list});
    try{history.replaceState({nav:navIx},"",entryUrl(navStack[navIx]))}catch(err){}
    renderThumbBar(); return;
  }
  navCommit(e);
}
function restoreSheetScroll(e){
  if(e.sheetScroll==null)return;
  [0,130,450].forEach(ms=>setTimeout(()=>{
    if(navStack[navIx]===e&&!$("modal").hidden)sheetEl().scrollTop=e.sheetScroll},ms));
}
function navGoTo(ix){
  if(ix<0||ix>=navStack.length||ix===navIx&&false)return;
  captureCurrent(); navIx=ix;
  const e=navStack[navIx];
  if(e.kind==="list"){closeSheetQuiet(); restoreList(e.state)}
  else{
    closeSheetQuiet(); restoreList(e.list);
    if(e.kind==="episode")openEpisode(e.id,{nav:"none",fromNote:e.fromNote});
    else if(e.kind==="heart")openHeart({nav:"none",q:e.q||""});
    else if(e.kind==="oracle")openOracle(e.pre||null,{nav:"none",restore:e.oracle});
    else if(e.kind==="note"){const ep=BYID.get(e.id); if(ep)openNoteEditor(ep,{nav:"none",draft:e.draft||""})}
    restoreSheetScroll(e);
  }
  renderThumbBar();
}
addEventListener("popstate",e=>{
  const ix=e.state&&e.state.nav;
  if(typeof ix==="number"&&navStack[ix])navGoTo(ix);
});
function noteDirty(){
  return sheetMode==="note"&&$("noteText")&&$("noteText").value.trim();
}
function goBack(){
  if(navIx<=0){if(!$("modal").hidden)closeSheetQuiet();renderThumbBar();return}
  if(noteDirty()&&!confirm("Leave this note unwritten?"))return;
  if(history.state&&history.state.nav===navIx)history.back();
  else navGoTo(navIx-1);
}
function navigateList(cause,mutate,opts={}){
  captureCurrent();
  closeSheetQuiet();
  mutate();
  syncTabs(); renderTopics(); renderContinue();
  applyFilters({noRestore:true,shown:opts.shown});
  wasFiltered=filteredActive(); homeScroll=null;
  if(opts.scroll==="head"){
    const y=Math.max(0,$("allHead").getBoundingClientRect().top+window.scrollY-66);
    window.scrollTo(0,y);
  }else if(typeof opts.scroll==="number")window.scrollTo(0,opts.scroll);
  navCommit({kind:"list",cause,label:opts.label||listLabel(),state:listSnapshot()});
  paintShores();
}
function clearListState(keepView){
  const v=keepView?view:"archive";
  view=v; activeTheme=null; activeEntity="All"; activeColl="All";
  TAB[v]={...TAB[v],q:"",hide:false,dl:false,saved:false};
  if($("entSel").options.length)$("entSel").value="All";
  if($("collSel").options.length)$("collSel").value="All";
}
function goHome(){
  if($("modal").hidden&&view==="archive"&&!filteredActive()){window.scrollTo({top:0,behavior:"smooth"});return}
  navigateList("home",()=>clearListState(false),{scroll:0,label:"Home"});
}
function showAllHere(){
  navigateList("clear-all",()=>clearListState(true),
    {scroll:0,label:view==="podcasts"?"Podcasts":"Home"});
}

let sheetCloseFn=null;
const Ihome='<svg class="ic" viewBox="0 0 24 24"><path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 9.5V20h11V9.5"/></svg>';
const Iback='<svg class="ic" viewBox="0 0 24 24"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>';
function renderThumbBar(){
  const bar=$("thumbBar"), e=navStack[navIx], prev=navStack[navIx-1];
  if(!e){bar.hidden=true;return}
  const backBtn=(id)=>prev?`<button class="detail-close tb-close tb-navback" id="${id}" aria-label="Back to ${esc(prev.label||"where you were")}">${Iback}<span>Back</span></button>`:"";
  const homeBtn=navIx>1?`<button class="tb-home" id="tbHome" aria-label="Home">${Ihome}</button>`:"";
  if($("modal").hidden){
    /* Home itself needs no bar. Everywhere else the bar is his way out,
       and it says where he is, because a list scrolled deep doesn't. */
    if(navIx<=0){bar.hidden=true;bar.innerHTML="";return}
    bar.dataset.place="list";
    bar.classList.toggle("above-mini",!$("minibar").hidden);
    bar.innerHTML=`<span class="tb-place" title="${esc(e.label||"")}">${esc(e.label||"")}</span>`
      +homeBtn+backBtn("tbNavBack");
    bar.hidden=false;
  }else{
    bar.dataset.place="sheet"; bar.classList.remove("above-mini");
    const transport=!!P.id&&((sheetMode==="episode"&&P.id===sheetId)||
      sheetMode==="heart"||sheetMode==="oracle");
    bar.innerHTML=(transport?
       `<button class="tb-back" id="tbBack" aria-label="Back 15 seconds">−15</button>`+
       `<button class="tb-play" id="tbPlay" aria-label="Play or pause">${audio.paused?I.play:I.pause}</button>`:"")
      +homeBtn
      +(prev?backBtn("dClose")
            :`<button class="detail-close tb-close" id="dClose" aria-label="Close">${I.close}<span>Close</span></button>`);
    bar.hidden=false;
    if(transport){$("tbBack").onclick=()=>seekTo(effectiveTime()-15);
      $("tbPlay").onclick=togglePlay}
  }
  const bk=$("dClose")||$("tbNavBack"); if(bk)bk.onclick=goBack;
  const hm=$("tbHome"); if(hm)hm.onclick=goHome;
}
function closeSheet(){
  if(!$("modal").hidden&&navIx>0){goBack();return}
  closeSheetQuiet(); renderContinue(); renderThumbBar();
}
$("scrim").onclick=goBack;
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("modal").hidden)goBack()});

/* =====================================================================
   The episode sheet — one sheet, two states. Looking at an episode that
   isn't playing never hijacks playback (no scrub bar in that state, on
   purpose); tapping Resume transforms the same sheet in place, artwork
   and title unmoved, scroll position intact. There is no "Open player"
   anywhere, because there's nowhere else to go.
   ===================================================================== */
let sheetId=null,sheetMode=null,sheetNoteTime=null;
/* The horizon sits just under the words, whatever the title's length — so
   the longest title in the catalog still stands in the sky, and the bars
   always hang from the waterline itself. Measured, then painted once;
   fonts arriving late get one repaint, not a watcher. */
function placeHorizon(){
  const host=document.querySelector(".sheet-shore[data-hz]"); if(!host)return;
  const meta=host.querySelector(".detail-meta,.note-meta")||host.querySelector("h2"); if(!meta)return;
  const hz=Math.round(meta.getBoundingClientRect().bottom-host.getBoundingClientRect().top+30);
  host.style.setProperty("--hz",hz+"px");
  paintShores(host);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{
    if(document.contains(host)&&host.dataset.fonted!=="1"){host.dataset.fonted="1";placeHorizon()}});
}
function openEpisode(id,opts={}){
  const ep=BYID.get(id); if(!ep)return;
  if(opts.nav!=="none"&&opts.nav!=="replace")captureCurrent();
  const under=underlyingList();
  sheetId=id; sheetMode="episode";
  sheetNoteTime=opts.fromNote!=null?opts.fromNote:null;
  const v=variant(ep).v,pod=isPod(ep);
  const kicker=pod?`L/L Research podcast · Episode ${ep.order}`
    :`Episode ${String(ep.order).padStart(2,"0")} · ${esc(collName(ep.collection))}`;
  const meta=pod
    ?`<span>${esc(writtenDate(ep.date))}</span><span>·</span><span>${fmt(v.duration_sec)}</span><span>·</span><span>Jim McCarty · Gary Bean · Austin Bridges</span>`
    :`${(ep.entities||[]).map(x=>`<span class="chip">${esc(x)}</span>`).join("")}
      ${ep.theme?`<span>·</span><button class="tlink" data-theme="${esc(ep.theme)}">${esc(themeName(ep.theme))}</button>`:""}
      <span>·</span><span>${fmt(v.duration_sec)}</span>
      ${ep.date&&!v.title.includes(ep.date.slice(0,4))?`<span>·</span><span>${esc(writtenDate(ep.date))}</span>`:""}`;
  openSheet(`<div class="sheet-shore" data-hz><div class="detail-art" style="${artFor(ep)}">${sceneHTML(ep.id,"sheet")}${orbHTML(ep.id)}</div>
  <div class="detail-body">
   <div class="detail-toprow"><div class="detail-kicker" style="margin:0">${kicker}${PLAYED.has(id)?' · <span style="color:var(--gold-bright)">Played</span>':""}</div>
   <button class="shareicon" id="dShare" aria-label="Share episode">${I.share}</button></div>
   <h2 class="${titleClass(v.title)}">${esc(v.title)}</h2>
   <div class="detail-meta">${meta}</div>
   <div id="epState"></div>
   <div id="dBody"><p class="pod-note">Loading details…</p></div>
  </div></div>`,opts.keepScroll);
  $("sheetInner").querySelectorAll(".tlink[data-theme]").forEach(b=>b.onclick=()=>goTheme(b.dataset.theme));
  $("dShare").onclick=()=>shareEpisode(ep);
  renderEpState();
  placeHorizon();
  loadEpisodeBody(ep);
  navSheet({kind:"episode",id,label:titleOf(ep),list:under,
    fromNote:opts.fromNote!=null?opts.fromNote:null,sheetScroll:sheetEl().scrollTop},opts);
}
const openDetail=openEpisode; /* the name the tests and old links know */
function openPlayer(){if(P.id)openEpisode(P.id)}

function renderEpState(){
  const ep=BYID.get(sheetId), box=$("epState");
  if(!ep||!box)return;
  const cv=document.querySelector(".sheet-shore canvas[data-shore]");
  if(cv&&cv.dataset.glitter!==(P.id===ep.id?"0":undefined)){
    if(P.id===ep.id)cv.dataset.glitter="0"; else delete cv.dataset.glitter;
    if(cv.clientWidth)paintShore(cv)}
  if(P.id===ep.id)renderListening(ep,box); else renderLooking(ep,box);
  renderThumbBar(); paintPlayer();
}
function keepPills(ep,dlFirst){
  const save=`<button class="utilbtn${SAVED.has(ep.id)?" on":""}" id="dSave" data-sv="${ep.id}">${SAVED.has(ep.id)?"Saved ✓":"Save"}</button>`;
  const dl=isPod(ep)?"":`<button class="utilbtn${dlDone.has(ep.id)?" on":""}" id="dDl" data-dl="${ep.id}">${dlLabel(ep.id)}</button>`;
  return (dlFirst?dl+save:save+dl)+`<button class="utilbtn" id="dNote">Note</button>`;
}
function wireKeep(ep){
  $("dSave").onclick=()=>toggleSaved(ep.id);
  const dl=$("dDl"); if(dl)dl.onclick=()=>toggleDownload(ep);
  $("dNote").onclick=()=>openNoteEditor(ep);
}
function renderLooking(ep,box){
  const v=variant(ep).v,pr=progFor(ep.id),has=pr&&pr.s>2;
  box.innerHTML=`
   <button class="bigplay" id="dPlayNow">${I.play} ${has?"Resume · "+fmt(pr.s):"Play"}</button>
   ${has?`<div class="tide ro-prog"><i style="width:${Math.min(100,pr.s/v.duration_sec*100)}%"></i></div>
          <div class="ro-note">${fmt(pr.s)} of ${fmt(v.duration_sec)} · ${fmt(Math.max(0,v.duration_sec-pr.s))} left</div>`:""}
   <div class="p-utils" style="justify-content:flex-start;margin:0 0 6px">
    ${keepPills(ep)}
    ${sheetNoteTime!=null?`<button class="utilbtn" id="dFromNote">Play from ${fmt(sheetNoteTime)}</button>`:""}
    ${has?'<button class="utilbtn" id="dRestart">Start over</button>':""}
   </div>`;
  const start=pos=>{loadEpisode(ep.id,{autoplay:true,...queueForPlay(ep),
      ...(pos!=null?{position:pos}:{})});
    sheetNoteTime=null; renderEpState()}; /* the sheet transforms in place */
  $("dPlayNow").onclick=()=>start(null);
  const rs=$("dRestart"); if(rs)rs.onclick=()=>start(0);
  const fn=$("dFromNote"); if(fn)fn.onclick=()=>start(sheetNoteTime);
  wireKeep(ep);
}
function renderListening(ep,box){
  const i=P.queue.indexOf(P.id),pod=isPod(ep);
  box.innerHTML=`<div class="player" id="playerBox">
    <canvas class="viz" id="dViz" aria-hidden="true"></canvas>
    <div class="p-top"><span class="p-time" id="pCur">${fmt(effectiveTime())}</span>
     <input class="scrub" id="pScrub" type="range" min="0" max="1000" value="0" aria-label="Seek">
     <span class="p-time" id="pDur">${fmt(duration())}</span></div>
    <div id="pStatus" class="queue-note"></div><div class="errorbox" id="pError" hidden></div>
    <div class="p-controls">
     <button class="p-btn sm" id="pBack" aria-label="Back 15 seconds">−15</button>
     <button class="p-btn" id="pPrev" aria-label="Previous in queue">${I.prev}</button>
     <button class="p-btn main" id="pPlay" aria-label="Play or pause"></button>
     <button class="p-btn" id="pNext" aria-label="Next in queue">${I.next}</button>
     <button class="p-btn sm" id="pFwd" aria-label="Forward 30 seconds">+30</button></div>
    <div class="p-utils">
     <button class="utilbtn speedbtn" id="pSpeed"></button>
     <button class="utilbtn musicbtn${MUS.on?" on":""}" id="pMusic">${I.music} Music</button>
     <button class="utilbtn" id="pSleep">Sleep</button></div>
    <div class="p-utils keep">${keepPills(ep,true)}</div>
    <div class="queue-note" id="queueNote">${esc(P.queueLabel||"")} · ${i+1} of ${P.queue.length}${P.queue[i+1]?" · Next: "+esc(titleOf(BYID.get(P.queue[i+1]))):""}</div>
   </div>`;
  $("pPlay").onclick=togglePlay;
  $("pBack").onclick=()=>seekTo(effectiveTime()-15);
  $("pFwd").onclick=()=>seekTo(effectiveTime()+30);
  $("pPrev").onclick=()=>{if(step(-1,true))openEpisode(P.id,{keepScroll:true,nav:"replace"})};
  $("pNext").onclick=()=>{if(step(1,true))openEpisode(P.id,{keepScroll:true,nav:"replace"})};
  $("pSpeed").onclick=cycleSpeed; $("pSleep").onclick=cycleSleep;
  $("pMusic").onclick=musicToggle;
  wireKeep(ep); paintSleep();
  const sc=$("pScrub");
  sc.addEventListener("input",()=>{scrubbing=true;const t=duration()*sc.value/1000;
    $("pCur").textContent=fmt(t);sc.style.setProperty("--f",(sc.value/10)+"%")});
  sc.addEventListener("change",()=>{scrubbing=false;seekTo(duration()*sc.value/1000)});
  startBars($("dViz"),ep);
}
async function shareEpisode(ep){
  const url=location.origin+location.pathname+(isPod(ep)?"?view=podcasts&pod="+ep.order:"?ep="+ep.id);
  if(navigator.share){try{await navigator.share({title:titleOf(ep),url});return}
    catch(e){if(e.name==="AbortError")return}}
  try{await navigator.clipboard.writeText(url);toast("Link copied")}
  catch(e){toast("Couldn't copy the link — it's in the address bar after you open this episode")}
}
async function loadEpisodeBody(ep){
  const id=ep.id,pod=isPod(ep),v=variant(ep).v;
  try{
    const details=await loadDetails(pod?"podcasts":"archive"),d=details[id]||{};
    if(sheetId!==id||!$("dBody"))return;
    if(pod){
      const pts=d.interesting_points||[],tr=v.transcript;
      $("dBody").innerHTML=
       (d.transcript_summary?`<div class="transcript"><h4>Summary — from the transcript</h4><div class="tbody">${esc(d.transcript_summary)}</div></div>`:"")
      +(pts.length?`<div class="pod-points"><h4>Interesting moments</h4>${pts.map(x=>{const s=tsSec(x.timestamp);
        return `<div class="pod-point">${s!=null?`<button class="pod-ts" data-sec="${s}">${esc(x.timestamp)}</button>`:""}<span>${esc(x.point)}</span></div>`}).join("")}</div>`:"")
      +(tr?`<div class="transcript-disclosure"><button id="dTranscript">Transcript</button><div id="dTranscriptBody"></div></div>`:"")
      +`<div class="sources">Audio hosted by L/L Research · <a href="https://www.llresearch.org/podcasts/law-of-one" target="_blank" rel="noopener">llresearch.org</a> · <a href="https://podcasts.apple.com/us/podcast/l-l-researchs-law-of-one-podcast/id1000230848" target="_blank" rel="noopener">Apple Podcasts</a></div>`;
      $("dBody").querySelectorAll(".pod-ts").forEach(b=>b.onclick=()=>{
        const sec=+b.dataset.sec;
        if(P.id!==id){loadEpisode(id,{autoplay:true,...queueForPlay(ep),position:sec});renderEpState()}
        else seekTo(sec,{play:true});
        /* Stay in the moments. The thumb bar has pause; yanking the
           sheet to the top lost the place he was reading. */});
      const tb=$("dTranscript");
      if(tb)tb.onclick=async()=>{
        const body=$("dTranscriptBody");
        if(body.innerHTML){body.innerHTML="";tb.textContent="Transcript";return}
        tb.textContent="Loading transcript…";
        try{const r=await fetch("data/"+tr); if(!r.ok)throw 0;
          body.innerHTML=`<div class="tbody">${esc(await r.text())}</div>`;
          tb.textContent="Hide transcript";
        }catch(e){tb.textContent="Transcript";
          body.innerHTML=`<div class="errorbox">The transcript couldn't load${navigator.onLine===false?" while offline":""}. It'll be here after one online visit.</div>`}};
    }else{
      const rel=CAT.episodes.filter(e=>e.theme&&e.theme===ep.theme&&e.id!==id).slice(0,4);
      /* The summary and the source line. No analysis keywords — those are
         for the search index, and they read as debug output on the page. */
      $("dBody").innerHTML=
       (v.summary?`<div class="transcript"><h4>About this session</h4><div class="tbody">${esc(v.summary)}</div></div>`:"")
      +((d.sources||[]).length?`<div class="sources">${d.sources.map(s=>
          `<div>After ${esc(s.entity)}${s.session_label?" · "+esc(s.session_label):""}${s.date?" · "+esc(s.date):""}</div>`).join("")}</div>`:"")
      +(rel.length?`<div class="related"><h4>Related episodes</h4>${rel.map(r=>
          `<button class="rel" data-rel="${r.id}"><span class="rel-art"><canvas data-shore="${r.id}" data-kind="thumb" aria-hidden="true"></canvas></span>
           <span class="rel-info"><b>${esc(titleOf(r))}</b>
           ${summaryOf(r)?`<span>${esc(summaryOf(r))}</span>`:""}
           <span class="note-date">${esc(collName(r.collection))} · ${fmt(variant(r).v.duration_sec)}</span></span></button>`).join("")}</div>`:"")
      +`<div class="disclaimer">Independent, AI-voiced, interpretive work · not affiliated with or endorsed by L/L Research</div>`;
      $("dBody").querySelectorAll("[data-rel]").forEach(b=>b.onclick=()=>openEpisode(b.dataset.rel));
      paintShores($("dBody"));
    }
  }catch(e){const b=$("dBody");
    if(b&&sheetId===id)b.innerHTML=`<div class="errorbox">Details couldn't load${navigator.onLine===false?" while offline":""}. The episode itself can still play if its audio is reachable.</div>`}
}
function tsSec(ts){if(!ts)return null;const p=String(ts).split(":").map(Number);
  return p.some(isNaN)?null:p.reduce((a,x)=>a*60+x,0)}

/* ---------- mini player ----------
   −15 keeps the visible spot (half-asleep, −15 beats Previous; swapping
   them is the one line marked below). The strip scrubs again, with a thumb
   that's always visible and the same durable save as the sheet's scrub. */
$("mPlay").onclick=togglePlay; $("mNext").onclick=()=>step(1,true);
$("mBack").onclick=()=>seekTo(effectiveTime()-15); /* <- one-line swap for Previous: ()=>step(-1,true) */
$("mOpen").onclick=openPlayer;
(function miniScrubBind(){
  const el=$("miniProg");
  const at=e=>{const r=el.getBoundingClientRect();
    return Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*duration()};
  const show=t=>{const d=duration(),f=d?t/d:0;
    $("miniFill").style.width=(f*100)+"%"; $("miniThumb").style.left=(f*100)+"%";
    $("miniSub").textContent=`${fmt(t)} of ${fmt(d)}`};
  el.addEventListener("pointerdown",e=>{if(!P.id)return;
    e.preventDefault(); try{el.setPointerCapture(e.pointerId)}catch(err){}
    miniScrub=at(e); show(miniScrub)});
  el.addEventListener("pointermove",e=>{if(miniScrub!=null){miniScrub=at(e);show(miniScrub)}});
  const end=()=>{if(miniScrub==null)return; const t=miniScrub; miniScrub=null; seekTo(t)};
  el.addEventListener("pointerup",end);
  el.addEventListener("pointercancel",()=>{miniScrub=null;paintTimes()});
})();

/* ---------- offline downloads ----------
   Same cache, byte-identical URLs. Topic downloads are back — sequential,
   per-file timeout, retry by tapping again — plus the two things they
   lacked: the real size in the confirm, and a cancel. Download-all stays
   out: the archive is about 22 GB and iOS cache storage won't hold it
   reliably, so the button would promise everything and lose pieces. */
const AUDIO_CACHE="wfw-audio-v1",dlDone=new Set(),dlProg={},topicJobs=new Map();
function dlIcon(id){
  if(dlProg[id]!=null)return '<span>'+Math.round(dlProg[id]*100)+'%</span>';
  if(dlDone.has(id))return I.check;
  return I.dl;
}
function dlLabel(id){
  if(dlProg[id]!=null)return 'Downloading '+Math.round(dlProg[id]*100)+'%';
  return dlDone.has(id)?'Downloaded ✓':'Download';
}
function paintDl(id){
  document.querySelectorAll(`[data-dl="${id}"]`).forEach(el=>{
    const busy=dlProg[id]!=null,done=dlDone.has(id);
    el.classList.toggle('done',done&&!busy); el.classList.toggle('busy',busy);
    el.classList.toggle('on',done&&el.id==="dDl");
    el.innerHTML=el.id==="dDl"?dlLabel(id):dlIcon(id);});
}
async function refreshDownloads(){
  if(!("caches" in window))return;
  try{const c=await caches.open(AUDIO_CACHE),urls=new Set((await c.keys()).map(r=>r.url));
    dlDone.clear(); CAT.episodes.forEach(e=>{if(urls.has(audioURL(e)))dlDone.add(e.id)})}catch(e){}
}
async function fetchAndCache(ep,signal){
  const r=await fetch(audioURL(ep),signal?{signal}:undefined);
  if(!r.ok)throw new Error("http "+r.status);
  const total=+r.headers.get("content-length")||0,rd=r.body&&r.body.getReader();let blob;
  if(rd){const chunks=[];let got=0;
    while(true){const{done,value}=await rd.read();if(done)break;chunks.push(value);got+=value.length;
      if(total){dlProg[ep.id]=got/total;paintDl(ep.id)}}
    blob=new Blob(chunks,{type:"audio/mpeg"});
  }else blob=await r.blob();
  const c=await caches.open(AUDIO_CACHE);
  await c.put(audioURL(ep),new Response(blob,{headers:{"Content-Type":"audio/mpeg","Content-Length":String(blob.size)}}));
}
function fetchWithTimeout(ep,ms,job){
  const ctl=new AbortController(); const t=setTimeout(()=>ctl.abort(),ms||120000);
  if(job)job.ctl=ctl;
  return fetchAndCache(ep,ctl.signal).finally(()=>clearTimeout(t));
}
async function toggleDownload(ep){
  if(dlProg[ep.id]!=null)return;
  if(dlDone.has(ep.id)){
    if(!confirm("Remove this download?"))return;
    try{const c=await caches.open(AUDIO_CACHE);await c.delete(audioURL(ep))}catch(e){}
    dlDone.delete(ep.id); paintDl(ep.id); paintTopicsDl(); toast("Offline copy removed");
    if(S().dl)applyFilters({preserve:true}); return;
  }
  dlProg[ep.id]=0; paintDl(ep.id);
  try{await fetchAndCache(ep); delete dlProg[ep.id]; dlDone.add(ep.id);
    toast("Saved for offline listening")}
  catch(e){delete dlProg[ep.id]; toast("Download failed — try again")}
  paintDl(ep.id); paintTopicsDl();
}
function topicState(id){
  const eps=CAT.episodes.filter(e=>e.theme===id);
  return {eps,total:eps.length,done:eps.filter(e=>dlDone.has(e.id)).length,
          busy:topicJobs.has(id)||eps.some(e=>dlProg[e.id]!=null)}}
function topicDlIcon(id){
  const st=topicState(id);
  if(st.busy)return `<span>${st.done}/${st.total}</span>`;
  if(st.total&&st.done===st.total)return I.check;
  return I.dl;
}
function paintTopicsDl(){
  document.querySelectorAll("[data-tdl]").forEach(b=>{
    const st=topicState(b.dataset.tdl);
    b.classList.toggle("done",st.total>0&&st.done===st.total&&!st.busy);
    b.classList.toggle("busy",st.busy);
    b.innerHTML=topicDlIcon(b.dataset.tdl);
    b.setAttribute("aria-label",st.busy
      ?`Downloading ${themeName(b.dataset.tdl)}, ${st.done} of ${st.total} — tap to cancel`
      :`Download all sessions in ${themeName(b.dataset.tdl)} for offline listening`);});
}
/* Real byte counts from the catalog; the few episodes without one are
   estimated at the catalog's median rate, and the word "about" covers it. */
function bytesOf(ep){const a=variant(ep).v.audio;
  return a.bytes||Math.round(variant(ep).v.duration_sec*20000)}
function sizeText(bytes){
  if(bytes>=1e9)return (bytes/1e9).toFixed(1).replace(/\.0$/,"")+" GB";
  return Math.max(1,Math.round(bytes/1e6))+" MB"}
async function downloadTopic(id){
  if(topicJobs.has(id)){ /* tapping the progress cancels */
    const job=topicJobs.get(id); job.cancel=true; if(job.ctl)job.ctl.abort();
    toast("Cancelling — what's already saved stays saved"); return;
  }
  const missing=CAT.episodes.filter(e=>e.theme===id&&!dlDone.has(e.id)&&dlProg[e.id]==null);
  if(!missing.length){toast("All sessions in this topic are saved for offline");return}
  const size=missing.reduce((a,e)=>a+bytesOf(e),0);
  if(!confirm(`Download ${themeName(id)} — ${missing.length} session${missing.length>1?"s":""} · about ${sizeText(size)} — for offline listening?`))return;
  const job={cancel:false,ctl:null}; topicJobs.set(id,job); paintTopicsDl();
  let ok=0,fail=0;
  for(const ep of missing){
    if(job.cancel)break;
    dlProg[ep.id]=0; paintDl(ep.id); paintTopicsDl();
    try{await fetchWithTimeout(ep,120000,job); delete dlProg[ep.id]; dlDone.add(ep.id); ok++}
    catch(e){delete dlProg[ep.id]; if(!job.cancel)fail++}
    paintDl(ep.id); paintTopicsDl();
  }
  topicJobs.delete(id); paintTopicsDl();
  toast(job.cancel?`Stopped. ${ok} session${ok===1?"":"s"} saved; tap the button to continue later`
    :fail?`Saved ${ok} of ${missing.length} sessions — ${fail} failed, tap the button to retry`
    :"Topic saved for offline listening");
  if(S().dl)applyFilters({preserve:true});
}

/* ---------- My Heart ---------- */
function paintHeartBadge(){const b=$("heartBadge");b.hidden=!HEART.length;b.textContent=HEART.length>99?"99+":HEART.length}
function openNoteEditor(ep,opts={}){
  if(opts.nav!=="none")captureCurrent();
  const under=underlyingList();
  sheetMode="note"; sheetId=ep.id;
  const pr=progFor(ep.id);
  const at=P.id===ep.id?Math.round(effectiveTime()):(pr&&pr.s>2?Math.round(pr.s):null);
  openSheet(`<div class="sheet-shore sheet-place" data-hz><div class="detail-art" style="${artFor(ep)}">${sceneHTML(ep.id,"sheet")}${orbHTML(ep.id)}
</div>
  <div class="detail-body noteedit">
   <div class="detail-kicker" style="margin:0 0 10px">A note for your heart</div>
   <h2 class="${titleClass(titleOf(ep))}">${esc(titleOf(ep))}</h2>
   <div class="note-meta">Episode ${String(ep.order).padStart(2,"0")}${at!=null?" · "+fmt(at):""}</div>
   <textarea id="noteText" rows="6" placeholder="What moved you?"></textarea>
   <div class="note-actions"><button class="btn" id="noteCancel">Cancel</button>
   <button class="btn primary" id="noteSave">Keep it</button></div></div></div>`);
  placeHorizon();
  /* Back to the exact sheet state he came from — if he was listening,
     he's listening again, scrub bar and all. One sheet makes that free. */
  if(opts.draft)$("noteText").value=opts.draft;
  const back=goBack;
  $("noteCancel").onclick=back;
  navSheet({kind:"note",id:ep.id,label:"Note",list:under},opts);
  $("noteSave").onclick=()=>{const t=$("noteText").value.trim();
    if(!t){toast("Write something first");return}
    HEART.unshift({id:(crypto.randomUUID?crypto.randomUUID():"h"+Date.now()),episodeId:ep.id,
      episodeTitle:titleOf(ep),text:t,createdAt:Date.now(),audioTime:at,lang:LANG});
    store.set("vfa:heart:v1",HEART);paintHeartBadge();$("noteText").value="";toast("Kept in your heart");back()};
  setTimeout(()=>{const ta=$("noteText");if(ta)ta.focus()},80);
}
function openHeart(opts={}){
  if(opts.nav!=="none")captureCurrent();
  const under=underlyingList();
  sheetMode="heart"; sheetId=null;
  openSheet(`<div class="sheet-shore sheet-place" data-hz><div class="detail-art">${sceneHTML("heart","sheet")}${orbHTML("heart")}</div><div class="detail-body">
   <div class="detail-toprow"><div class="detail-kicker" style="margin:0">Your notes, kept</div>
</div>
   <h2>My <em>Heart</em></h2>
   <div class="heart-tools"><input class="heart-search" id="heartQ" type="search" placeholder="Search your notes…" autocomplete="off">
   <button class="btn" id="heartExport">Export</button></div><div id="heartList"></div></div></div>`);
  placeHorizon();
  $("heartQ").value=opts.q||"";
  $("heartQ").addEventListener("input",e=>renderHeart(e.target.value));
  $("heartExport").onclick=exportHeart;
  renderHeart(opts.q||"");
  navSheet({kind:"heart",label:"My Heart",list:under,q:opts.q||""},opts);
}
function renderHeart(q){
  q=(q||"").toLowerCase();
  const list=HEART.filter(n=>!q||n.text.toLowerCase().includes(q)||(n.episodeTitle||"").toLowerCase().includes(q));
  $("heartList").innerHTML=list.length?list.map(n=>`<div class="note" data-id="${n.id}">
    <div class="note-text">${esc(n.text)}</div>
    <div class="note-foot">
     ${n.episodeId?`<button class="note-ep" data-a="open">${esc(n.episodeTitle||"Episode")}</button>`:""}
     ${n.audioTime!=null?`<span class="note-date">${fmt(n.audioTime)}</span>`:""}
     <span class="note-date">${fmtDate(n.createdAt)}</span>
     <span class="note-ops"><button class="mini" data-a="ask">Ask the oracle</button>
     <button class="mini" data-a="edit">Edit</button><button class="mini" data-a="del">Delete</button></span>
    </div></div>`).join("")
   :`<div class="empty"><h3>${HEART.length?"Nothing matches.":"Nothing kept yet."}</h3><p>${HEART.length?"Try a different search.":"Your notes will gather here as you listen."}</p></div>`;
  $("heartList").querySelectorAll(".note").forEach(el=>{
    const n=HEART.find(x=>x.id===el.dataset.id); if(!n)return;
    const on=(a,f)=>{const b=el.querySelector(`[data-a="${a}"]`);if(b)b.onclick=f};
    on("open",()=>n.episodeId&&BYID.has(n.episodeId)&&openEpisode(n.episodeId,{fromNote:n.audioTime}));
    on("ask",()=>openOracle([n.text]));
    on("del",()=>{if(confirm("Let this note go?")){
      HEART=HEART.filter(x=>x.id!==n.id);store.set("vfa:heart:v1",HEART);
      paintHeartBadge();renderHeart($("heartQ").value)}});
    on("edit",()=>{ /* inline, in serif — never a system prompt again */
      const t=el.querySelector(".note-text");
      t.innerHTML=`<textarea id="editText" rows="4">${esc(n.text)}</textarea>
        <div class="note-actions"><button class="btn" id="editCancel">Cancel</button>
        <button class="btn primary" id="editSave">Save</button></div>`;
      $("editCancel").onclick=()=>renderHeart($("heartQ").value);
      $("editSave").onclick=()=>{const v=$("editText").value.trim();
        if(!v){toast("Write something first");return}
        n.text=v;n.updatedAt=Date.now();store.set("vfa:heart:v1",HEART);
        toast("Kept");renderHeart($("heartQ").value)};
      setTimeout(()=>{const ta=$("editText");
        if(ta){ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length)}},60);
    });});
}
function exportHeart(){
  if(!HEART.length){toast("Nothing to export yet");return}
  const byEp={},order=[];
  HEART.forEach(n=>{const k=n.episodeTitle||"Unlinked";
    if(!byEp[k]){byEp[k]=[];order.push(k)} byEp[k].push(n)});
  let md="# My Heart\n\nExported "+new Date().toLocaleDateString()+" from Voices from the Archive.\n\n";
  order.forEach(k=>{ md+="## "+k+"\n\n";
    byEp[k].forEach(n=>{ md+="- "+n.text.replace(/\s*\n\s*/g," ")
      +(n.audioTime!=null?" ("+fmt(n.audioTime)+")":"")+" — "+fmtDate(n.createdAt)+"\n" });
    md+="\n" });
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([md],{type:"text/markdown"}));
  a.download="my-heart-"+new Date().toISOString().slice(0,10)+".md";
  document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
  toast("Your heart, exported");
}

/* ---------- Oracle (it never names where it pulls from) ---------- */
const ORACLE_URL="https://oracle-station.vy6ycr7tcc.workers.dev";
const ORACLE_KEY="a16af48d2554193869f51e95784801297ea36eb2bf6d9193c3004f2758ad0d97"; /* shared speed-bump key, already public in the live app */
const STATION_FALLBACK=[{id:"overall",name:"The Whole Oracle"},{id:"matrix",name:"The Lampkeeper"},
 {id:"potentiator",name:"The Deep Well"},{id:"catalyst",name:"The Thornkeeper"},{id:"experience",name:"The Weaver"},
 {id:"significator",name:"The Mirror"},{id:"transformation",name:"The Crossroads"},{id:"great-way",name:"The Wayfarer"}];
let oracleStations=null,oracleStation="overall",oracleBusy=false,speakBtn=null,speakToken=0;
function pickVoice(){
  try{
    const vs=speechSynthesis.getVoices().filter(v=>v.lang&&v.lang.toLowerCase().indexOf("en")===0);
    if(!vs.length)return null;
    return vs.find(v=>/google us english/i.test(v.name))||vs.find(v=>/samantha/i.test(v.name))||vs.find(v=>/en[-_]us/i.test(v.lang))||vs[0];
  }catch(e){return null}
}
function paintSpeakBtns(){document.querySelectorAll(".speakbtn").forEach(b=>{
  const on=b===speakBtn;b.classList.toggle("on",on);b.textContent=on?"Stop":"Speak"})}
function speakText(text,btn){
  if(!("speechSynthesis" in window)){toast("Speech is not available on this device");return}
  const synth=window.speechSynthesis, my=++speakToken;
  if(speakBtn===btn){synth.cancel();speakBtn=null;paintSpeakBtns();return}
  synth.cancel();
  const chunks=text.match(/[^.!?…]+[.!?…]+["”)]?/g)||[text];
  let ix=0;
  const next=()=>{
    if(my!==speakToken)return;
    if(ix>=chunks.length){speakBtn=null;paintSpeakBtns();return}
    const u=new SpeechSynthesisUtterance(chunks[ix++]);
    u.rate=0.95; const v=pickVoice(); if(v)u.voice=v;
    u.onend=()=>{if(my===speakToken)next()};
    u.onerror=e=>{if(my!==speakToken||(e&&e.error==="interrupted"))return;speakBtn=null;paintSpeakBtns()};
    synth.speak(u);
  };
  speakBtn=btn; paintSpeakBtns();
  setTimeout(()=>{if(my===speakToken)next()},120); /* iOS drops speak() right after cancel() */
}
try{if("speechSynthesis" in window){speechSynthesis.getVoices();
  speechSynthesis.onvoiceschanged=()=>{try{speechSynthesis.getVoices()}catch(e){}}}}catch(e){}
async function openOracle(pre,opts={}){
  if(opts.nav!=="none")captureCurrent();
  const under=underlyingList();
  sheetMode="oracle"; sheetId=null;
  openSheet(`<div class="sheet-shore sheet-place oracle-shore" data-hz><div class="detail-art">${sceneHTML("oracle","sheet")}${orbHTML("oracle")}</div><div class="detail-body">
   <div class="detail-toprow"><div class="detail-kicker" style="margin:0">One oracle · twenty-two archetypes</div>
</div>
   <h2>The <em>Oracle</em></h2>
   <div id="oracleBody"><p class="pod-note">Listening…</p></div></div></div>`);
  placeHorizon();
  navSheet({kind:"oracle",label:"The Oracle",list:under,pre:pre||null},opts);
  if(!oracleStations){try{const r=await fetch(ORACLE_URL+"/stations");const d=await r.json();
      oracleStations=d.stations&&d.stations.length?d.stations:STATION_FALLBACK}catch(e){oracleStations=STATION_FALLBACK}
    if(!oracleStations.some(s=>s.id==="overall"))oracleStations=[STATION_FALLBACK[0],...oracleStations]}
  const body=$("oracleBody"); if(!body)return;
  body.innerHTML=`<div class="stationrow"><select id="oStation">${oracleStations.map(s=>`<option value="${esc(s.id)}"${s.id===oracleStation?" selected":""}>${esc(s.name)}</option>`).join("")}</select></div>
  <label class="attachrow"><input type="checkbox" id="oAttach"${pre?" checked":""}> Attach my heart${pre?" — 1 note ready":HEART.length?" ("+HEART.length+" notes)":""}</label>
  <div class="chatlog" id="oLog"></div>
  <div class="heart-tools"><input class="heart-search" id="oInput" type="text" placeholder="Ask the archive…" autocomplete="off"><button class="btn primary" id="oSend">Ask</button></div>`;
  $("oStation").onchange=e=>oracleStation=e.target.value;
  if(opts.restore){ /* the conversation he left, not a fresh silence */
    $("oLog").innerHTML=opts.restore.log||"";
    if($("oAttach"))$("oAttach").checked=!!opts.restore.attach;
    $("oInput").value=opts.restore.input||"";
    $("oLog").querySelectorAll(".msg.a").forEach(m=>{
      const btn=m.querySelector(".speakbtn"),t=m.querySelector(".atext");
      if(btn&&t)btn.onclick=()=>speakText(t.textContent,btn)});
  }else setTimeout(()=>{const i=$("oInput");if(i)i.focus()},80);
  const send=async()=>{
    if(oracleBusy)return; const q=$("oInput").value.trim(); if(!q)return; $("oInput").value="";
    const log=$("oLog"); log.insertAdjacentHTML("beforeend",`<div class="msg q">${esc(q)}</div>`);
    oracleBusy=true;
    const payload={question:q}; if(oracleStation==="overall")payload.mode="overall";else payload.station=oracleStation;
    let attached=0;
    if($("oAttach").checked){const texts=(pre&&pre.length?pre:HEART.slice(0,8).map(n=>n.text));
      const kept=[];let total=0; for(const t of texts){const s=String(t).slice(0,400);if(total+s.length>2000)break;kept.push(s);total+=s.length}
      if(kept.length){payload.heart=kept;attached=kept.length}}
    const think=document.createElement("div");think.className="msg a";think.innerHTML='<div class="atext" style="color:var(--ink-faint)">Listening…</div>';log.appendChild(think);
    try{const r=await fetch(ORACLE_URL+"/oracle",{method:"POST",headers:{"content-type":"application/json","x-oracle-key":ORACLE_KEY},body:JSON.stringify(payload)});
      const d=await r.json(); if(!r.ok)throw new Error(d.error||r.status);
      think.innerHTML=`<div class="atext"></div><div class="afoot"><button class="mini speakbtn" aria-label="Speak this answer">Speak</button>${attached?`<span class="note-date">${attached} note${attached>1?"s":""} attached</span>`:""}</div>`;
      think.querySelector(".atext").textContent=d.text; /* sources are deliberately not shown */
      const btn=think.querySelector(".speakbtn");
      if(!("speechSynthesis" in window))btn.style.display="none";
      else btn.onclick=()=>speakText(d.text,btn);
    }catch(e){think.innerHTML='<div class="atext">The oracle is silent — check your connection and try again.</div>'}
    oracleBusy=false; log.scrollTop=log.scrollHeight;};
  $("oSend").onclick=send; $("oInput").addEventListener("keydown",e=>{if(e.key==="Enter")send()});
}

/* ---------- wiring + boot ---------- */
function syncTabs(){
  document.querySelectorAll("#viewTabs .pill").forEach(b=>b.classList.toggle("on",b.dataset.view===view));
  const pod=view==="podcasts";
  $("entWrap").hidden=pod; $("collWrap").hidden=pod;
  $("dlFilterBtn").hidden=pod; $("shuffleBtn").hidden=pod; /* no chip that can only empty the list */
  document.querySelector(".find-selects").style.gridTemplateColumns=pod?"1fr":"";
  $("q").value=S().q;
  $("qClear").classList.toggle("show",!!S().q);
  $("q").placeholder=pod?"Search podcast episodes…":"Search titles, voices, topics…";
  syncChips();
}
function syncChips(){
  $("hidePlayedBtn").classList.toggle("on",S().hide);
  $("dlFilterBtn").classList.toggle("on",S().dl);
  $("svFilterBtn").classList.toggle("on",S().saved);
}
function setView(v){
  view=v; wasFiltered=false; homeScroll=null; syncTabs();
  applyFilters({noRestore:true}); /* switching tabs never touches the player */
  paintShores();
  if(v==="podcasts"&&!DETAILS.podcasts)
    loadDetails("podcasts").then(()=>{if(view==="podcasts"&&$("modal").hidden){renderContinue();applyFilters({preserve:true})}}).catch(()=>{});
}
function goView(v){
  if(v===view&&$("modal").hidden){window.scrollTo({top:0,behavior:"smooth"});return}
  navigateList("view:"+v,()=>{view=v},
    {scroll:tabPlace[v].scroll,shown:tabPlace[v].shown});
  if(v==="podcasts"&&!DETAILS.podcasts)
    loadDetails("podcasts").then(()=>{if(view==="podcasts"&&$("modal").hidden){renderContinue();applyFilters({preserve:true})}}).catch(()=>{});
}
document.querySelectorAll("#viewTabs .pill").forEach(b=>b.onclick=()=>goView(b.dataset.view));
$("homeBtn").onclick=goHome;
$("emptyClear").onclick=showAllHere;
let searchTO;
$("q").addEventListener("focus",()=>loadSearch().catch(()=>{}),{once:true});
/* Search is a place, entered once. Later keystrokes refine that same
   place, so Back leaves the search rather than deleting it a letter
   at a time, and clearing the box is going back to where he typed it. */
$("q").addEventListener("input",()=>{
  $("qClear").classList.toggle("show",!!$("q").value);
  clearTimeout(searchTO);searchTO=setTimeout(async()=>{
    try{await loadSearch()}catch(e){}
    const val=$("q").value, cur=navStack[navIx];
    if(!val.trim()){
      if(cur&&cur.cause==="search"){goBack();return}
      S().q="";applyFilters({preserve:true});return}
    if(!cur||cur.cause!=="search"){
      navigateList("search",()=>{S().q=val});
    }else{
      S().q=val; applyFilters();
      cur.label=listLabel(); cur.state=listSnapshot(); renderThumbBar();
    }
  },160)});
$("qClear").onclick=()=>{
  const cur=navStack[navIx];
  if(cur&&cur.cause==="search"){goBack();return}
  S().q="";$("q").value="";$("qClear").classList.remove("show");applyFilters({preserve:true})};
$("sortSel").value=sortMode;
$("sortSel").onchange=e=>{sortMode=e.target.value;localStorage.setItem("wfw_sort",sortMode);
  applyFilters({preserve:true}); const c=navStack[navIx]; if(c&&c.kind==="list")c.state=listSnapshot()};
function toggleFilter(k,mutate){
  const cur=navStack[navIx];
  if(cur&&cur.cause===k&&S()[k==="hide"?"hide":k==="dl"?"dl":"saved"]){goBack();return}
  navigateList(k,mutate);
}
$("hidePlayedBtn").onclick=()=>toggleFilter("hide",()=>{S().hide=!S().hide;
  if(view==="archive")localStorage.setItem("wfw_hideplayed",S().hide?"1":"0")});
$("dlFilterBtn").onclick=()=>toggleFilter("dl",()=>{S().dl=!S().dl;
  localStorage.setItem("wfw_showdl",S().dl?"1":"0")});
$("svFilterBtn").onclick=()=>toggleFilter("saved",()=>{S().saved=!S().saved});
$("shuffleBtn").onclick=()=>{ /* "I don't want to choose tonight" — so it plays */
  const pool=filtered.length?filtered:CAT.episodes.filter(e=>!isPod(e));
  if(!pool.length)return;
  const ep=pool[Math.floor(Math.random()*pool.length)];
  loadEpisode(ep.id,{autoplay:true,...queueForPlay(ep)});
  toast("Shuffled: "+titleOf(ep));
};
$("heartBtn").onclick=openHeart; $("oracleBtn").onclick=()=>openOracle(null);
$("cacheReset").onclick=async()=>{if(!confirm("Reset cached app data? Your notes, saved list, positions and downloads stay."))return;
  try{const keys=await caches.keys();await Promise.all(keys.filter(k=>k!==AUDIO_CACHE).map(k=>caches.delete(k)));
    const regs=await navigator.serviceWorker.getRegistrations();await Promise.all(regs.map(r=>r.unregister()))}catch(e){}
  location.reload()};
/* No global starfield any more: stars belong in each episode's sky, painted
   once into its scene. The page below the horizons is water, and water that
   twinkles at 60fps all night is just a battery bill. */
async function boot(){
  try{ CAT=await fetchJSON("data/catalog.json") }
  catch(e){ $("gridCount").textContent=""; const b=$("loadError");b.hidden=false;
    b.innerHTML=`The catalog couldn't load${navigator.onLine===false?" and there's no offline copy yet — open the app once online first":""}.<br><button onclick="location.reload()">Retry</button>`; return }
  BYID=new Map(CAT.episodes.map(e=>[e.id,e])); THEMES=Object.fromEntries(CAT.themes.map(t=>[t.id,t]));
  migrateProgress();
  const ents=new Map(); CAT.episodes.forEach(e=>(e.entities||[]).forEach(x=>ents.set(x,(ents.get(x)||0)+1)));
  $("entSel").innerHTML='<option value="All">All voices</option>'+[...ents.entries()].sort((a,b)=>b[1]-a[1])
    .map(([n,c])=>`<option value="${esc(n)}">${esc(n)} (${c})</option>`).join("");
  $("entSel").onchange=e=>{const v=e.target.value;
    if(v==="All"&&navStack[navIx]&&navStack[navIx].cause==="entity"){goBack();return}
    navigateList(v==="All"?"clear:entity":"entity",()=>{activeEntity=v})};
  $("collSel").innerHTML='<option value="All">All</option>'+CAT.collections.filter(c=>c.tab==="archive")
    .map(c=>`<option value="${c.id}">${esc(c.titles.en)}</option>`).join("");
  $("collSel").onchange=e=>{const v=e.target.value;
    if(v==="All"&&navStack[navIx]&&navStack[navIx].cause==="coll"){goBack();return}
    navigateList(v==="All"?"clear:coll":"coll",()=>{activeColl=v})};
  renderTopics(); renderContinue(); paintHeartBadge(); paintShores($("podHead"));
  const sp=new URLSearchParams(location.search);
  setView(sp.get("view")==="podcasts"?"podcasts":"archive");
  navInit();
  if(sp.get("topic")&&THEMES[sp.get("topic")])goTheme(sp.get("topic"));
  await refreshDownloads(); paintTopicsDl();
  document.querySelectorAll(".row [data-dl]").forEach(el=>paintDl(el.dataset.dl));
  /* Restore what was playing into the mini player, paused at the exact
     saved second. No autoplay attempt — iOS would refuse it anyway, and
     the water waits for a tap for the same reason. */
  const last=store.get("wfw_last",null);
  if(last&&BYID.has(last.id))loadEpisode(last.id,{autoplay:false,queue:last.queue,queueLabel:last.queueLabel});
  renderContinue();
  /* Podcast summaries for Continue, in the background; the list doesn't wait. */
  if(progressItems().some(x=>isPod(x.ep))&&!DETAILS.podcasts)
    loadDetails("podcasts").then(()=>renderContinue()).catch(()=>{});
  if(sp.get("ep")&&BYID.has(sp.get("ep")))openEpisode(sp.get("ep"));
  else if(sp.get("pod")){const p=CAT.episodes.find(e=>isPod(e)&&e.order===+sp.get("pod"));if(p)openEpisode(p.id)}
  if("serviceWorker" in navigator&&location.protocol.startsWith("http"))
    navigator.serviceWorker.register("./sw.js").catch(()=>{});
  window.__voicesReady=true;
}
window.Voices={nav:()=>({ix:navIx,stack:navStack.map(e=>({kind:e.kind,cause:e.cause||null,label:e.label,id:e.id||null}))}),
  state:()=>({id:P.id,queue:P.queue.slice(),queueLabel:P.queueLabel,pending:P.pending,
  error:P.error,time:effectiveTime(),speed,paused:audio.paused,sheetId,sheetMode}),audio,
  water:()=>({on:MUS.on,created:!!MUS.el,paused:MUS.el?MUS.el.paused:null,
    volume:MUS.el?MUS.el.volume:null,loop:MUS.el?MUS.el.loop:null,
    src:MUS.el?MUS.el.src:null,el:MUS.el})};
boot();
