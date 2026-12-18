"use strict";
/* Voices from the Archive — rebuilt player core, 2026-12-18.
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

/* ---------- browse state ---------- */
let view="archive",filtered=[],shown=0,activeTheme=null,activeEntity="All",activeColl="All",topicsOpen=false;
let sortMode=localStorage.getItem("wfw_sort")||"new";
let hidePlayed=localStorage.getItem("wfw_hideplayed")==="1",showDL=localStorage.getItem("wfw_showdl")==="1",showSaved=false;
const PAGE=40;
const HUES={Hatonn:222,Latwii:265,Oxal:190};
function hash(s){let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h}
function artFor(ep){const base=HUES[((ep.entities||[])[0]||"").replace(/\s/g,"")]??222;
 const h1=(base+hash(ep.id)%36+360)%360,h2=(h1+44)%360;
 return `background:radial-gradient(120% 90% at 18% 8%,hsla(${h1},62%,42%,.85),transparent 55%),radial-gradient(110% 100% at 85% 90%,hsla(${h2},58%,30%,.9),transparent 55%),linear-gradient(160deg,hsl(${h1},45%,13%),hsl(${h2},48%,7%))`}
const ORB='<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;opacity:.5"><g fill="none" stroke="rgba(240,234,217,.28)"><circle cx="100" cy="100" r="34"/><circle cx="100" cy="100" r="58" opacity=".6"/><circle cx="100" cy="100" r="84" opacity=".35"/><circle cx="100" cy="100" r="5" fill="rgba(232,200,118,.9)" stroke="none"/></g></svg>';
const TOPIC_ESS={"Meditation & stillness":"The daily practice — where the deepest contact happens.","Oneness & reality":"No separation: time, light, and the single place.","Love":"What the word really means, and why it is difficult.","Service":"Why they came, and what they can and cannot do.","Contact & the craft":"Ships overhead, promised landings, and how contact works.","Learning to channel":"Conditioning, instruments, and how to receive.","The turning of the age":"Planetary transition — and what is coming.","The human condition":"Maturity, suffering, and why things are as they are.","Q'uo Q&A":"Open questions from seekers — answered in love and light.","Energy centers":"Chakras, rays, and blockages.","The journey & catalyst":"Catalyst, processing, and the path of the seeker.","Faith & incarnation":"Faith, reincarnation, and the journey between lives.","Guidance for seekers":"Practical guidance for navigating these times.","Ra — The Law of One":"The original contact — Don's questions, Ra's answers.","Out-of-body exploration":"Journeys out of the body — Focus levels and the rings beyond."};

function applyFilters(){
  const q=fold($("q").value.trim()),tokens=q?q.split(/\s+/):[];
  let list=CAT.episodes.filter(ep=>view==="podcasts"?ep.collection==="podcasts":ep.collection!=="podcasts");
  if(view==="archive"){
    if(activeTheme)list=list.filter(e=>e.theme===activeTheme);
    if(activeEntity!=="All")list=list.filter(e=>(e.entities||[]).includes(activeEntity));
    if(activeColl!=="All")list=list.filter(e=>e.collection===activeColl);
  }
  if(hidePlayed)list=list.filter(e=>!PLAYED.has(e.id));
  if(showDL)list=list.filter(e=>dlDone.has(e.id));
  if(showSaved)list=list.filter(e=>SAVED.has(e.id));
  if(tokens.length)list=list.filter(ep=>{
    const hay=SEARCH?(SEARCH.get(ep.id)||""):fold([titleOf(ep),(ep.entities||[]).join(" "),themeName(ep.theme),variant(ep).v.summary||"",ep.date||""].join(" "));
    return tokens.every(t=>hay.includes(t))});
  filtered=list.sort(sorters[sortMode]||sorters.new);
  shown=0;$("grid").innerHTML="";
  $("gridCount").textContent=filtered.length+(view==="podcasts"?" episodes":" sessions");
  $("listTitle").textContent=view==="podcasts"?"Law of One Podcast":(activeTheme?themeName(activeTheme):"All sessions");
  $("empty").hidden=filtered.length>0;
  $("activeFilter").innerHTML=activeTheme&&view==="archive"?`<button class="fchip on" id="clearTheme">${esc(themeName(activeTheme))} ✕</button>`:"";
  const c=$("clearTheme"); if(c)c.onclick=()=>{activeTheme=null;renderTopics();applyFilters()};
  appendRows();
}
function rowHTML(ep){
  const v=variant(ep).v,pr=progFor(ep.id),f=pr&&v.duration_sec?Math.min(1,pr.s/v.duration_sec):0;
  const pod=ep.collection==="podcasts";
  const sum=v.summary||(pod&&DETAILS.podcasts&&DETAILS.podcasts[ep.id]?DETAILS.podcasts[ep.id].transcript_summary:"");
  return `<div class="row${P.id===ep.id?" now":""}" data-id="${ep.id}">
   <button class="row-main" data-act="detail" aria-label="Details: ${esc(v.title)}">
    <div class="row-kicker">${esc(pod?"Law of One Podcast":(themeName(ep.theme)||collName(ep.collection)))}${PLAYED.has(ep.id)?' · <span class="playedtag">Played</span>':""}${SAVED.has(ep.id)?" · Saved":""}</div>
    <h3>${esc(v.title)}</h3>${sum?`<div class="row-sum">${esc(sum)}</div>`:""}
    <div class="row-meta"><span>${fmt(v.duration_sec)}</span>${ep.date?`<span>${esc(ep.date)}</span>`:""}${pr&&pr.s>2?`<span>${fmt(Math.max(0,v.duration_sec-pr.s))} left</span>`:""}${dlDone.has(ep.id)?"<span>Downloaded</span>":""}</div>
    ${f>0?`<div class="row-prog"><div style="width:${(f*100).toFixed(1)}%"></div></div>`:""}
   </button>
   <button class="row-play" data-act="play" aria-label="${pr&&pr.s>2?"Resume":"Play"} ${esc(v.title)}">${P.id===ep.id&&!audio.paused?I.pause:I.play}</button></div>`;
}
function appendRows(){
  if(shown>=filtered.length)return;
  const next=filtered.slice(shown,shown+PAGE);
  $("grid").insertAdjacentHTML("beforeend",next.map(rowHTML).join(""));
  shown+=next.length;
}
new IntersectionObserver(en=>{if(en[0].isIntersecting)appendRows()},{rootMargin:"900px"}).observe($("sentinel"));
$("grid").addEventListener("click",e=>{
  const b=e.target.closest("[data-act]"); if(!b)return;
  const id=b.closest(".row").dataset.id;
  if(b.dataset.act==="play"){
    if(P.id===id)togglePlay();
    else loadEpisode(id,{autoplay:true,queue:filtered.map(x=>x.id),
      queueLabel:view==="podcasts"?"Law of One Podcast":(activeTheme?themeName(activeTheme):"Narrations")});
    paintRowsNow();
  }else openDetail(id);
});
function paintRowsNow(){document.querySelectorAll(".row").forEach(r=>{
  r.classList.toggle("now",r.dataset.id===P.id);
  const b=r.querySelector(".row-play"); if(b)b.innerHTML=(r.dataset.id===P.id&&!audio.paused)?I.pause:I.play;})}

function renderTopics(){
  const byT=new Map();
  CAT.episodes.forEach(e=>{if(e.theme){if(!byT.has(e.theme))byT.set(e.theme,[]);byT.get(e.theme).push(e)}});
  const all=[...byT.entries()].sort((a,b)=>b[1].length-a[1].length);
  const list=topicsOpen?all:all.slice(0,6);
  $("topicsToggle").textContent=topicsOpen?"Show fewer":`All ${all.length} topics · ${all.reduce((a,[,e])=>a+e.length,0)} sessions`;
  $("topics").innerHTML=list.map(([id,eps])=>{const name=themeName(id);
    return `<button class="topic-card${activeTheme===id?" on":""}" data-theme="${esc(id)}">
    <div class="topic-name">${esc(name)}</div>${TOPIC_ESS[name]?`<div class="topic-ess">${esc(TOPIC_ESS[name])}</div>`:""}
    <div class="topic-count">${eps.length} session${eps.length>1?"s":""} · ${Math.round(eps.reduce((a,e)=>a+variant(e).v.duration_sec,0)/3600)} h</div></button>`}).join("");
}
$("topics").addEventListener("click",e=>{const c=e.target.closest("[data-theme]");if(!c)return;
  activeTheme=activeTheme===c.dataset.theme?null:c.dataset.theme;renderTopics();applyFilters();
  $("allHead").scrollIntoView({behavior:"smooth"})});
$("topicsToggle").onclick=()=>{topicsOpen=!topicsOpen;renderTopics()};

function renderContinue(){
  const items=Object.entries(PROG).filter(([k])=>k.includes(":"))
    .map(([k,v])=>({id:k.split(":")[0],v,ep:BYID.get(k.split(":")[0])}))
    .filter(x=>x.ep&&x.v.s>3&&variant(x.ep).v.duration_sec-x.v.s>10)
    .sort((a,b)=>(b.v.t||0)-(a.v.t||0)).slice(0,12);
  $("contWrap").hidden=!items.length;
  $("contRow").innerHTML=items.map(({ep,v})=>{const d=variant(ep).v.duration_sec;
    return `<button class="cont-card" data-cont="${ep.id}"><div class="cont-art" style="${artFor(ep)}">${ORB}</div>
    <div class="cont-body"><b>${esc(titleOf(ep))}</b><div class="cont-bar"><div style="width:${Math.min(99,v.s/d*100)}%"></div></div>
    <span>Resume at ${fmt(v.s)} · ${fmt(d-v.s)} left${ep.collection==="podcasts"?" · Podcast":""}</span></div></button>`}).join("");
}
$("contRow").addEventListener("click",e=>{const c=e.target.closest("[data-cont]");if(!c)return;
  if(P.id===c.dataset.cont){openPlayer()}else loadEpisode(c.dataset.cont,{autoplay:true})});

/* ---------- player + mini painting ---------- */
function paintSpeed(){document.querySelectorAll(".speedbtn").forEach(b=>b.textContent=(audio.playbackRate||speed)+"×")}
function paintTimes(){
  const d=duration(),t=effectiveTime(),f=d?Math.min(1,t/d):0;
  const mf=$("miniFill"); if(mf)mf.style.width=(f*100)+"%";
  const cur=$("pCur"); if(cur&&!scrubbing)cur.textContent=fmt(t);
  const sc=$("pScrub"); if(sc&&!scrubbing){sc.value=Math.round(f*1000);sc.style.setProperty("--f",(f*100)+"%")}
  const sub=$("miniSub");
  if(sub&&P.id)sub.textContent=P.error?"Couldn't load — tap for retry":P.buffering?"Loading…":
    `${audio.paused?"Paused":"Playing"} · ${fmt(t)} of ${fmt(d)} · ${P.queueLabel||""}`;
  if(Math.floor(t)%5===0)updatePositionState();
}
let scrubbing=false;
function paintPlayer(){
  const ep=currentEp();
  $("minibar").hidden=!ep;
  if(ep){$("miniTitle").textContent=titleOf(ep);$("miniArt").style.cssText=artFor(ep);$("miniArt").innerHTML=ORB;
    $("mPlay").innerHTML=audio.paused?I.play:I.pause;$("mNext").innerHTML=I.next;}
  const box=$("playerBox");
  if(box&&ep){
    box.classList.toggle("playing",!audio.paused&&!P.buffering);
    box.classList.toggle("buffering",!!P.buffering);
    const pb=$("pPlay"); if(pb)pb.innerHTML=audio.paused?I.play:I.pause;
    const st=$("pStatus"); if(st)st.textContent=P.buffering?"Loading audio…":"";
    const er=$("pError");
    if(er){er.hidden=!P.error; if(P.error)er.innerHTML=`${esc(P.error)}<br><button id="pRetry">Retry</button>`;
      const r=$("pRetry"); if(r)r.onclick=()=>{const id=P.id,q=P.queue,l=P.queueLabel,pos=effectiveTime();
        P.id=null;loadEpisode(id,{autoplay:true,queue:q,queueLabel:l,position:pos});openPlayer()};}
    paintSpeed();
  }
  paintTimes(); paintRowsNow();
}
function openSheet(html){$("sheetInner").innerHTML=html;$("modal").hidden=false;document.body.style.overflow="hidden";
  $("modal").querySelector(".sheet").scrollTop=0}
function closeSheet(){$("modal").hidden=true;document.body.style.overflow="";renderContinue()}
$("scrim").onclick=closeSheet;

function openPlayer(){
  const ep=currentEp(); if(!ep)return;
  const i=P.queue.indexOf(P.id);
  openSheet(`<div class="detail-body">
   <div class="detail-kicker">Now playing${ep.collection==="podcasts"?" · Podcast":""}</div>
   <button class="detail-close" id="dClose" aria-label="Close player">${I.close}</button>
   <h2>${esc(titleOf(ep))}</h2>
   <div class="player" id="playerBox">
    <div class="glowwrap"><span class="glowring" style="width:120px;height:120px"></span><span class="glowring" style="width:148px;height:148px;opacity:.6"></span><div class="glow" id="glow"></div></div>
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
     <button class="utilbtn" id="pSleep">${SLEEPS[sleepIx]?SLEEPS[sleepIx]+" min":"Sleep"}</button>
     <button class="utilbtn" id="pNote">Note</button>
     <button class="utilbtn" id="pDetail">Details</button></div>
    <div class="queue-note">${esc(P.queueLabel||"")} · ${i+1} of ${P.queue.length}${P.queue[i+1]?" · Next: "+esc(titleOf(BYID.get(P.queue[i+1]))):""}</div>
   </div></div>`);
  $("dClose").onclick=closeSheet;
  $("pPlay").onclick=togglePlay;
  $("pBack").onclick=()=>seekTo(effectiveTime()-15);
  $("pFwd").onclick=()=>seekTo(effectiveTime()+30);
  $("pPrev").onclick=()=>{if(step(-1,true))openPlayer()};
  $("pNext").onclick=()=>{if(step(1,true))openPlayer()};
  $("pDetail").onclick=()=>openDetail(P.id);
  $("pNote").onclick=()=>openNoteEditor(currentEp());
  $("pSpeed").onclick=cycleSpeed; $("pSleep").onclick=cycleSleep;
  if(SLEEPS[sleepIx])$("pSleep").classList.add("on");
  const sc=$("pScrub");
  sc.addEventListener("input",()=>{scrubbing=true;const t=duration()*sc.value/1000;
    $("pCur").textContent=fmt(t);sc.style.setProperty("--f",(sc.value/10)+"%")});
  sc.addEventListener("change",()=>{scrubbing=false;seekTo(duration()*sc.value/1000)});
  paintPlayer();
}
function cycleSpeed(){
  const i=SPEEDS.indexOf(speed); speed=SPEEDS[(i+1)%SPEEDS.length];
  audio.playbackRate=speed; localStorage.setItem("wfw_speed",String(speed)); paintSpeed(); updatePositionState();
}
function cycleSleep(){
  sleepIx=(sleepIx+1)%SLEEPS.length; clearTimeout(sleepTO);
  const m=SLEEPS[sleepIx],b=$("pSleep");
  if(b){b.textContent=m?m+" min":"Sleep";b.classList.toggle("on",!!m)}
  if(m){toast("Sleep timer: "+m+" minutes");
    sleepTO=setTimeout(()=>{audio.pause();saveFromElement("pause");sleepIx=0;toast("Sleep timer ended");paintPlayer()},m*60000)}
}
$("mPlay").onclick=togglePlay; $("mNext").onclick=()=>step(1,true);
$("mBack").onclick=()=>seekTo(effectiveTime()-15); $("mOpen").onclick=openPlayer;

/* ---------- detail: browsing never hijacks playback ---------- */
async function openDetail(id){
  const ep=BYID.get(id); if(!ep)return;
  const v=variant(ep).v,pod=ep.collection==="podcasts",pr=progFor(id),isNow=P.id===id;
  openSheet(`<div class="detail-art" style="${artFor(ep)}">${ORB}<button class="detail-close" id="dClose" aria-label="Close">${I.close}</button></div>
  <div class="detail-body"><div class="detail-kicker">${esc(pod?"L/L Research podcast":(themeName(ep.theme)||collName(ep.collection)))}</div>
  <h2>${esc(v.title)}</h2>
  <div class="detail-meta"><span>${fmt(v.duration_sec)}</span>${ep.date?`<span>· ${esc(ep.date)}</span>`:""}${(ep.entities||[]).length?`<span>· ${esc(ep.entities.join(" · "))}</span>`:""}${PLAYED.has(id)?"<span>· Played</span>":""}</div>
  ${isNow?`<button class="bigplay" id="dPlayNow">${audio.paused?I.play:I.pause} ${audio.paused?"Resume":"Pause"} · ${fmt(effectiveTime())}</button>
           <button class="utilbtn" id="dOpenPlayer" style="width:100%;margin-bottom:16px">Open player</button>`
        :`<button class="bigplay" id="dPlayNow">${I.play} ${pr&&pr.s>2?"Resume at "+fmt(pr.s):"Play"}</button>`}
  <div class="p-utils" style="justify-content:flex-start;margin:0 0 6px">
    <button class="utilbtn${SAVED.has(id)?" on":""}" id="dSave">${SAVED.has(id)?"Saved":"Save"}</button>
    ${pod?"":`<button class="utilbtn${dlDone.has(id)?" on":""}" id="dDl">${dlDone.has(id)?"Downloaded":"Download"}</button>`}
    <button class="utilbtn" id="dNote">Note</button><button class="utilbtn" id="dShare">Share</button>
    ${pr&&pr.s>2&&!isNow?'<button class="utilbtn" id="dRestart">Start over</button>':""}
  </div><div id="dBody"><p class="pod-note">Loading details…</p></div></div>`);
  $("dClose").onclick=closeSheet;
  const queue=filtered.some(e=>e.id===id)?filtered.map(e=>e.id):null;
  const ql=pod?"Law of One Podcast":(activeTheme?themeName(activeTheme):undefined);
  $("dPlayNow").onclick=()=>{if(P.id===id){togglePlay();openDetail(id)}
    else{loadEpisode(id,{autoplay:true,queue,queueLabel:ql});openPlayer()}};
  const op=$("dOpenPlayer"); if(op)op.onclick=openPlayer;
  const rs=$("dRestart"); if(rs)rs.onclick=()=>{loadEpisode(id,{autoplay:true,queue,queueLabel:ql,position:0});openPlayer()};
  $("dSave").onclick=e=>{SAVED.has(id)?SAVED.delete(id):SAVED.add(id);store.set("wfw_saved",[...SAVED]);openDetail(id)};
  $("dNote").onclick=()=>openNoteEditor(ep);
  const dl=$("dDl"); if(dl)dl.onclick=()=>toggleDownload(ep,dl);
  $("dShare").onclick=async()=>{const url=location.origin+location.pathname+(pod?"?view=podcasts&pod="+ep.order:"?ep="+id);
    if(navigator.share){try{await navigator.share({title:v.title,url});return}catch(e){if(e.name==="AbortError")return}}
    try{await navigator.clipboard.writeText(url);toast("Link copied")}catch(e){prompt("Copy this link:",url)}};
  try{
    const details=await loadDetails(pod?"podcasts":"archive"),d=details[id]||{};
    if(!$("dBody"))return;
    if(pod){
      const pts=d.interesting_points||[];
      $("dBody").innerHTML=(d.transcript_summary?`<div class="transcript"><h4>Summary</h4><div class="tbody">${esc(d.transcript_summary)}</div></div>`:"")
      +(pts.length?`<div class="pod-points"><h4>Interesting moments</h4>${pts.map(x=>{const s=tsSec(x.timestamp);
        return `<div class="pod-point">${s!=null?`<button class="pod-ts" data-sec="${s}">${esc(x.timestamp)}</button>`:""}<span>${esc(x.point)}</span></div>`}).join("")}</div>`:"")
      +`<div class="sources">Audio hosted by L/L Research · <a href="https://www.llresearch.org/podcasts/law-of-one" target="_blank" rel="noopener">llresearch.org</a></div>`;
      $("dBody").querySelectorAll(".pod-ts").forEach(b=>b.onclick=()=>{
        const sec=+b.dataset.sec;
        if(P.id!==id)loadEpisode(id,{autoplay:true,queue,queueLabel:ql,position:sec});
        else seekTo(sec,{play:true});
        openPlayer()});
    }else{
      const rel=CAT.episodes.filter(e=>e.theme&&e.theme===ep.theme&&e.id!==id).slice(0,4);
      $("dBody").innerHTML=(v.summary?`<div class="transcript"><h4>About this session</h4><div class="tbody">${esc(v.summary)}${d.blurb?"\n\n"+esc(d.blurb):""}</div></div>`:"")
      +(d.analysis&&d.analysis.keywords?`<div class="sources">${esc(d.analysis.keywords.join(" · "))}</div>`:"")
      +(rel.length?`<div class="related"><h4>Related sessions</h4>${rel.map(r=>`<button class="rel" data-rel="${r.id}"><span class="rel-art" style="${artFor(r)}">${ORB}</span><span><b style="font-family:var(--serif)">${esc(titleOf(r))}</b><br><span class="note-date">${fmt(variant(r).v.duration_sec)}</span></span></button>`).join("")}</div>`:"")
      +`<div class="disclaimer">An AI-voiced, word-for-word reading. Not affiliated with or endorsed by L/L Research.</div>`;
      $("dBody").querySelectorAll("[data-rel]").forEach(b=>b.onclick=()=>openDetail(b.dataset.rel));
    }
  }catch(e){const b=$("dBody"); if(b)b.innerHTML=`<div class="errorbox">Details couldn't load${navigator.onLine===false?" while offline":""}. The episode itself can still play if its audio is reachable.<br><button onclick="document.getElementById('dBody').dataset.r=1">Dismiss</button></div>`}
}
function tsSec(ts){if(!ts)return null;const p=String(ts).split(":").map(Number);
  return p.some(isNaN)?null:p.reduce((a,x)=>a*60+x,0)}

/* ---------- offline downloads (same cache, byte-identical URLs) ---------- */
const AUDIO_CACHE="wfw-audio-v1",dlDone=new Set(),dlBusy=new Set();
async function refreshDownloads(){
  if(!("caches" in window))return;
  try{const c=await caches.open(AUDIO_CACHE),urls=new Set((await c.keys()).map(r=>r.url));
    dlDone.clear(); CAT.episodes.forEach(e=>{if(urls.has(audioURL(e)))dlDone.add(e.id)})}catch(e){}
}
async function toggleDownload(ep,btn){
  if(dlBusy.has(ep.id))return;
  if(dlDone.has(ep.id)){if(!confirm("Remove this download?"))return;
    const c=await caches.open(AUDIO_CACHE);await c.delete(audioURL(ep));dlDone.delete(ep.id);openDetail(ep.id);return}
  dlBusy.add(ep.id); btn.textContent="Downloading…";
  try{
    const r=await fetch(audioURL(ep)); if(!r.ok)throw new Error(r.status);
    const total=+r.headers.get("content-length")||0,rd=r.body&&r.body.getReader();let blob;
    if(rd){const chunks=[];let got=0;
      while(true){const{done,value}=await rd.read();if(done)break;chunks.push(value);got+=value.length;
        if(total)btn.textContent="Downloading "+Math.round(got/total*100)+"%"}
      blob=new Blob(chunks,{type:"audio/mpeg"});
    }else blob=await r.blob();
    const c=await caches.open(AUDIO_CACHE);
    await c.put(audioURL(ep),new Response(blob,{headers:{"Content-Type":"audio/mpeg","Content-Length":String(blob.size)}}));
    dlDone.add(ep.id); toast("Downloaded for offline listening");
  }catch(e){toast("Download failed — check your connection and try again.")}
  dlBusy.delete(ep.id); if(currentEp()||true)openDetail(ep.id);
}

/* ---------- My Heart ---------- */
function paintHeartBadge(){const b=$("heartBadge");b.hidden=!HEART.length;b.textContent=HEART.length>99?"99+":HEART.length}
function openNoteEditor(ep){
  const at=P.id===ep.id?Math.round(effectiveTime()):null;
  openSheet(`<div class="detail-body noteedit"><button class="detail-close" id="dClose">${I.close}</button>
  <div class="detail-kicker">A note for your heart</div><h2>${esc(titleOf(ep))}</h2>
  <p class="pod-note">${at?"At "+fmt(at):""}</p><textarea id="noteText" placeholder="What stayed with you?"></textarea>
  <div class="heart-tools"><button class="btn primary" id="noteSave">Keep it</button></div></div>`);
  $("dClose").onclick=()=>openDetail(ep.id);
  $("noteSave").onclick=()=>{const t=$("noteText").value.trim();if(!t)return;
    HEART.unshift({id:(crypto.randomUUID?crypto.randomUUID():"h"+Date.now()),episodeId:ep.id,
      episodeTitle:titleOf(ep),text:t,createdAt:Date.now(),audioTime:at,lang:LANG});
    store.set("vfa:heart:v1",HEART);paintHeartBadge();toast("Kept in your heart");openDetail(ep.id)};
  setTimeout(()=>$("noteText").focus(),60);
}
function openHeart(){
  openSheet(`<div class="detail-body"><button class="detail-close" id="dClose">${I.close}</button>
  <div class="detail-kicker">Your notes</div><h2>My <em>Heart</em></h2>
  <div class="heart-tools"><input class="heart-search" id="heartQ" type="search" placeholder="Search your notes…">
  <button class="btn" id="heartExport">Export</button></div><div id="heartList"></div></div>`);
  $("dClose").onclick=closeSheet;
  $("heartQ").addEventListener("input",e=>renderHeart(e.target.value));
  $("heartExport").onclick=()=>{const md="# My Heart\n\n"+HEART.map(n=>`## ${n.episodeTitle||"Unlinked"}\n${n.audioTime?"At "+fmt(n.audioTime)+"\n":""}\n${n.text}\n`).join("\n");
    const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([md],{type:"text/markdown"}));
    a.download="my-heart.md";a.click()};
  renderHeart("");
}
function renderHeart(q){
  q=q.toLowerCase();
  const list=HEART.filter(n=>!q||n.text.toLowerCase().includes(q)||(n.episodeTitle||"").toLowerCase().includes(q));
  $("heartList").innerHTML=list.length?list.map(n=>`<div class="note" data-id="${n.id}"><div class="note-text">${esc(n.text)}</div>
   <div class="note-foot"><button class="mini" data-a="open">${esc(n.episodeTitle||"Episode")}${n.audioTime?" · "+fmt(n.audioTime):""}</button>
   <span class="note-date">${new Date(n.createdAt).toLocaleDateString()}</span>
   <button class="mini" data-a="ask">Ask the Oracle</button><button class="mini" data-a="edit">Edit</button><button class="mini" data-a="del">Delete</button></div></div>`).join("")
   :'<div class="empty"><h3>Nothing here yet.</h3><p>Notes you keep while listening will live here.</p></div>';
  $("heartList").querySelectorAll(".note").forEach(el=>{const n=HEART.find(x=>x.id===el.dataset.id);
    el.querySelector('[data-a=open]').onclick=()=>n.episodeId&&openDetail(n.episodeId);
    el.querySelector('[data-a=ask]').onclick=()=>openOracle([n.text]);
    el.querySelector('[data-a=del]').onclick=()=>{if(confirm("Let this note go?")){HEART=HEART.filter(x=>x.id!==n.id);store.set("vfa:heart:v1",HEART);paintHeartBadge();renderHeart($("heartQ").value)}};
    el.querySelector('[data-a=edit]').onclick=()=>{const t=prompt("Edit note",n.text);if(t&&t.trim()){n.text=t.trim();n.updatedAt=Date.now();store.set("vfa:heart:v1",HEART);renderHeart($("heartQ").value)}};});
}

/* ---------- Oracle (it never names where it pulls from) ---------- */
const ORACLE_URL="https://oracle-station.vy6ycr7tcc.workers.dev";
const ORACLE_KEY="a16af48d2554193869f51e95784801297ea36eb2bf6d9193c3004f2758ad0d97"; /* shared speed-bump key, already public in the live app */
const STATION_FALLBACK=[{id:"overall",name:"The Whole Oracle"},{id:"matrix",name:"The Lampkeeper"},
 {id:"potentiator",name:"The Deep Well"},{id:"catalyst",name:"The Thornkeeper"},{id:"experience",name:"The Weaver"},
 {id:"significator",name:"The Mirror"},{id:"transformation",name:"The Crossroads"},{id:"great-way",name:"The Wayfarer"}];
let oracleStations=null,oracleStation="overall",oracleBusy=false;
async function openOracle(pre){
  openSheet(`<div class="detail-body"><button class="detail-close" id="dClose">${I.close}</button>
  <div class="detail-kicker">One oracle · twenty-two archetypes</div><h2>The <em>Oracle</em></h2>
  <div id="oracleBody"><p class="pod-note">Listening…</p></div></div>`);
  $("dClose").onclick=closeSheet;
  if(!oracleStations){try{const r=await fetch(ORACLE_URL+"/stations");const d=await r.json();
      oracleStations=d.stations&&d.stations.length?d.stations:STATION_FALLBACK}catch(e){oracleStations=STATION_FALLBACK}
    if(!oracleStations.some(s=>s.id==="overall"))oracleStations=[STATION_FALLBACK[0],...oracleStations]}
  const body=$("oracleBody"); if(!body)return;
  body.innerHTML=`<div class="stationrow"><select id="oStation">${oracleStations.map(s=>`<option value="${esc(s.id)}"${s.id===oracleStation?" selected":""}>${esc(s.name)}</option>`).join("")}</select></div>
  <label class="attachrow"><input type="checkbox" id="oAttach"${pre?" checked":""}> Attach my heart${pre?" — 1 note ready":HEART.length?" ("+HEART.length+" notes)":""}</label>
  <div class="chatlog" id="oLog"></div>
  <div class="heart-tools"><input class="heart-search" id="oInput" placeholder="Ask a question…" autocomplete="off"><button class="btn primary" id="oSend">Ask</button></div>`;
  $("oStation").onchange=e=>oracleStation=e.target.value;
  const send=async()=>{
    if(oracleBusy)return; const q=$("oInput").value.trim(); if(!q)return; $("oInput").value="";
    const log=$("oLog"); log.insertAdjacentHTML("beforeend",`<div class="msg q">${esc(q)}</div>`);
    oracleBusy=true;
    const payload={question:q}; if(oracleStation==="overall")payload.mode="overall";else payload.station=oracleStation;
    if($("oAttach").checked){const texts=(pre&&pre.length?pre:HEART.slice(0,8).map(n=>n.text));
      const kept=[];let total=0; for(const t of texts){const s=String(t).slice(0,400);if(total+s.length>2000)break;kept.push(s);total+=s.length}
      if(kept.length)payload.heart=kept}
    const think=document.createElement("div");think.className="msg a";think.innerHTML='<div class="atext" style="color:var(--ink-faint)">Listening…</div>';log.appendChild(think);
    try{const r=await fetch(ORACLE_URL+"/oracle",{method:"POST",headers:{"content-type":"application/json","x-oracle-key":ORACLE_KEY},body:JSON.stringify(payload)});
      const d=await r.json(); if(!r.ok)throw new Error(d.error||r.status);
      think.innerHTML=`<div class="atext"></div><div class="note-foot" style="margin-top:8px"><button class="mini">Speak</button></div>`;
      think.querySelector(".atext").textContent=d.text; /* sources are deliberately not shown */
      think.querySelector("button").onclick=()=>{speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(d.text))};
    }catch(e){think.innerHTML='<div class="atext">The oracle is silent — check your connection and try again.</div>'}
    oracleBusy=false; log.scrollTop=log.scrollHeight;};
  $("oSend").onclick=send; $("oInput").addEventListener("keydown",e=>{if(e.key==="Enter")send()});
}

/* ---------- wiring + boot ---------- */
function setView(v){
  view=v;
  document.querySelectorAll("#viewTabs .pill").forEach(b=>b.classList.toggle("on",b.dataset.view===v));
  $("topicsWrap").hidden=v!=="archive"; $("podNote").hidden=v!=="podcasts";
  $("entWrap").hidden=$("collWrap").hidden=v!=="archive";
  $("q").placeholder=v==="podcasts"?"Search podcast episodes…":"Search titles, voices, topics…";
  applyFilters(); /* switching tabs never touches the player */
  if(v==="podcasts"&&!DETAILS.podcasts)loadDetails("podcasts").then(()=>{if(view==="podcasts")applyFilters()}).catch(()=>{});
  try{history.replaceState(null,"",location.pathname+(v==="podcasts"?"?view=podcasts":""))}catch(e){}
}
document.querySelectorAll("#viewTabs .pill").forEach(b=>b.onclick=()=>setView(b.dataset.view));
let searchTO;
$("q").addEventListener("focus",()=>loadSearch().catch(()=>{}),{once:true});
$("q").addEventListener("input",()=>{$("qClear").classList.toggle("show",!!$("q").value);
  clearTimeout(searchTO);searchTO=setTimeout(async()=>{try{await loadSearch()}catch(e){}applyFilters()},160)});
$("qClear").onclick=()=>{$("q").value="";$("qClear").classList.remove("show");applyFilters()};
$("sortSel").value=sortMode;
$("sortSel").onchange=e=>{sortMode=e.target.value;localStorage.setItem("wfw_sort",sortMode);applyFilters()};
function chip(id,get,set){const b=$(id);b.classList.toggle("on",get());b.onclick=()=>{set(!get());b.classList.toggle("on",get());applyFilters()}}
chip("hidePlayedBtn",()=>hidePlayed,v=>{hidePlayed=v;localStorage.setItem("wfw_hideplayed",v?"1":"0")});
chip("dlFilterBtn",()=>showDL,v=>{showDL=v;localStorage.setItem("wfw_showdl",v?"1":"0")});
chip("svFilterBtn",()=>showSaved,v=>showSaved=v);
$("shuffleBtn").onclick=()=>{if(filtered.length)openDetail(filtered[Math.floor(Math.random()*filtered.length)].id)};
$("heartBtn").onclick=openHeart; $("oracleBtn").onclick=()=>openOracle(null);
$("cacheReset").onclick=async()=>{if(!confirm("Reset cached app data? Your notes, saved list, positions and downloads stay."))return;
  try{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith("wfw-shell-next-")).map(k=>caches.delete(k)));
    const reg=await navigator.serviceWorker.getRegistration("./");if(reg&&reg.scope.endsWith("/next/"))await reg.unregister()}catch(e){}
  location.reload()};
(function stars(){const c=$("stars"),x=c.getContext("2d");c.width=innerWidth;c.height=innerHeight;
  for(let i=0;i<150;i++){x.fillStyle=`rgba(240,234,217,${.15+Math.random()*.5})`;x.beginPath();
    x.arc(Math.random()*c.width,Math.random()*c.height,Math.random()*1.3+.3,0,6.29);x.fill()}})();

async function boot(){
  try{ CAT=await fetchJSON("data/catalog.json") }
  catch(e){ $("gridCount").textContent=""; const b=$("loadError");b.hidden=false;
    b.innerHTML=`The catalog couldn't load${navigator.onLine===false?" and there's no offline copy yet — open the app once online first":""}.<br><button onclick="location.reload()">Retry</button>`; return }
  BYID=new Map(CAT.episodes.map(e=>[e.id,e])); THEMES=Object.fromEntries(CAT.themes.map(t=>[t.id,t]));
  migrateProgress();
  const ents=new Map(); CAT.episodes.forEach(e=>(e.entities||[]).forEach(x=>ents.set(x,(ents.get(x)||0)+1)));
  $("entSel").innerHTML='<option value="All">All voices</option>'+[...ents.entries()].sort((a,b)=>b[1]-a[1])
    .map(([n,c])=>`<option value="${esc(n)}">${esc(n)} (${c})</option>`).join("");
  $("entSel").onchange=e=>{activeEntity=e.target.value;applyFilters()};
  $("collSel").innerHTML='<option value="All">All</option>'+CAT.collections.filter(c=>c.tab==="archive")
    .map(c=>`<option value="${c.id}">${esc(c.titles.en)}</option>`).join("");
  $("collSel").onchange=e=>{activeColl=e.target.value;applyFilters()};
  renderTopics(); renderContinue(); paintHeartBadge();
  const sp=new URLSearchParams(location.search);
  setView(sp.get("view")==="podcasts"?"podcasts":"archive");
  await refreshDownloads();
  /* Restore what's was playing into the mini player, paused at the exact
     saved second. No autoplay attempt — iOS would refuse it anyway. */
  const last=store.get("wfw_last",null);
  if(last&&BYID.has(last.id))loadEpisode(last.id,{autoplay:false,queue:last.queue,queueLabel:last.queueLabel});
  renderContinue();
  if(sp.get("ep")&&BYID.has(sp.get("ep")))openDetail(sp.get("ep"));
  else if(sp.get("pod")){const p=CAT.episodes.find(e=>e.collection==="podcasts"&&e.order===+sp.get("pod"));if(p)openDetail(p.id)}
  if("serviceWorker" in navigator&&location.protocol.startsWith("http"))
    navigator.serviceWorker.register("./sw.js").catch(()=>{});
  window.__voicesReady=true;
}
window.Voices={state:()=>({id:P.id,queue:P.queue.slice(),queueLabel:P.queueLabel,pending:P.pending,
  error:P.error,time:effectiveTime(),speed,paused:audio.paused}),audio};
boot();
