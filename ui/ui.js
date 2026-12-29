'use strict';
const $=s=>document.getElementById(s);
// Translate only interface strings. URLs, search terms and user content stay untouched.
// UI dictionaries loaded from i18n.js
// Reverse lookup so Italian static HTML in index.html maps back to canonical keys.
const itToKey=new Map(Object.entries(italiano).map(([k,v])=>[v,k]));
const sysLang=(navigator.language||'en').toLowerCase();
const autoLang=sysLang.startsWith('it')?'it':sysLang.startsWith('ru')?'ru':'en';
const rawLang=read('language',autoLang);
let language=['it','en','ru'].includes(rawLang)?rawLang:autoLang;
const tr=key=>{
 if(language==='it'&&Object.hasOwn(italiano,key))return italiano[key];
 if(language==='en'&&Object.hasOwn(english,key))return english[key];
 return typeof key==='string'?key.replaceAll('KASE','KASE'):key;
};
const locale=()=>language==='it'?'it-IT':language==='en'?'en-GB':'ru-RU';
// Take a single snapshot of the static shell before tabs or user data are inserted.
const bindings=[];
function bindLabel(node,attr,value){
 const raw=value.trim();
 const key=Object.hasOwn(italiano,raw)?raw:itToKey.get(raw);
 if(key)bindings.push({node,attr,key,value,raw})
}
const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
while(walker.nextNode())bindLabel(walker.currentNode,null,walker.currentNode.data);
for(const node of document.querySelectorAll('[title],[alt],[aria-label],[placeholder]')){
 for(const attr of ['title','alt','aria-label','placeholder']){
    if(node.hasAttribute(attr))bindLabel(node,attr,node.getAttribute(attr))
 }
}
function staticLabels(){
 document.documentElement.lang=language;
 for(const {node,attr,key,value,raw} of bindings){
    const text=value.replace(raw,tr(key));
    if(attr)node.setAttribute(attr,text);else node.data=text
 }
}
if(language!=='it')staticLabels();
function changeLanguage(next){
 if(!['it','en','ru'].includes(next)||language===next)return;
 language=next;save('language',next);send('tray-'+next);staticLabels();
 for(const tab of tabs)if(!tab.url)tab.title=tr(tab.updates?'Обновления':tab.privateTab?'Режим инкогнито':'Новая вкладка');
 motionState='';lastDate='';matches=null;applyTabMode();
 hideFloat();renderQuick();engineState();render(true);settings();
 $('language').focus({preventScroll:true})
}
const art={
 mask:'M2 9c5 0 7 2 10 2s5-2 10-2v4c0 3-2 5-5 5s-3-3-5-3-2 3-5 3-5-2-5-5ZM6 13l2 1m10-1-2 1M5 6l2-3h10l2 3',
 book:'M12 6C8 3 5 4 2 4v15c3-1 6-1 10 1 4-2 7-2 10-1V4c-3 0-6-1-10 2v14',
 folder:'M2 6a2 2 0 0 1 2-2h6l3 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
 command:'M5 5l7 7-7 7m9-1h6',
 pin:'M14 3l7 7-3 1-4 4v4l-9-9h4l4-4zM9 15l-6 6',
 copy:'M8 8h13v13H8zM3 16V3h13',
 mute:'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
 sound:'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
 download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 recent:'M3 11a9 9 0 1 1 2.5 7M3 5v6h6M12 7v5l3 2',
 layers:'M4 5h12v12H4zM9 21h11V10M8 11l2 2 3-3',
 tabfit:'M3 6h18v12H3ZM9 6v12M15 6v12',
 puzzle:'M10 3a2 2 0 1 1 4 0h4v5a2 2 0 1 1 0 4v5h-5a2 2 0 1 1-4 0H4v-4a2 2 0 1 1 0-4V3Z',
 note:'M6 3h12a2 2 0 0 1 2 2v10l-6 6H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM14 21v-6h6M8 8h8M8 12h4',
 chev:'m5 9 7 7 7-7',check:'M4 12l5 5L20 6',
 spark:'M12 2c1 6 3 9 10 10-7 1-9 4-10 10-1-6-3-9-10-10 7-1 9-4 10-10Z',
 reopen:'M3 12c0-5 4-9 9-9s9 4 9 9-4 9-9 9c-3 0-5-1-6-2m-3-7h6m-6 0V6',
 spin:'M4 12a8 8 0 1 1 8 8',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',square:'M5 5h14v14H5Z',x:'M5 5l14 14M19 5 5 19',
 back:'M20 12H4m7-7-7 7 7 7',next:'M4 12h16m-7-7 7 7-7 7',reload:'M20 5v6h-6M20 11a8 8 0 1 0-1 5',
 home:'M3.5 10 12 3l8.5 7v10H15v-7H9v7H3.5Z',star:'M12 2.5 15 9l7 .8-5.2 4.8 1.4 7L12 18l-6.2 3.6 1.4-7L2 9.8 9 9Z',
 shield:'M12 2 3.5 5v6c0 5 4 9 8.5 11 4.5-2 8.5-6 8.5-11V5ZM8.5 11.6l2.5 2.5 4.7-5',
 bookmark:'M6 3.5h12v17L12 17l-6 3.5Z',menu:'M3 5.5h18M3 12h18M3 18.5h18',
 globe:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0m0 0h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
 search:'M3 10.5a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0M16 16l5 5',go:'M4 12h16m-7-7 7 7-7 7',
 tune:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m7 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0',
 gear:'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Zm7.4-2.1 1.6-1.1-1.6-2.8-1.9.3a6.9 6.9 0 0 0-1.1-1.1l.3-1.9L13.9 5l-1.1 1.6a6.9 6.9 0 0 0-1.6 0L10.1 5 7.3 6.5l.3 1.9a6.9 6.9 0 0 0-1.1 1.1l-1.9-.3L3 12l1.6 1.1a6.9 6.9 0 0 0 0 1.6L3 15.8l1.6 2.8 1.9-.3c.3.4.7.8 1.1 1.1l-.3 1.9 2.8 1.5 1.1-1.6a6.9 6.9 0 0 0 1.6 0l1.1 1.6 2.8-1.5-.3-1.9c.4-.3.8-.7 1.1-1.1l1.9.3 1.6-2.8-1.6-1.1a6.9 6.9 0 0 0 0-1.6Z',
 pause:'M9 5v14M15 5v14',play:'M7 4v16l12-8Z',lock:'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3',alert:'M12 2 1 21h22zM12 9v4m0 4v.1'
};
const logos={
 youtube:'M23.4 6.4a3 3 0 0 0-2.1-2.1C19.5 3.8 12 3.8 12 3.8s-7.5 0-9.3.5A3 3 0 0 0 .6 6.4C.1 8.2.1 12 .1 12s0 3.8.5 5.6a3 3 0 0 0 2.1 2.1c1.8.5 9.3.5 9.3.5s7.5 0 9.3-.5a3 3 0 0 0 2.1-2.1c.5-1.8.5-5.6.5-5.6s0-3.8-.5-5.6ZM9.7 8.4l6.3 3.6-6.3 3.6Z',
 telegram:'M12 0a12 12 0 1 0 0 24 12 12 0 1 0 0-24ZM5 11.5l12.4-5c1-.4 1.4.2 1.2 1.1l-2 10.1c-.2 1-1 1.2-1.8.6l-4.1-3.1c-.6-.4-.4-.9.1-1.4l5-4.7q.4-.5-.3-.2l-6.4 4.2c-.6.4-1 .4-1.6.2L5 12.5q-1.3-.5 0-1Z',
 vk:'M0 5h4c.5 5.6 3 9.6 5.5 10V5h3.8v5.9c2.4-.2 5-3 5.8-5.9h4c-.5 3.4-3 6.1-5.1 7.3 2.1.9 5.1 3.3 6 7.3h-4.3c-1-2.8-3.4-5-6.4-5.2v5.2h-.5C5.7 19.6.4 14.7 0 5Z',
 github:'M12 .5a11.8 11.8 0 0 0-3.8 23c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.7.4-1.2.8-1.5-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.3-3.2-.1-.3-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11 11 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.9.1 3.2.8.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.8 1.1.8 2.2v3.1c0 .3.2.7.8.6A11.8 11.8 0 0 0 12 .5Z'
};
function icon(key){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 p.setAttribute('d',art[key]||logos[key]||art.globe);
 p.setAttribute('fill-rule','evenodd');p.setAttribute('fill',logos[key]?'currentColor':'none');
 p.setAttribute('stroke',logos[key]?'none':'currentColor');p.setAttribute('stroke-width',key==='pause'?3:1.75);
 p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');svg.append(p);return svg
}
document.querySelectorAll('[data-i]').forEach(n=>n.prepend(icon(n.dataset.i)));
function el(tag,txt='',cls=''){let n=document.createElement(tag);n.textContent=txt;n.className=cls;return n}
function button(txt,action,cls='action'){const b=el('button',txt,cls);b.type='button';b.onclick=action;return b}
function read(k,d){
 try{
   const v=JSON.parse(localStorage.getItem(k));
   if(v==null||d!==null&&(typeof v!==typeof d||Array.isArray(v)!==Array.isArray(d)))return d;
   return v
 }catch{return d}
}
let blockScripts=read('blockScripts',false);
let volatileHistory=read('volatileHistory',false);
function save(k,d){
 if(volatileHistory&&(k==='visits'||k==='searches'||k==='lastSession'))return;
 try{localStorage.setItem(k,JSON.stringify(d))}catch{notify(tr('Не удалось сохранить изменения'))}}
const _wryIpc=window.ipc;
const bridge=_wryIpc||window.chrome?.webview;
function send(...args){
 if(!_wryIpc){bridge?.postMessage(args.join('\t'));return}
 const cmd=args[0];
 let payload={cmd};
 if(cmd==='go'||cmd==='private'||cmd==='compat')payload={cmd,id:+args[1],url:String(args[2]||'')};
 else if(cmd==='activate'||cmd==='show'||cmd==='close'||cmd==='back'||cmd==='next'||cmd==='reload'||cmd==='stop')payload={cmd,id:+args[1]};
 else if(cmd==='zoom'||cmd==='mute')payload={cmd,id:+args[1],value:+args[2]};
 else if(cmd==='media')payload={cmd,seq:+args[1],allow:+args[2]};
 else if(cmd==='device-reset')payload={cmd,req:+args[1],origin:String(args[2]||'')};
 else if(cmd==='downloads')payload={cmd,scope:+args[1],action:+args[2],id:+args[3]};
 else if(cmd==='note-save')payload={cmd,text:String(args[1]||'')};
 else if(cmd==='hintbox')payload={cmd,open:args.length>2||+args[1]>0};
 else if(cmd==='panel-box')payload={cmd,x:+args[1],y:+args[2],r:+args[3],b:+args[4]};
 else if(cmd==='panel-close')payload={cmd,focus:args.length<2||!!args[1]};
 else if(cmd==='panel-reveal')payload={cmd,seq:+args[1]||0};
 else if(cmd==='focus-tab')payload={cmd};
 else if(cmd.startsWith('protect-'))payload={cmd:'protect',level:+cmd.slice(8)};
 else if(cmd==='import-run')payload={cmd,browser:String(args[1]||''),bookmarks:!!args[2],history:!!args[3],tabs:!!args[4],extensions:Array.isArray(args[5])?args[5]:[]};
 else if(cmd==='ext-toggle')payload={cmd,id:String(args[1]||''),enabled:!!args[2]};
 else if(cmd==='ext-remove')payload={cmd,id:String(args[1]||'')};
 else if(cmd==='export-bookmarks')payload={cmd,items:args[1]||[]};
 else if(cmd==='update-check')payload={cmd,source:String(args[1]||'')};
 else if(cmd==='update-install')payload={cmd,url:String(args[1]||''),sha256:String(args[2]||'')};
 else if(cmd==='overlay-toast')payload={cmd,text:String(args[1]||'')};
 else if(cmd==='overlay-perm')payload={cmd,seq:+args[1],origin:String(args[2]||''),kind:+args[3],label:String(args[4]||''),private:!!args[5],once:String(args[6]||''),allow:String(args[7]||''),block:String(args[8]||'')};
 else if(cmd==='overlay-hide')payload={cmd,kind:String(args[1]||'all')};
 else if(cmd==='overlay-tone')payload={cmd,tone:String(args[1]||'moon')};
 else if(cmd==='custom-bg-set')payload={cmd,data:String(args[1]||'')};
 else if(cmd==='custom-bg-reset')payload={cmd};
 else if(cmd==='autostart-set')payload={cmd,enabled:!!args[1]};
 else if(cmd==='set-default-browser')payload={cmd};
 else if(cmd==='config-fps')payload={cmd,fps:String(args[1]||'30')};
 else if(cmd==='config-discard')payload={cmd,mins:+args[1]};
 else if(cmd==='config-sleep')payload={cmd,mins:args[1],exceptions:args[2]};
 else if(cmd==='shield-set')payload=Object.assign({cmd},args[1]||{});
 else if(cmd==='shield-toggle-site')payload={cmd,host:String(args[1]||''),reload:args[2]!==false};
 else if(cmd==='discard')payload={cmd,id:+args[1]};
 else if(cmd==='pin')payload={cmd,id:+args[1],pinned:+args[2]};
 else if(cmd==='overlay-suggest')payload={cmd,left:+args[1],top:+args[2],width:+args[3],title:String(args[4]||''),items:Array.isArray(args[5])?args[5]:[],pick:+args[6],seq:+args[7]};
 else if(cmd==='overlay-suggest-pick')payload={cmd,pick:+args[1]};
 else if(cmd==='copy-text')payload={cmd,text:String(args[1]||'')};
 try{_wryIpc.postMessage(JSON.stringify(payload))}catch{}
}
const engines={Google:'https://www.google.com/search?q=',DuckDuckGo:'https://duckduckgo.com/?q=',Startpage:'https://www.startpage.com/sp/search?query=',Qwant:'https://www.qwant.com/?q=',Bing:'https://www.bing.com/search?q=',Яндекс:'https://ya.ru/search/?text='};
const defaults=[['YouTube','https://www.youtube.com/','youtube'],['Telegram','https://web.telegram.org/','telegram'],['VK','https://vk.com/','vk'],['GitHub','https://github.com/','github']];
const FPS_STEPS=['off','15','24','30','60','120','max'];
let fpsMode=read('fpsMode','30');
if(!FPS_STEPS.includes(fpsMode))fpsMode='30';
let lastActiveFps=read('lastActiveFps','30');
if(!FPS_STEPS.includes(lastActiveFps)||lastActiveFps==='off')lastActiveFps='30';
let discardMins=Number(read('discardMins',10));
if(![0,5,10,30].includes(discardMins))discardMins=10;
let sleepMins=Number(read('sleepMins',5));
if(![0,1,5,15].includes(sleepMins))sleepMins=5;
let sleepExceptions=Array.isArray(read('sleepExceptions',[]))?read('sleepExceptions',[]):[];
let shieldState={level:1,block3pCookies:true,hideCookieBanners:true,stripTrackingParams:true,antiFingerprint:true,exceptions:[],totalBlocked:0};
const tabShieldCounts=new Map();
const privateShieldExceptions=new Map();
function normDomainClient(raw){
 let s=String(raw||'').trim().toLowerCase().replace(/^https?:\/\//,'').split('/')[0].split(':')[0].replace(/^\.+|\.+$/g,'').replace(/^www\./,'');
 if(!s||s.length>253||(!s.includes('.')&&s!=='localhost')||!/^[a-z0-9.-]+$/.test(s))return '';
 return s
}
function isHostInShieldList(list,h){
 if(!h||!list)return false;
 for(const ex of list){if(h===ex||h.endsWith('.'+ex))return true}
 return false
}
function isShieldExcluded(host,tab=current){
 const h=normDomainClient(host);if(!h)return false;
 if(tab&&temporary(tab)&&tab.id){
  const priv=privateShieldExceptions.get(tab.id);
  if(priv&&isHostInShieldList(priv,h))return true
 }
 return isHostInShieldList(shieldState.exceptions||[],h)
}
function toggleShieldExceptionClient(host,turnShieldOn){
 const h=normDomainClient(host);if(!h)return;
 if(current&&temporary(current)&&current.id){
  let set=privateShieldExceptions.get(current.id);
  if(turnShieldOn){
   if(set){for(const ex of [...set]){if(h===ex||h.endsWith('.'+ex))set.delete(ex)}}
  }else{
   if(!set){set=new Set();privateShieldExceptions.set(current.id,set)}
   set.add(h)
  }
  return
 }
 if(turnShieldOn){
  shieldState.exceptions=(shieldState.exceptions||[]).filter(x=>h!==x&&!h.endsWith('.'+x))
 }else if(!(shieldState.exceptions||[]).includes(h)){
  shieldState.exceptions=[...(shieldState.exceptions||[]),h].sort()
 }
}
function stripTrackingParamsClient(raw){
 if(!shieldState.level||!shieldState.stripTrackingParams)return raw;
 try{
  const u=new URL(raw);
  if(u.protocol!=='http:'&&u.protocol!=='https:')return raw;
  if(isShieldExcluded(u.hostname))return raw;
  const p=u.pathname.toLowerCase();
  if(/\/(oauth|authorize|signin|login)/.test(p))return raw;
  const bad=new Set(['fbclid','gclid','dclid','gbraid','wbraid','msclkid','yclid','mc_cid','mc_eid','igshid','si','twclid','ttclid','li_fat_id','epik','mkt_tok','vero_id','_hsenc','_hsmi','oly_enc_id','oly_anon_id','ref_src','ref_url','spm']);
  let changed=false;
  for(const k of [...u.searchParams.keys()]){
   const kl=k.toLowerCase();
   if(kl.startsWith('utm_')||bad.has(kl)){u.searchParams.delete(k);changed=true}
  }
  return changed?u.toString():raw
 }catch{return raw}
}
function updateShieldButton(){
 const btn=$('privacy');if(!btn)return;
 const host=current&&safeURL(current.url)?hostname(current.url):'';
 const disabled=shieldState.level===0||(!!host&&isShieldExcluded(host));
 const count=current&&current.id?Number(tabShieldCounts.get(current.id)||0):0;
 btn.classList.toggle('shield-off',disabled);
 btn.classList.toggle('active',temporary(current)||(!disabled&&count>0));
 btn.dataset.count=(!disabled&&count>0)?(count>99?'99+':String(count)):'0';
 btn.title=disabled
  ?t3('KASE Shield disattivato','KASE Shield off','KASE Shield отключён')
  :t3('KASE Shield · '+count+' bloccati su questa pagina','KASE Shield · '+count+' blocked on this page','KASE Shield · заблокировано: '+count);
 const livePage=$('shieldPageCount'),liveTot=$('shieldTotalCount');
 if(livePage)livePage.textContent=String(count);
 if(liveTot)liveTot.textContent=String(shieldState.totalBlocked||0)
}
let quick=read('quick',defaults.slice()),marks=read('marks',[]),engine=read('engine','Google'),motion=fpsMode!=='off'&&read('motion',!matchMedia('(prefers-reduced-motion: reduce)').matches),showClock=read('clock',true);
if(!motion)fpsMode='off';
let shower=read('shower',!matchMedia('(prefers-reduced-motion: reduce)').matches);
let blink=read('blink',true),hairOn=read('hairOn',true);
const intro=$('intro');
let introTimer;
function skipIntro(){
 clearTimeout(introTimer);
 for(const type of ['pointerdown','keydown'])document.removeEventListener(type,skipIntro,true);
 intro.remove()
}
$('showIntro').checked=read('showIntro',false);
function setIntro(show){
 $('showIntro').checked=show;
 save('showIntro',show)
}
$('showIntro').onchange=e=>setIntro(e.target.checked);
if(!$('showIntro').checked||matchMedia('(prefers-reduced-motion: reduce)').matches)skipIntro();
else{
 intro.addEventListener('animationend',e=>{if(e.target===intro)skipIntro()});
 for(const type of ['pointerdown','keydown'])document.addEventListener(type,skipIntro,{capture:true,once:true});
 introTimer=setTimeout(skipIntro,1550)
}
let tone=read('tone','moon'),zoom=read('zoom','normal'),power=read('wind','1');
let logOn=read('logOn',true),visits=volatileHistory?[]:read('visits',[]),closed=[],clearing=false;
let tabs=[],id=0,current,timer;
const HOME_TAB={id:0,homeTab:true,url:'',title:'KASE',privateTab:false,updates:false,compat:false,pinned:true,muted:false,zoom:100,back:false,next:false,loading:false,draft:''};
const isHome=t=>t===HOME_TAB;
let startSession=read('lastSession',null);
let cleanupFailure=false;
if(volatileHistory){
 // Load the prior test build's session once. Do not keep a persisted copy.
 try{for(const key of ['lastSession','visits','searches'])localStorage.removeItem(key)}
 catch{cleanupFailure=true}
}
let onlyHTTPS=read('onlyHTTPS',true),hints=read('hints',true),undo=read('undo',true);
let protection=read('protection','1');
if(!['0','1','2'].includes(protection))protection='1';
if(protection==='2')onlyHTTPS=true;
let readQueue=read('readList',[]),sessions=read('tabSets',[]);
const temporary=t=>!!(t.privateTab||t.compat);
const wikiURL=()=>language==='it'?'https://it.wikipedia.org/wiki/Special:Search?search=':language==='en'?'https://en.wikipedia.org/wiki/Special:Search?search=':'https://ru.wikipedia.org/wiki/Special:Search?search=';
const shortcuts={'!yt':'https://www.youtube.com/results?search_query=','!w':wikiURL,'!g':engines.Google,'!ya':engines['Яндекс'],'!ddg':engines.DuckDuckGo,'!gh':'https://github.com/search?q=','!mdn':'https://developer.mozilla.org/it/search?q=','!tr':'https://translate.google.com/?sl=auto&tl=it&text=','!maps':'https://www.google.com/maps/search/'};
const modal=$('panel'),box=$('body');
function notify(msg){if(_wryIpc){send('overlay-toast',String(msg||''));return}clearTimeout(timer);$('toast').hidden=false;$('toast').textContent=msg;timer=setTimeout(()=>$('toast').hidden=true,2400)}
function toURL(input,search=true){
 const value=input.trim();
 if(!value||value.length>8000||/[\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(value))return '';
 const bang=/^(![a-z]+)\s+(.+)$/i.exec(value);
 if(search&&bang&&shortcuts[bang[1].toLowerCase()]){
    const base=shortcuts[bang[1].toLowerCase()];
    const target=(typeof base==='function'?base():base)+encodeURIComponent(bang[2].toWellFormed());
    return target.length<=8000?target:''
 }
 const web=/^https?:\/\//i.test(value);
 const host=/^(?:localhost|\[[0-9:a-f]+\]|[^\s\/:@]+\.[^\s\/:@.]+)(?::\d+)?(?:[\/?#]|$)/i.test(value);
 if(web||host){
   if(value.includes('\\')||/^https?:\/\/(?:[/?#]|[^/?#]*@)/i.test(value))return '';
   try{const u=new URL(web?value:'https://'+value);if(u.hostname.replace(/\.+$/,'')!=='kase.invalid'&&!u.username&&!u.password&&/^https?:$/.test(u.protocol)&&u.href.length<=8000)return u.href}catch{}
   return ''
 }
 if(!search||/^[a-z][a-z0-9+.-]*:/i.test(value))return '';
 const out=engines[engine]+encodeURIComponent(value.toWellFormed());return out.length<=8000?out:''
}
function add(privateTab=false,updates=false,compat=false){
 if(tabs.length>=100){notify(t3('Limite di 100 schede raggiunto','All 100 tabs are open','Открыто 100 вкладок'));return false}
 current={id:++id,url:'',privateTab,updates,compat,pinned:false,muted:false,zoom:100,title:updates?tr('Обновления'):privateTab?tr('Режим инкогнито'):tr('Новая вкладка')};tabs.push(current);showTab();return true
}
function closeEffect(t){
 if(!effects||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const node=tabNodes.get(t)?.tab;if(!node?.isConnected)return;
 const r=node.getBoundingClientRect(),strip=$('tabs').getBoundingClientRect();
 if(r.left<strip.left||r.right>strip.right)return;
 const ghost=node.cloneNode(true);ghost.inert=true;ghost.classList.remove('arrive');ghost.querySelector('.spin')?.classList.remove('spin');ghost.classList.replace('tab','departing');
 const tabStrip=$('tabs');
 if(tabStrip.classList.contains('compactTabs'))ghost.classList.add('compactTabs');
 if(tabStrip.classList.contains('iconTabs'))ghost.classList.add('iconTabs');
 Object.assign(ghost.style,{position:'fixed',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',zIndex:12,pointerEvents:'none'});
 document.body.append(ghost);
 const animation=ghost.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-4px) scale(.94)'}],{duration:({slow:210,normal:160,fast:125})[speed],easing:'cubic-bezier(.4,0,1,1)'});
 animation.onfinish=animation.oncancel=()=>ghost.remove()
}
function closeTab(t){
 if(isHome(t)||!tabs.includes(t))return;
 const i=tabs.indexOf(t);if(i<0)return;
 if(undo&&safeURL(t.url)&&!temporary(t))closed=[{url:t.url,title:t.title},...closed].slice(0,12);
 else if(!t.url&&t.returnUrl&&undo&&safeURL(t.returnUrl)&&!temporary(t))closed=[{url:t.returnUrl,title:t.returnTitle||hostname(t.returnUrl)},...closed].slice(0,12);
 closeEffect(t);tabShieldCounts.delete(t.id);privateShieldExceptions.delete(t.id);send('close',t.id);tabs.splice(i,1);deviceState();
 if(!tabs.length){const prevSaved=lastSaved;goHome(false);clearTimeout(snapTimer);snapTimer=0;if(!volatileHistory&&restoreOn&&prevSaved){lastSaved=prevSaved;try{localStorage.setItem('lastSession',prevSaved)}catch{}}return}
 if(current===t){current=tabs[Math.min(i,tabs.length-1)];showTab()}else renderTabs()
}
function isCertIssue(issue){
 return !!(issue&&(issue.certError||(issue.reason>=1&&issue.reason<=5)))
}
function tlsReasonText(reason){
 const map={
   1:t3('Il certificato non corrisponde al nome del dominio richiesto.','The certificate does not match the requested domain name.','Сертификат не соответствует имени домена.'),
   2:t3('Il certificato di sicurezza del sito è scaduto o non ancora valido.','The site security certificate has expired or is not yet valid.','Срок действия сертификата безопасности истёк.'),
   3:t3('Il certificato client richiesto contiene errori.','The required client certificate contains errors.','Клиентский сертификат содержит ошибки.'),
   4:t3('Il certificato di sicurezza del sito è stato revocato.','The site security certificate has been revoked.','Сертификат безопасности сайта был отозван.'),
   5:t3('Il certificato di sicurezza non è valido o non è attendibile (es. autofirmato).','The security certificate is invalid or untrusted (e.g. self-signed).','Сертификат безопасности недействителен или ненадёжен.')
 };
 return map[reason]||t3('Impossibile verificare l\'identità crittografica di questo sito.','Unable to verify the cryptographic identity of this site.','Не удалось проверить сертификат безопасности сайта.')
}
function renderTlsError(){
 const page=$('tlsErrorPage'),mainEl=document.querySelector('main');
 if(!page||!mainEl)return;
 const activeCert=!current.updates&&!!current.url&&isCertIssue(current.issue);
 mainEl.classList.toggle('tls-bg',activeCert);
 page.hidden=!activeCert;
 if(!activeCert){page.replaceChildren();return}
 const host=hostname(current.url)||current.url;
 const reason=Number(current.issue?.reason)||5;
 const card=el('div','','tlsCard');
 const head=el('div','','tlsHead');
 const ic=el('div','','tlsIcon');ic.append(icon('alert'));
 head.append(ic,el('h2',t3('Connessione non sicura','Connection not secure','Небезопасное соединение')));
 const dom=el('div',host,'tlsDomain');
 const desc=el('p',tlsReasonText(reason));
 const acts=el('div','','tlsActions');
 if(current.back){
   acts.append(
     button(t3('Indietro','Go back','Назад'),()=>key('back'),'action primary'),
     button(t3('Torna alla Home','Back to Home','На главную'),()=>goHome(false),'action')
   )
 }else{
   acts.append(button(t3('Torna alla Home','Back to Home','На главную'),()=>goHome(false),'action primary'))
 }
 const det=el('details','','tlsDetails');
 det.append(
   el('summary',t3('Dettagli tecnici','Technical details','Технические подробности')),
   el('p',t3('Indirizzo: ','URL: ','Адрес: ')+current.url),
   el('p',t3('Codice errore TLS/SSL: ','TLS/SSL error code: ','Код ошибки TLS/SSL: ')+'WEB_ERROR_'+reason),
   el('p',t3('Per proteggere i tuoi dati, KASE mantiene sempre attiva la validazione dei certificati TLS/SSL senza bypass a 1 clic.','To protect your data, KASE enforces strict TLS/SSL certificate validation with no 1-click bypass.','Для защиты данных KASE всегда проверяет сертификаты TLS/SSL без обхода в 1 клик.'))
 );
 card.append(head,dom,desc,acts,det);
 page.replaceChildren(card)
}
function showTab(){
 if(modal.open)modal.close();
 $('search').value=current.draft||'';$('address').blur();
 hideFloat();
 if(current.issue?.crashed){send('activate',0);render(true);connectionDialog(current);return}
 if(current.lazy){
    if(onlyHTTPS&&current.url.startsWith("http:")){send("activate",0);render(true);requestHTTPS(current.url);return}
    current.lazy=false;current.discarded=false;current.restoring=true;current.loading=true;
    send(current.compat?'compat':current.privateTab?'private':'go',current.id,current.url);render(true);return
 }
 const hideForTls=isCertIssue(current.issue);
 send('activate',(!hideForTls&&current.url)?current.id:0);render(true);if(current.issue&&!hideForTls)connectionDialog(current);
}
function focusHomeSearch(){
 const elSearch=$('search');
 if(!elSearch||!isHome(current)||modal.open)return;
 elSearch.focus({preventScroll:true});
 requestAnimationFrame(()=>{if(isHome(current)&&!modal.open)$('search')?.focus({preventScroll:true})});
 setTimeout(()=>{if(isHome(current)&&!modal.open&&document.activeElement!==$('search'))$('search')?.focus({preventScroll:true})},35)
}
function goHome(focusSearch=false){
 current=HOME_TAB;
 showTab();
 if(focusSearch)focusHomeSearch()
}
function home(){goHome(false)}
function logoHome(){goHome(false)}
function showUpdates(){
 const found=tabs.find(t=>t.updates&&t.privateTab===current.privateTab);
 if(found){current=found;showTab()}
 else if(!add(!!current.privateTab,true))return;
 $('updatesPage').scrollTop=0;
 $('updatesPage').focus({preventScroll:true})
}
function displayURL(){return current.updates?'kase://updates':current.url}
function changeBlink(on){
 blink=on;save('blink',on);$('autoBlink').checked=on;
 if(on&&!motion)changeMotion(true);else updateMotion()
}
function navigate(value){
 if(/^kase:\/\/updates\/?$/i.test(value.trim())){showUpdates();return}
 const url=toURL(value);
 if(!url){hideFloat();if(value.trim())openPanel(tr('Проверь адрес'),el('p',tr('Введи адрес сайта по HTTP или HTTPS либо поисковый запрос.')));return}
 if(onlyHTTPS&&url.startsWith('http:')&&!/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(url)){hideFloat();requestHTTPS(url);return}
 if(!bridge){hideFloat();if(temporary(current))openPanel(tr('Нужен KASE'),el('p',tr('Запусти KASE.exe, чтобы открыть вкладку в режиме инкогнито.')));else location.assign(url);return}
 // Se siamo sulla K (Home fissa), apre sempre in una nuova scheda normale lasciando pulita la Home.
 if(isHome(current)){
   HOME_TAB.draft='';
   if($('search'))$('search').value='';
   if(!add(false))return
 }
 // Invia subito l'IPC di navigazione a Rust (ms 0) prima di chiudere overlay/renderizzare.
 current.discarded=false;current.restoring=false;current.lazy=false;current.returnUrl='';current.returnTitle='';current.draft='';current.updates=false;current.url=url;current.issue=null;current.title=hostname(url);current.loading=true;
 send(current.compat?'compat':current.privateTab?'private':'go',current.id,url);
 if(modal.open)modal.close();
 hideFloat();
 $('address').blur();$('search').blur();
 render(true)
}
const tabNodes=new WeakMap();
// Pointer capture stays on the strip even if a tab's title changes during a drag.
function beginTabMove(e,t){
 if(e.button!==0||!e.isPrimary||e.target.closest('button')||tabMove)return;
 const strip=$('tabs'),source=tabNodes.get(t).tab;
 const start=e.clientX,offset=start-source.getBoundingClientRect().left;
 const pointer=e.pointerId;
 let active=false,frame=0,moveRaf=0,x=start,target=t;
 const abort=new AbortController(),opts={signal:abort.signal};
 function update(){
    const bounds=strip.getBoundingClientRect(),node=tabNodes.get(t)?.tab;
    if(!node?.isConnected)return finish(false);
    const left=Math.max(bounds.left,Math.min(bounds.right-node.offsetWidth,x-offset));
    const base=bounds.left+node.offsetLeft-strip.scrollLeft;
    node.classList.add('moving');
    node.style.transform='translateX('+(left-base)+'px)';
    const center=left+node.offsetWidth/2;
    const peers=tabs.filter(u=>!!u.pinned===!!t.pinned);
    const origin=peers.indexOf(t);
    if(origin<0)return finish(false);
    let dest=origin,best=Infinity;
    peers.forEach((u,i)=>{
       const n=tabNodes.get(u).tab;
       const distance=Math.abs(center-(bounds.left+n.offsetLeft-strip.scrollLeft+n.offsetWidth/2));
       if(distance<best){best=distance;dest=i}
    });
    target=peers[dest];
    const gap=parseFloat(getComputedStyle(strip).columnGap)||2;
    peers.forEach((u,i)=>{
       if(u===t)return;
       const shift=i>=dest&&i<origin?1:i>origin&&i<=dest?-1:0;
       const peerNode=tabNodes.get(u).tab;
       const deltaW=Math.min(node.offsetWidth,peerNode.offsetWidth)+gap;
       peerNode.style.transform=shift?'translateX('+(shift*deltaW)+'px)':''
    });
    const delta=x<bounds.left+22?-10:x>bounds.right-22?10:0;
    if(delta&&!frame)frame=requestAnimationFrame(()=>{
       frame=0;const old=strip.scrollLeft;strip.scrollLeft+=delta;
       if(old!==strip.scrollLeft)update()
    })
 }
 function finish(commit){
    abort.abort();cancelAnimationFrame(frame);cancelAnimationFrame(moveRaf);tabMove=null;
    if(!active)return;
    if(strip.hasPointerCapture(pointer))strip.releasePointerCapture(pointer);
    for(const n of strip.children){n.classList.remove('moving');n.style.transform=''}
    strip.classList.remove('sorting');
    const a=tabs.indexOf(t),b=tabs.indexOf(target);
    if(commit&&a>=0&&b>=0&&a!==b&&!!t.pinned===!!target.pinned){
       tabs.splice(b,0,...tabs.splice(a,1));renderTabs()
    }
 }
 tabMove=finish;
 window.addEventListener('pointermove',ev=>{
    if(ev.pointerId!==pointer)return;
    x=ev.clientX;
    if(!active){
       if(Math.abs(x-start)<5)return;
       active=true;strip.setPointerCapture(pointer);strip.classList.add('sorting')
    }
    if(!moveRaf)moveRaf=requestAnimationFrame(()=>{moveRaf=0;update()})
 },opts);
 window.addEventListener('pointerup',ev=>{if(ev.pointerId===pointer)finish(true)},opts);
 window.addEventListener('pointercancel',ev=>{if(ev.pointerId===pointer)finish(false)},opts);
 strip.addEventListener('lostpointercapture',ev=>{if(ev.target===strip&&ev.pointerId===pointer)finish(false)},opts);
 window.addEventListener('blur',()=>finish(false),opts);
 window.addEventListener('keydown',ev=>{if(ev.key==='Escape')finish(false)},opts)
}
let tabMove=null,lastActiveTabId=0,lastTabCount=0,preservedBeforeClear=null;
function renderTabs(){
 snapshot();
 const strip=$('tabs');
 for(const [index,t] of tabs.entries()){
   const host=t.url?hostname(t.url).toLowerCase():'';
   const key=JSON.stringify([language,t.title,host,t.pinned,t.privateTab,t.compat,t.updates,t.loading,!!t.issue,t.muted,!!t.url,!!t.discarded]);
   const cached=tabNodes.get(t);
   if(cached?.key===key){
      cached.tab.classList.toggle('active',current===t);
      cached.tab.classList.toggle('discarded',!!t.discarded);
      if(strip.children[index]!==cached.tab){strip.insertBefore(cached.tab,strip.children[index]||null)}
      continue
   }
   if(tabMove&&cached?.tab.classList.contains('moving')){
      cached.tab.classList.toggle('active',current===t);
      continue
   }
   const tab=el('div','','tab'+(current===t?' active':''));tab.classList.toggle('pinned',!!t.pinned);tab.classList.toggle('secret',temporary(t));tab.classList.toggle('discarded',!!t.discarded);
   const baseTitle=t.privateTab?(t.url?tr('Режим инкогнито · ')+t.title:t.title):t.compat?tr('Отдельное подключение · ')+t.title:t.title;
   tab.title=t.discarded?baseTitle+' · '+t3('In pausa (scaricata)','Unloaded (sleeping)','Выгружена из памяти'):baseTitle;
   if(!cached&&effects&&strip.childElementCount)tab.classList.add('arrive');
   let img;
   const isExt=isExtURL(t.url);
   const useFav=host&&!isExt&&!t.updates&&!t.loading&&!t.issue&&!t.muted&&!t.privateTab&&!t.compat;
   if(useFav){
      img=document.createElement('img');img.className='fav';img.alt='';img.decoding='async';
      img.src='favicon?host='+encodeURIComponent(host);
      img.onerror=()=>{img.replaceWith(icon('globe'))}
   }else{
      img=icon(t.updates?'spark':t.loading?'spin':t.issue?'alert':t.muted?'mute':t.privateTab?'mask':isExt?'puzzle':t.pinned?'pin':t.compat?'layers':t.url?'globe':'spark');
      if(t.loading)img.classList.add('spin')
   }
   const x=button('',e=>{e.stopPropagation();closeTab(t)},'');x.title=tr('Закрыть вкладку');x.append(icon('x'));
   tab.append(img,el('span',(t.compat?'[TCP] ':'')+t.title),x);
   tab.oncontextmenu=e=>{e.preventDefault();tabTools(t)};
   if(t.muted){img.style.cursor='pointer';img.onclick=e=>{if(t===current||(!t.pinned&&!strip.classList.contains('iconTabs'))){e.stopPropagation();toggleMute(t)}}}
   tab.onclick=()=>{current=t;showTab()};tab.onmousedown=e=>{if(e.button===1)e.preventDefault()};tab.onauxclick=e=>{if(e.button===1)closeTab(t)};
   tab.tabIndex=0;
   tab.onkeydown=e=>{if(e.target===tab&&e.key==='Enter')tab.click()};
   tab.onpointerdown=e=>beginTabMove(e,t);
   if(cached?.tab.parentNode===strip)cached.tab.replaceWith(tab);
   if(strip.children[index]!==tab)strip.insertBefore(tab,strip.children[index]||null);
   tabNodes.set(t,{key,tab})
 }
 while(strip.children.length>tabs.length){strip.lastElementChild.remove()}
 syncTabDensity();
 const activeChanged=current&&current.id!==lastActiveTabId;
 const addedTab=tabs.length>lastTabCount;
 lastActiveTabId=current?current.id:0;
 lastTabCount=tabs.length;
 if((activeChanged||addedTab)&&!tabMove&&tabs.length>1)strip.querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function changeShower(on){
 shower=on;save('shower',on);
 if(on&&!motion)changeMotion(true);else updateMotion()
}
$('showerToggle').onchange=e=>changeShower(e.target.checked);
let motionState='',winOccluded=false,winFocused=true,hasCustomBg=false,customBgSeq=0;
const LUNA_OUTFITS={default:'luna.webp',lace:'outfits/luna_lace.webp',choker:'outfits/luna_choker.webp',techwear:'outfits/luna_techwear.webp'};
let lunaOutfit=read('lunaOutfit','default');
if(!LUNA_OUTFITS[lunaOutfit])lunaOutfit='default';
function lunaOutfitSrc(){return LUNA_OUTFITS[lunaOutfit]||'luna.webp'}
function applyLunaOutfit(key){
 lunaOutfit=LUNA_OUTFITS[key]?key:'default';
 save('lunaOutfit',lunaOutfit);
 document.documentElement.style.setProperty('--luna-outfit-url',`url("${lunaOutfitSrc()}")`);
 if(!hasCustomBg){
   const artEl=$('art');
   if(artEl){artEl.onerror=()=>{artEl.src='luna.webp'};artEl.src=lunaOutfitSrc()}
 }
 const grid=$('lunaOutfitGrid');
 if(grid){
   grid.classList.toggle('disabled',hasCustomBg);
   for(const b of grid.querySelectorAll('.outfitCard')){
     const act=b.dataset.outfit===lunaOutfit;
     b.classList.toggle('active',act);
     b.setAttribute('aria-pressed',String(act));
     b.disabled=hasCustomBg
   }
 }
}
function applyCustomBg(has){
 hasCustomBg=!!has;
 save('hasCustomBg',hasCustomBg);
 const root=document.documentElement;
 root.classList.toggle('has-custom-bg',hasCustomBg);
 const url=hasCustomBg?'custom-bg?t='+Date.now():lunaOutfitSrc();
 const artEl=$('art');
 if(artEl){
   artEl.onerror=hasCustomBg?()=>{if(hasCustomBg)applyCustomBg(false)}:null;
   artEl.src=url
 }
 if(hasCustomBg)root.style.setProperty('--custom-bg-url',`url("${url}")`);
 else root.style.removeProperty('--custom-bg-url');
 const resetBtn=$('customBgReset');
 if(resetBtn){resetBtn.disabled=!hasCustomBg;resetBtn.hidden=!hasCustomBg}
 const grid=$('lunaOutfitGrid');
 if(grid){
   grid.classList.toggle('disabled',hasCustomBg);
   for(const b of grid.querySelectorAll('.outfitCard'))b.disabled=hasCustomBg
 }
 updateMotion()
}
async function processCustomBgFile(file){
 if(!file||!/^image\/(png|jpeg|webp)$/i.test(file.type||'')){
   notify(tr('Не удалось обработать изображение'));return
 }
 const seq=++customBgSeq;
 let bmp=null;
 try{
   bmp=await createImageBitmap(file);
   if(seq!==customBgSeq){bmp.close();return}
   const maxSide=1600;
   const scale=Math.min(1,maxSide/Math.max(bmp.width,bmp.height));
   const w=Math.max(1,Math.round(bmp.width*scale));
   const h=Math.max(1,Math.round(bmp.height*scale));
   const c=document.createElement('canvas');
   c.width=w;c.height=h;
   const ctx=c.getContext('2d',{willReadFrequently:true});
   ctx.imageSmoothingEnabled=true;
   ctx.imageSmoothingQuality='high';
   ctx.fillStyle='#020204';
   ctx.fillRect(0,0,w,h);
   ctx.drawImage(bmp,0,0,w,h);
   bmp.close();bmp=null;
   const img=ctx.getImageData(0,0,w,h);
   const d=img.data;
   // LUT B&N cinematografico con spalla filmica pearl-gray (tetto ~#bbbdc2) + dithering triangolare anti-banding.
   const rLut=new Float32Array(256),gLut=new Float32Array(256),bLut=new Float32Array(256);
   for(let k=0;k<256;k++){
     const l=k/255;
     const s=l<0.5?0.5*Math.pow(2*l,1.18):1-0.5*Math.pow(2*(1-l),1.12);
     const roll=s/(1+0.32*s*s);
     const v=Math.max(0,Math.min(1,0.010+roll*0.97))*255;
     rLut[k]=v*0.985;
     gLut[k]=v*0.995;
     bLut[k]=v*1.02;
   }
   let seed=0x9e3779b9;
   const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
   for(let i=0;i<d.length;i+=4){
     const y=Math.min(255,Math.round(0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2]));
     const n=(rnd()+rnd()-1)*0.65;
     d[i]=Math.max(0,Math.min(255,Math.round(rLut[y]+n)));
     d[i+1]=Math.max(0,Math.min(255,Math.round(gLut[y]+n)));
     d[i+2]=Math.max(0,Math.min(255,Math.round(bLut[y]+n)));
     d[i+3]=255;
   }
   ctx.putImageData(img,0,0);
   let dataUrl='';
   for(const q of [0.92,0.84,0.72,0.58]){
     dataUrl=c.toDataURL('image/webp',q);
     if(dataUrl.length<=2_750_000)break
   }
   if(seq!==customBgSeq)return;
   if(!dataUrl.startsWith('data:image/webp;base64,')||dataUrl.length>2_750_000){
     notify(tr('Не удалось обработать изображение'));return
   }
   send('custom-bg-set',dataUrl)
 }catch{
   if(bmp)try{bmp.close()}catch{}
   notify(tr('Не удалось обработать изображение'))
 }
}
function pickCustomBg(){
 const inp=document.createElement('input');
 inp.type='file';inp.accept='image/png,image/jpeg,image/webp';
 inp.onchange=()=>{const f=inp.files?.[0];if(f)processCustomBgFile(f)};
 inp.click()
}
function fpsLabel(mode){
 const m=String(mode||'30').toLowerCase();
 if(m==='off')return t3('Off','Off','Выкл');
 if(m==='max')return t3('Max','Max','Макс');
 return m+' FPS'
}
function syncFpsControls(){
 const idx=Math.max(0,FPS_STEPS.indexOf(fpsMode));
 for(const inp of document.querySelectorAll('.fpsRange'))inp.value=String(idx);
 for(const b of document.querySelectorAll('.fpsBadge'))b.textContent=fpsLabel(fpsMode);
 const hairBox=$('hairToggle'),blinkBox=$('blinkToggle'),starsBox=$('starsToggle');
 if(hairBox)hairBox.checked=motion&&hairOn;
 if(blinkBox)blinkBox.checked=motion&&blink;
 if(starsBox)starsBox.checked=motion&&shower;
 if($('autoBlink'))$('autoBlink').checked=motion&&blink;
 if($('showerToggle'))$('showerToggle').checked=motion&&shower
}
function setFpsMode(next,syncRust=true){
 const normMode=FPS_STEPS.includes(String(next||'').toLowerCase())?String(next).toLowerCase():'30';
 fpsMode=normMode;
 save('fpsMode',fpsMode);
 if(fpsMode!=='off'){
   lastActiveFps=fpsMode;
   save('lastActiveFps',lastActiveFps);
   motion=true;
   if(!hairOn&&!blink&&!shower){hairOn=blink=true;save('hairOn',true);save('blink',true)}
 }else{
   motion=false
 }
 save('motion',motion);
 syncFpsControls();
 updateMotion();
 if(syncRust)send('config-fps',fpsMode)
}
function fpsControl(){
 const wrap=el('div','','fpsRow');
 const lbl=el('span',t3('Fluidità sfondo (FPS)','Background FPS','Частота фона (FPS)'));
 const badge=el('span',fpsLabel(fpsMode),'fpsBadge');
 const rWrap=el('div','','fpsRangeWrap');
 const range=el('input','','fpsRange');
 range.type='range';range.min='0';range.max=String(FPS_STEPS.length-1);range.step='1';
 range.value=String(Math.max(0,FPS_STEPS.indexOf(fpsMode)));
 range.setAttribute('aria-label',lbl.textContent);
 range.oninput=()=>{const m=FPS_STEPS[+range.value]||'30';setFpsMode(m,true)};
 rWrap.append(range);
 const ticks=el('div','','fpsTicks');
 for(const step of FPS_STEPS)ticks.append(el('span',step==='off'?'Off':step==='max'?'Max':step));
 wrap.append(lbl,badge,rWrap,ticks);
 return wrap
}
function updateMotion(){
 const active=motion&&fpsMode!=='off';
 const key=[active,fpsMode,hairOn,blink,shower,power,!!current.url,current.updates,modal.open,winOccluded,winFocused,document.hidden,hasCustomBg].join('|');
 if(motionState===key)return;
 motionState=key;
 if($('showerToggle'))$('showerToggle').checked=shower&&active;
 const showHome=!current.url&&!current.updates&&!modal.open&&!winOccluded&&winFocused&&!document.hidden;
 const homePaused=!showHome||!active;
 document.documentElement.classList.toggle('scene-paused',homePaused);
 window.starfall?.(!homePaused&&shower);
 const moving=active&&((!hasCustomBg&&(hairOn||blink))||shower);
 $('motion').replaceChildren(icon(moving?'pause':'play'));
 $('motion').title=moving?tr('Остановить анимацию на главной'):tr('Включить анимацию на главной');
 window.scene?.(!homePaused&&hairOn&&!hasCustomBg,showHome,Number(power),!homePaused&&blink&&!hasCustomBg,fpsMode)
}
function setGlyph(id,key){
 const target=$(id);
 if(target.dataset.glyph===key)return;
 target.dataset.glyph=key;target.replaceChildren(icon(key))
}
function render(force=false){
 document.body.classList.toggle('hasPage',!!current.url);
 $('status').tabIndex=current.url?0:-1;
 $('status').setAttribute('aria-label',current.url?tr('Адрес сайта'):tr('Главная'));
 const updates=!!current.updates;
 if(force)clock();
 const onHome=isHome(current);
 $('logo').classList.toggle('active',onHome);
 $('logo').setAttribute('aria-current',onHome?'page':'false');
 const activeTls=!updates&&!!current.url&&isCertIssue(current.issue);
 document.querySelector('main').hidden=updates||(!!current.url&&!activeTls);deviceState();if(prompts.size)showPrompt();
 $('updatesPage').hidden=!updates;
 renderTlsError();
 $('autoBlink').checked=blink&&motion;
 if(updates&&force)window.releasePreview?.();
 renderTabs();
 if(force||document.activeElement!==$('address'))$('address').value=displayURL();
 const curExt=isExtURL(current.url);
 const certBad=isCertIssue(current.issue);
 const insecureHttp=!certBad&&!current.issue&&!current.loading&&!!current.url&&current.url.startsWith('http:')&&!/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(current.url);
 setGlyph('status',current.issue?'alert':current.loading||!current.url?'globe':curExt?'puzzle':current.url.startsWith('https:')?'lock':'alert');
 $('status').classList.toggle('insecure',certBad||insecureHttp);
 $('urlForm').classList.toggle('insecure',certBad||insecureHttp);
 const chip=$('certChip');
 if(chip){
   chip.hidden=!(certBad||insecureHttp);
   chip.textContent=certBad?t3('Certificato non sicuro','Insecure certificate','Небезопасный сертификат'):t3('Non sicuro','Not secure','Не защищено');
   chip.title=certBad?t3('Errore certificato TLS/SSL · Clicca per dettagli','TLS/SSL certificate error · Click for details','Ошибка сертификата TLS/SSL'):t3('Connessione HTTP non cifrata','Unencrypted HTTP connection','Незашифрованное соединение HTTP');
 }
 $('status').title=certBad?t3('Errore certificato TLS/SSL','TLS/SSL certificate error','Ошибка сертификата TLS/SSL'):current.issue?tr('Ошибка подключения'):current.loading?tr('Соединение…'):current.updates?tr('Обновления'):!current.url?tr('Главная'):curExt?t3('Estensione','Extension','Расширение'):current.url.startsWith('https:')?'HTTPS':'HTTP';
 $('hiddenMode').hidden=!current.privateTab;
 $('address').placeholder=current.privateTab?tr('Режим инкогнито'):tr('Поиск или адрес сайта');
 $('search').placeholder=current.privateTab?tr('Поиск или адрес сайта в режиме инкогнито'):tr('Введите запрос или адрес сайта');
 $('scale').hidden=!current.url||!current.zoom||current.zoom===100;
 $('scale').textContent=(current.zoom||100)+'%';
 $('privacy').classList.toggle('active',temporary(current));
 updateShieldButton();
 $('netHelp').hidden=!isYouTube(current.url);
 $('back').disabled=!current.back;$('next').disabled=!current.next;
 $('reload').disabled=!current.url;setGlyph('reload',current.loading?'x':'reload');$('reload').title=current.loading?tr('Остановить'):tr('Обновить');
 $('star').classList.toggle('saved',marks.some(m=>m.url===current.url));$('star').disabled=!safeURL(current.url);
 $('star').title=$('star').classList.contains('saved')?tr('Убрать из закладок'):tr('Добавить в закладки (Ctrl+D)');
 updateMotion()
}
$('status').setAttribute('role','button');
$('status').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('status').click()}};
function openSitePopover(anchorEl){
 if(!safeURL(current.url))return;
 const u=new URL(current.url);
 const host=normDomainClient(u.hostname)||u.hostname;
 const certBad=isCertIssue(current.issue);
 const isHttps=u.protocol==='https:'&&!certBad;
 const statusRow=el('div','',certBad||!isHttps?'siteStatusRow insecure':'siteStatusRow');
 statusRow.append(
   el('strong',host),
   el('span',certBad?t3('Certificato non sicuro','Insecure certificate','Небезопасный'):isHttps?t3('Connessione HTTPS','HTTPS secure','Защищено HTTPS'):t3('Non sicuro (HTTP)','Not secure (HTTP)','Не защищено'),certBad||!isHttps?'siteBadge insecure':'siteBadge')
 );
 const parts=[statusRow];
 if(/(^|\.)xn--/.test(u.hostname))parts.push(el('p',tr('Международное имя показано в формате Punycode. Проверь написание домена.'),'fine'));
 if(certBad){
   parts.push(el('p',tlsReasonText(Number(current.issue?.reason)||5),'fine'));
 }else{
   parts.push(el('p',isHttps?t3('Connessione cifrata TLS/SSL attiva per questo dominio.','Encrypted TLS/SSL connection active for this domain.','Шифрованное соединение TLS/SSL активно.'):tr('HTTP без шифрования. Не вводи личные данные.'),'fine'));
 }
 if(host){
   const shieldOff=shieldState.level===0;
   const excluded=isShieldExcluded(host);
   const shSwitch=check(
     t3('Shield attivo su questo sito','Shield active on this site','Shield активен на сайте'),
     !shieldOff&&!excluded,
     on=>{
       send('shield-toggle-site',host,true);
       toggleShieldExceptionClient(host,on);
       updateShieldButton();
       dismissPanel()
     }
   );
   const shInp=shSwitch.querySelector('input');
   if(shInp&&shieldOff){
     shInp.disabled=true;
     shSwitch.title=t3('KASE Shield è disattivato globalmente','KASE Shield is disabled globally','KASE Shield отключён глобально')
   }
   parts.push(group(shSwitch))
 }
 if(isHttps&&!temporary(current)){
   parts.push(item('lock',local('Разрешения сайтов','Site permissions'),()=>devicePanel()))
 }
 const qa=el('div','','siteQuickActions');
 if(current.back)qa.append(button(t3('Torna indietro','Go back','Назад'),()=>{modal.close();key('back')},'action'));
 qa.append(button(t3('Torna alla Home','Back to Home','На главную'),()=>{modal.close();goHome(false)},certBad?'action primary':'action'));
 parts.push(qa);

 const ref=(anchorEl||$('status')).getBoundingClientRect();
 const popW=Math.min(352,Math.max(240,window.innerWidth-24));
 const x=Math.max(12,Math.min(Math.round(ref.left),window.innerWidth-popW-12));
 const y=Math.max(56,Math.min(Math.round(ref.bottom+8),window.innerHeight-180));
 modal.style.setProperty('--site-x',x+'px');
 modal.style.setProperty('--site-y',y+'px');
 dialog(certBad?t3('Connessione non sicura','Connection not secure','Небезопасное соединение'):tr('Адрес сайта'),parts,false,null,'site')
}
$('status').onclick=()=>openSitePopover($('status'));
if($('certChip'))$('certChip').onclick=()=>openSitePopover($('certChip'));
function toggleMark(confirmed=false){
 if(!safeURL(current.url))return;
 const i=marks.findIndex(m=>m.url===current.url);
 if(i<0&&temporary(current)&&confirmed!==true){
    openPanel(tr('Сохранить закладку?'),el('p',tr('Адрес из режима инкогнито останется в обычных закладках на этом компьютере.')),button(tr('Сохранить'),()=>{modal.close();toggleMark(true)},'action primary'));return
 }
 if(i>=0)marks.splice(i,1);else marks.unshift({url:current.url,title:current.title});
 save('marks',marks);render()
}
function renderQuick(){
 $('quick').replaceChildren();
 quick.forEach(([name,url,key],i)=>{
    const b=button('',()=>navigate(url),'quick');b.title=name+tr(' · Правая кнопка — изменить');
    b.onauxclick=e=>{if(e.button===1&&add(current.privateTab))navigate(url)};const tile=el('b');if(key)tile.append(icon(key));else tile.textContent=name.slice(0,1).toUpperCase();
    b.append(tile,el('span',name));b.oncontextmenu=e=>{e.preventDefault();editQuick(i)};$('quick').append(b)
 });
 const a=button('',()=>quick.length<5?editQuick():shortcutList(),'quick'),plus=el('b');
 plus.append(icon(quick.length<5?'plus':'tune'));a.append(plus,el('span',quick.length<5?tr('Добавить'):tr('Изменить')));$('quick').append(a)
}
function hideFloat(){
 closeHints();$('engines').hidden=true;$('provider').setAttribute('aria-expanded','false');
}
function engineState(){
 $('provider').title=tr('Поиск · ')+tr(engine);$('provider').setAttribute('aria-label',tr('Выбор поисковика. Сейчас ')+tr(engine))
}
$('provider').onclick=()=>{
 const pop=$('engines'),wasOpen=!pop.hidden;hideFloat();if(wasOpen)return;
 pop.replaceChildren();
 for(const key of Object.keys(engines)){
   const b=button(tr(key),()=>{engine=key;save('engine',key);engineState();hideFloat();$('search').focus()},key===engine?'selected':'');
   b.prepend(icon(key===engine?'check':'search'));pop.append(b)
 }
 pop.hidden=false;$('provider').setAttribute('aria-expanded','true')
};
const norm=s=>s.trim().replace(/\s+/g,' ').toLowerCase().replaceAll('ё','е');
// Build the offline index only on the first non-empty search.
let matches;
function dictionary(query){
 if(matches)return matches(query);
const phrases=('ютуб|ютубер|ютуб музыка|ютуб студия|ютуб шортс|ютуб смотреть|ютуберы|ютуб для детей|ютюб|youtube|youtube music|youtube studio|youtube shorts|telegram|телеграм|телеграм веб|телеграм скачать|телеграм каналы|телеграм бот|вконтакте|вк музыка|вк видео|вк вход|яндекс|яндекс карты|яндекс переводчик|яндекс музыка|яндекс почта|гугл|гугл переводчик|гугл карты|гугл диск|google|google maps|google translate|google drive|google docs|gmail|github|github desktop|гитхаб|дискорд|дискорд скачать|discord|чат гпт|chatgpt|steam|стим|стим магазин|стим поддержка|стим скачать|twitch|твич|тик ток|тикток|tiktok|музыка|музыка онлайн|погода|погода сегодня|погода на завтра|погода на неделю|погода на месяц|новости|новости сегодня|карты|карты мира|курс доллара|курс евро|переводчик|переводчик с английского|википедия|кино|кино онлайн|кинопоиск|фильмы|фильмы 2026|фильмы онлайн|сериалы|аниме|аниме смотреть|аниме онлайн|майнкрафт|майнкрафт моды|майнкрафт скачать|minecraft|minecraft mods|роблокс|roblox|кс 2|кс 2 настройки|кс 2 прицел|cs2|cs2 settings|faceit|фейсит|озон|озон доставка|вайлдберриз|авито|скорость интернета|speedtest|обои на рабочий стол|обои на телефон|windows 11|windows 11 скачать|как сделать скриншот|как установить браузер|как обновить драйверы|как узнать свой ip|как очистить кэш|kase|kase браузер').split('|');
// Fixed ranking, no requests to a suggestion service. Expand only matching templates.
const everyday=`аккумулятор|автобус|авито|анекдоты|аккумулятор для машины|аккаунт Steam|аккумулятор для телефона|аккумулятор 12 вольт|аккаунт Google|аккорды для гитары|аккредитация|аккумулятор для ноутбука|аккумуляторная дрель|аквариум|авиабилеты|афиша|аптека|адрес|английский язык|алфавит|алиса|автомобили|автошкола|антивирус|архиватор
билеты|банк|браузер|блины рецепт|бассейн|библиотека|бесплатные игры|блютуз|блок питания|билеты на поезд|билеты на самолёт|билеты в кино|букет цветов|беговая дорожка|будильник онлайн|беспроводные наушники
время|видео|видеокарта|велосипед|валюта|вход в почту|включить микрофон|восстановить пароль|высота стола|витамины|вкусный ужин|видеоредактор|веб камера|весы|вокзал|врач|вода|госуслуги|гороскоп|гдз|график работы|гитара|география|графический планшет|генератор паролей|где поесть рядом|где скачать драйверы|где находится посылка|где купить билеты
доставка еды|дневник|доллар в рублях|драйверы|дом|диван|двери|дизайн квартиры|дорамы|детские книги|достопримечательности|день рождения|длина окружности|дорога|еда|евро в рублях|егэ|ежедневник|единый билет|ёлка|ёжик|животные|жд билеты|журнал|жильё посуточно|жареная картошка
занавески|зарядка|завтра погода|заказать пиццу|закат сегодня|запись к врачу|заказать такси|загрузки|занавески на кухню|занавески в спальню|занавески в зал|занавески на окна|зарядка для телефона|зарядка для ноутбука|зарядка по утрам|зарядное устройство|задачи по математике|заставки на телефон|знаки зодиака|зеркало|звёздное небо|звук дождя|зимние шины
игры|интернет|инстаграм|искусственный интеллект|история|индекс по адресу|ипотека|инструкция|игры на двоих|игры на пк|игры онлайн|игровое кресло|йога|йогурт домашний
калькулятор|календарь|картинки|кроссовки|компьютер|книги|клавиатура|купить билет|кофе|кошка|котята|кондиционер|камера|куртка|кровать|кухня|кресло|карта метро|калькулятор процентов|когда каникулы|как приготовить блины|как приготовить рис|как сварить яйцо|как выбрать ноутбук|как узнать свой номер|как подключить наушники|как поменять пароль|как ускорить компьютер|как удалить аккаунт|как нарисовать кошку|как научиться рисовать|как скачать видео|как создать сайт|как создать игру|как создать почту|как создать свой браузер
лампа|личный кабинет|летние каникулы|лента новостей|лыжи|логотип|лаборатория|маршрут|магазин|машина|мебель|монитор|мышка|математика|мультфильмы|метро|молоко|микрофон|море|москва|мода|мемы|мышь беспроводная|мышь игровая
ноутбук|наушники|новый год|нейросеть|навигатор|номер телефона|настройки|настольные игры|налоги|найти песню|найти телефон|наушники с микрофоном|обои|одежда|обувь|окна|олимпиада|открытки|отели|отследить посылку|онлайн переводчик|оплата интернета|оперативная память|отпуск|огэ
почта|пицца|прогноз погоды|подарок|поезда|плейлист|пылесос|принтер|процессор|планшет|подушка|платье|покупки|праздники|песни|проверка скорости интернета|проверить орфографию|проверить трек номер|почему не работает интернет|почему компьютер тормозит|почему не открывается ютуб|почему не работает звук|как найти телефон
расписание|рецепты|работа|радио онлайн|ремонт|рисунки|размер одежды|рубли в доллары|расписание автобусов|расписание поездов|расписание электричек|рецепты на ужин|роутер|рюкзак|русский язык
скачать браузер|смотреть фильмы|спорт|смартфон|словарь|скриншот|стол|стул|светильник|собака|стиральная машина|сколько времени|сколько дней до нового года|сколько грамм в столовой ложке|сколько стоит компьютер|сегодня праздник|сериалы онлайн|сборка пк|создать почту|социальные сети|снег
телефон|такси|таймер|телевизор|транспорт|таблица умножения|тест скорости интернета|текст песни|тренировка дома|театр|туры|трек номер|утюг|ужин|учебник|уроки английского|университет|установка windows|услуги|фото|футбол|фотошоп|фон на рабочий стол|физика|фонарик|фитнес|холодильник|хоккей|химия|хлеб|хостинг|худи|цветы|цены|центральный банк|цифровые часы|цитаты
часы|чат|чайник|чемпионат|что посмотреть|что приготовить на ужин|что подарить на день рождения|что делать если нет звука|что такое нейросеть|шторы|школа|шкаф|шины|шахматы онлайн|шрифт|шоколадный торт|щенки|щётка для зубов|экран|электронный дневник|электричка|электронная почта|экзамены|энциклопедия|юла|юмор|юристы|южный парк|яблоки|японский язык|яркость экрана
amazon|apple|apple music|airbnb|android|anime|battery|browser|bing|booking|calculator|calendar|camera|canva|chrome|clock|currency converter|dictionary|download|drivers|ebay|email|english|facebook|firefox|flights|free games|games|how to take a screenshot|how to update windows|hotmail|instagram|iphone|internet speed test|jobs|keyboard|laptop|maps|music|movies|microsoft|news|netflix|outlook|online calculator|photos|pinterest|python|qr code|reddit|recipes|spotify|shopping|speed test|translate|twitter|travel|usb|video editor|weather|weather tomorrow|wikipedia|xbox|yahoo|zoom`.split(/[|\n]/);
const cities='москва|санкт-петербург|ялта|симферополь|севастополь|казань|сочи|краснодар|ростов-на-дону|воронеж|екатеринбург|омск|пермь|уфа|самара|новосибирск|владивосток|иркутск|тула|минск|киев|алматы|астана|ташкент|париж|лондон|берлин|стамбул|дубай|нью-йорк|токио|калининград|челябинск|волгоград|нижний новгород|красноярск|тюмень|саратов|рязань|тверь|ярославль|владимир|оренбург|пенза|курск|хабаровск|архангельск|мурманск|псков|смоленск|белгород|брянск|сургут|томск|барнаул|кемерово|ижевск|киров|анапа|геленджик|судак|керчь|евпатория|феодосия|алушта|кисловодск|ставрополь|махачкала|туапсе|адлер|тольятти|великий новгород|вологда|душанбе|бишкек|баку|тбилиси|ереван|рим|мадрид|прага|вена|варшава|амстердам|пекин|сеул|бангкок|торонто|лос-анджелес'.split('|');
const recipes='блины|сырники|пицца|оладьи|борщ|паста|шарлотка|бисквит|котлеты|плов|пельмени|вафли|печенье|чизкейк|драники|омлет|карбонара|винегрет|хачапури|тирамису|салат цезарь|медовик|панкейки|кексы|тесто для пиццы|хлеб|суп|лазанья|круассаны|булочки|шашлык'.split('|');
const itPhrases='meteo oggi|meteo domani|meteo settimana|notizie oggi|notizie italia|traduttore italiano inglese|traduttore|wikipedia|youtube musica|youtube studio|telegram web|github desktop|google maps|google drive|google translate|speed test|velocità internet|calcolatrice|calendario|orario attuale|oroscopo|ricette veloci|ricetta pasta carbonara|ricetta pizza fatta in casa|ricetta tiramisù|ricetta lasagna|ricetta risotto|voli low cost|treni italia|trenitalia|italo|mappe roma|mappe milano|film stasera|serie tv|anime streaming|musica online|spotify web|discord web|netflix|amazon italia|ebay|subito|kase browser|come fare screenshot|come svuotare cache|come aggiornare driver|windows 11'.split('|');
const itCities='roma|milano|napoli|torino|palermo|genova|bologna|firenze|bari|catania|venezia|verona|messina|padova|trieste|brescia|parma|modena|reggio emilia|perugia|cagliari|pisa|lecce|salerno|bergamo|parigi|londra|berlino|madrid|new york|tokyo|amsterdam|praga|vienna'.split('|');
const generic=[...new Set(language==='it'?[...itPhrases,...itCities,'youtube','youtube music','github','telegram web','gmail','google maps','wikipedia','chatgpt','discord','spotify','netflix','twitch','steam','speedtest','amazon']:language==='en'?['youtube','google','github','wikipedia','weather','translate','reddit','spotify','netflix','discord','steam','chatgpt','speedtest','maps','news','calculator']:[...phrases.slice(0,2),...everyday,...phrases,...cities,...recipes])].map(title=>[norm(title),title]);
const prefixes=new Map();
for(const entry of generic){
 const key=entry[0][0];
 if(!prefixes.has(key))prefixes.set(key,[]);
 prefixes.get(key).push(entry)
}
matches=function* (q){
 for(const [key,title] of prefixes.get(q[0])||[])if(key.startsWith(q))yield title;
 if(language!=='ru')return;
 // Match the first half before expanding any city routes or other suffixes.
 for(const [first,last] of [
   [['погода','погода завтра','погода на неделю','время','карта','новости','билеты','отели','работа','афиша','доставка еды','такси','вокзал','аэропорт','рассвет','закат'],cities],
   [cities,['погода','погода на завтра','карта','достопримечательности','куда сходить','новости','время','расписание автобусов','отели','афиша','прогноз на неделю']],
   [recipes,['рецепт','рецепт пошагово','простой рецепт','рецепт с фото','в домашних условиях','калорийность']],
   [cities,cities],
   [cities.map(c=>'расстояние '+c),cities],
   [cities.map(c=>'маршрут '+c),cities]
 ]){
   for(const a of first){
     const key=norm(a)+' ';
     if(!key.startsWith(q)&&!q.startsWith(key))continue;
     for(const b of last)if(a!==b&&!a.endsWith(' '+b)&&(key+norm(b)).startsWith(q))yield a+' '+b
   }
 }
}
 return matches(query)
}
let owner=null,pick=-1,suggestItems=[],suggestOverlay=false,blurTimer=0,suggestTimer=0,suggestSeq=0,lastSuggestSeq=0,lastSuggestItems=[];
const results=$('suggest');
function closeHints(){
 clearTimeout(blurTimer);clearTimeout(suggestTimer);
 if(!owner)return;
 owner.setAttribute('aria-expanded','false');owner.removeAttribute('aria-activedescendant');
 if(suggestOverlay){suggestOverlay=false;send('overlay-hide','suggest')}
 else if(owner===$('address'))send('hintbox',0);
 owner=null;pick=-1;suggestItems=[];results.hidden=true;results.replaceChildren()
}
function placeHints(){
 if(!owner)return;
 const top=owner===$('address'),rect=owner.form.getBoundingClientRect();
 const y=Math.ceil(rect.bottom)+8,space=innerHeight-y-12;
 if(suggestOverlay&&top&&current.url){
   lastSuggestSeq=++suggestSeq;
   lastSuggestItems=suggestItems.slice();
   send('overlay-suggest',Math.floor(rect.left),y,Math.ceil(rect.width),owner.value===displayURL()||!owner.value.trim()?tr('Недавние запросы'):'',suggestItems.map(o=>({title:o.title,type:o.type,sub:o.url?hostname(o.url):o.type==='recent'?tr('Недавнее'):tr(engine),canDelete:o.type==='recent'})),pick,lastSuggestSeq);
   return
 }
 results.style.left=rect.left+'px';results.style.width=rect.width+'px';
 const above=!top&&space<173&&rect.top>space;
 results.style.maxHeight=Math.max(50,above?rect.top-16:space)+'px';
 results.style.top=above?'auto':y+'px';results.style.bottom=above?innerHeight-rect.top+8+'px':'auto';
 if(top&&current.url){
   const b=results.getBoundingClientRect();
   send('hintbox',Math.floor(b.left),Math.ceil(b.right),Math.ceil(b.bottom),Math.floor(b.top))
 }
}
function forget(title){
 const urls=new Set(searches.filter(s=>norm(s.title)===norm(title)).map(s=>s.url));
 searches=searches.filter(s=>!urls.has(s.url));visits=visits.filter(s=>!urls.has(s.url));
 save('searches',searches);save('visits',visits);
 suggest(owner)
}
function suggest(field=$('search')){
 if(!field||!current||!hints||modal.open){closeHints();return}
 if(owner&&owner!==field)closeHints();
 const q=field===$('address')&&field.value===displayURL()?'':norm(field.value);
 const options=[],seen=new Set();
 function offer(title,type,url=''){
    const key=url||norm(title);
    if(!key||seen.has(key))return;
    seen.add(key);options.push({title,type,url})
 }
 const personal=!temporary(current);
 if(personal&&logOn){
    for(const s of searches){
       if(!q||norm(s.title).startsWith(q))offer(s.title,'recent');
       if(options.length===(q?2:5))break
    }
 }
 if(q){
    const aliases={youtube:'yt video musica streaming ютуб',telegram:'tg chat messaggi телеграм',github:'gh codice repo гитхаб',vk:'вк вконтакте',google:'ricerca mail maps',wikipedia:'wiki enciclopedia'};
    const links=personal?[...tabs.filter(t=>t.url&&!temporary(t)).map(t=>({title:t.title,url:t.url,tab:true})),...quick.map(([title,url])=>({title,url})),...marks,...(logOn?visits:[])]:[];
    for(const v of links){
       if(!norm(v.title+' '+v.url+' '+(aliases[norm(v.title)]||'')).includes(q))continue;
       offer(v.title||hostname(v.url),v.tab?'layers':'globe',v.url);
       if(options.length>=6)break
    }
    for(const word of dictionary(q)){
       offer(word,'search');
       if(options.length>=10)break
    }
 }
 if(!options.length){closeHints();return}
 $('engines').hidden=true;$('provider').setAttribute('aria-expanded','false');
 owner=field;pick=-1;suggestItems=options;field.removeAttribute('aria-activedescendant');
 // Sui siti aperti usa l'overlay nativo così la pagina web sotto NON diventa mai nera!
 if(field===$('address')&&current.url&&_wryIpc){
   suggestOverlay=true;
   results.hidden=true;results.replaceChildren();
   field.setAttribute('aria-expanded','true');
   placeHints();
   return
 }
 suggestOverlay=false;
 results.replaceChildren();results.scrollTop=0;
 if(!q)results.append(el('div',tr('Недавние запросы'),'hintTitle'));
 options.forEach(({title,type,url},i)=>{
    const row=el('div','','hintRow'),b=button('',()=>url?navigate(url):submitText(title),'choice');
    b.id='hint-'+i;b.tabIndex=-1;b.setAttribute('role','option');b.setAttribute('aria-selected','false');
    b.append(icon(type),el('span',title),el('small',url?hostname(url):type==='recent'?tr('Недавнее'):tr(engine)));
    row.append(b);
    if(type==='recent'){
       const x=button('',()=>forget(title),'forget');x.title=tr('Удалить запрос');x.tabIndex=-1;
       x.setAttribute('aria-label',tr('Удалить запрос ')+title);x.append(icon('x'));row.append(x)
    }
    results.append(row)
 });
 field.setAttribute('aria-expanded','true');results.hidden=false;placeHints()
}
results.onmousedown=e=>e.preventDefault();
window.addEventListener('resize',placeHints);
window.addEventListener('blur',()=>{if(suggestOverlay){clearTimeout(blurTimer);blurTimer=setTimeout(()=>{if(suggestOverlay&&!document.hasFocus())closeHints()},110)}});
for(const field of [$('address'),$('search')]){
 field.setAttribute('role','combobox');field.setAttribute('aria-controls','suggest');
 field.setAttribute('aria-autocomplete','list');field.setAttribute('aria-expanded','false');
 field.onfocus=()=>{clearTimeout(blurTimer);clearTimeout(suggestTimer);if(field===$('address'))field.select();suggest(field)};
 field.onclick=()=>{clearTimeout(blurTimer);if(!owner)suggest(field)};
 field.oninput=()=>{
   if(field===$('search')){current.draft=field.value;suggest(field);return}
   clearTimeout(suggestTimer);
   suggestTimer=setTimeout(()=>suggest(field),45)
 };
 field.onblur=()=>{
   clearTimeout(blurTimer);
   blurTimer=setTimeout(()=>{
     if(document.activeElement===field)return;
     if(owner===field)closeHints();
     if(field===$('address')){field.value=displayURL();field.scrollLeft=0}
   },110)
 };
 field.onkeydown=e=>{
    if(e.isComposing)return;
    const arrow=e.key==='ArrowDown'||e.key==='ArrowUp';
    if(arrow&&!owner)suggest(field);
    if(e.key==='Escape'){
       e.preventDefault();e.stopPropagation();
       if(owner)closeHints();else{field.blur();if(field===$('address')&&current?.url)send('focus-tab')}
       return
    }
    if(owner!==field)return;
    const count=suggestOverlay?suggestItems.length:results.querySelectorAll('.choice').length;
    if(!count)return;
    if(arrow){
       e.preventDefault();e.stopPropagation();
       const down=e.key==='ArrowDown';
       pick=pick<0?(down?0:count-1):(pick+(down?1:-1)+count)%count;
       if(suggestOverlay){
          send('overlay-suggest-pick',pick)
       }else{
          const items=[...results.querySelectorAll('.choice')];
          items.forEach((b,i)=>b.setAttribute('aria-selected',String(i===pick)));
          field.setAttribute('aria-activedescendant',items[pick].id);
          items[pick].scrollIntoView({block:'nearest'})
       }
    }else if(pick>=0&&e.key==='Enter'){
       e.preventDefault();
       if(suggestOverlay){
          const it=suggestItems[pick];
          if(it)it.url?navigate(it.url):submitText(it.title)
       }else{
          results.querySelectorAll('.choice')[pick]?.click()
       }
    }else if(pick>=0&&e.key==='Delete'&&e.shiftKey){
       e.preventDefault();
       if(suggestOverlay){
          const it=suggestItems[pick];
          if(it?.type==='recent')forget(it.title)
       }else{
          results.querySelectorAll('.choice')[pick]?.nextElementSibling?.click()
       }
    }
 }
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.query,#address,#suggest'))hideFloat()});
document.addEventListener('focusin',e=>{if(!e.target.closest('.query,#address,#suggest'))hideFloat()});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='k'){e.preventDefault();key('commands');return}
 if(e.key==='F5'||((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='r')){e.preventDefault();if(current?.url)key('reload');return}
 if(e.key==='Escape'){
    hideFloat();if(e.target.closest('#engines'))$('provider').focus()
 }
 if(e.key==='/'&&!current.updates&&!current.url&&!modal.open&&!e.ctrlKey&&!e.altKey&&document.activeElement.tagName!=='INPUT'){e.preventDefault();$('search').focus()}
 if(!['ArrowDown','ArrowUp'].includes(e.key)||!e.target.closest('.query'))return;
 const choices=[...document.querySelectorAll('#engines:not([hidden]) button')];if(!choices.length)return;
 e.preventDefault();const ix=choices.indexOf(document.activeElement);
 choices[ix<0?(e.key==='ArrowDown'?0:choices.length-1):(ix+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length].focus()
});
document.addEventListener('contextmenu',e=>{if(!e.target.closest('input,textarea'))e.preventDefault()});
function clearTabBackdrop(){const b=$('tabBackdrop');if(b){b.hidden=true;b.onload=null;b.onerror=null;b.removeAttribute('src')}}
function syncPanel(){
 if(!modal.open)return;
 const over=!!current?.url&&!isCertIssue(current.issue);
 modal.classList.toggle('overSite',over);
 if(!over){clearTabBackdrop();send('panel-close');send('show',0);return}
 const x=modal.offsetLeft,y=modal.offsetTop;
 send('panel-box',Math.max(0,x),Math.max(0,y),x+modal.offsetWidth,y+modal.offsetHeight)
}
new ResizeObserver(syncPanel).observe(modal);
window.addEventListener('resize',syncPanel);
// Unified KASE Fluid transform + opacity motion for all #panel categories:
// - .panel-drawer  (side panels + History): symmetric slide from right (20px)
// - .panel-popover (3-dots menu): top-right scale(0.96) + translateY(-6px)
// - .panel-modal   (centered dialogs like Edit Site): center scale(0.96) + translateY(8px)
let panelCloseTimer=0,panelClosing=false,panelEndFn=null;
function panelCloseMs(){
 if(!effects||matchMedia('(prefers-reduced-motion: reduce)').matches)return 0;
 return ({fast:130,normal:165,slow:210})[speed]||165
}
function cancelPanelClose(){
 clearTimeout(panelCloseTimer);panelCloseTimer=0;
 if(panelEndFn){modal.removeEventListener('animationend',panelEndFn);panelEndFn=null}
 panelClosing=false;
 modal.classList.remove('is-closing');
 document.body.classList.remove('panel-closing');
 box.inert=false
}
function dismissPanel(){
 if(clearing||!modal.open||panelClosing)return;
 const ms=panelCloseMs();
 if(!ms){modal.close();return}
 panelClosing=true;
 box.inert=true;
 modal.classList.remove('is-open');
 modal.classList.add('is-closing');
 document.body.classList.add('panel-closing');
 const finish=()=>{
   if(!panelClosing)return;
   cancelPanelClose();
   if(modal.open)modal.close()
 };
 panelEndFn=e=>{if(e.target===modal)finish()};
 modal.addEventListener('animationend',panelEndFn);
 panelCloseTimer=setTimeout(finish,ms+45)
}
function dialog(title,items,side=false,back=null,mode=''){
 cancelPanelClose();
 if(title!==tr('Защищённая заметка')){notePending=null;const pn=$('privateNote');if(pn)pn.value=''}
 if(title!==tr('История'))refreshHistory=null;
 hideFloat();
 const isSite=mode==='site';
 const isPalette=mode==='palette';
 const isPopover=!isSite&&!isPalette&&title===tr('Меню');
 const isHistory=!isSite&&!isPalette&&title===tr('История');
 const isDrawer=!isSite&&!isPalette&&!isPopover&&(side||isHistory);
 modal.classList.toggle('side',side&&!isSite);
 modal.classList.toggle('compact',isPopover);
 modal.classList.toggle('panel-site',isSite);
 modal.classList.toggle('panel-palette',isPalette);
 modal.classList.toggle('panel-popover',isPopover);
 modal.classList.toggle('panel-drawer',isDrawer);
 modal.classList.toggle('panel-modal',!isSite&&!isPalette&&!isPopover&&!isDrawer);
 if(!isSite){modal.style.removeProperty('--site-x');modal.style.removeProperty('--site-y')}
 $('heading').textContent=title;$('return').hidden=!back;$('return').onclick=back;
 box.replaceChildren(...items);box.scrollTop=0;
 box.inert=false;
 const wasOpen=modal.open;
 if(!wasOpen){
   modal.classList.remove('is-open','is-closing');
   modal.showModal();
   updateMotion();
   void modal.offsetWidth;
   modal.classList.add('is-open')
 }else{
   modal.classList.add('is-open')
 }
 syncPanel();
 box.inert=false;
}
function openPanel(heading,...items){dialog(heading,items)}
let keepAddressFocus=false;
modal.onclose=()=>{if(!modal.open){cancelPanelClose();modal.classList.remove('is-open','panel-site','panel-palette');modal.style.removeProperty('--site-x');modal.style.removeProperty('--site-y');clearTabBackdrop();const keepAddr=keepAddressFocus;keepAddressFocus=false;clearTimeout(transferTimer);pendingApply=null;refreshHistory=null;send('panel-close',keepAddr?0:1);const hideForTls=isCertIssue(current.issue);if(!keepAddr)send('show',(!hideForTls&&current.url)?current.id:0);updateMotion();if(prompts.size)showPrompt()}};
window.addEventListener('resize',()=>{if(modal.open&&modal.classList.contains('panel-site'))modal.close()});
$('dismiss').onclick=dismissPanel;
modal.oncancel=e=>{e.preventDefault();dismissPanel()};
modal.onclick=e=>{if(e.target===modal&&!clearing){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismissPanel()}};
function hostname(url){try{return new URL(url).hostname}catch{return ''}}
function group(...nodes){const g=el('div','','set');g.append(...nodes);return g}
function item(iconKey,text,fn,shortcut=''){
 const b=button(text,fn,'action item');b.prepend(icon(iconKey));if(shortcut)b.append(el('small',shortcut));return b
}
function editQuick(i,prev=null){
 const it=quick[i],form=el('form'),n=el('input'),u=el('input'),err=el('p');
 n.type=u.type='text';n.maxLength=28;u.maxLength=1800;n.placeholder=tr('Название');u.placeholder=tr('Адрес сайта');n.value=it?.[0]||'';u.value=it?.[1]||'';n.required=u.required=true;
 const ok=el('button',tr('Сохранить'),'action primary');
 form.append(n,u,err,ok);
 const changed=()=>{save('quick',quick);renderQuick();if(prev)prev();else modal.close()};
 if(it)form.append(button(tr('Убрать с главной'),()=>{quick.splice(i,1);changed()}));
 form.onsubmit=e=>{e.preventDefault();const url=toURL(u.value,false);if(!url||!n.value.trim()){err.textContent=tr('Укажи название и адрес сайта, например example.org');return}
 if(quick.some((v,j)=>j!==i&&v[1]===url)){err.textContent=tr('Этот сайт уже на главной');return}
 quick[i??quick.length]=[n.value.trim(),url,defaults.find(d=>d[1]===url)?.[2]||''];changed()};
 dialog(it?tr('Изменить сайт'):tr('Добавить сайт'),[form],false,prev);n.focus()
}
function row(name,fn,del,subtitle='',symbol='globe'){
 const line=el('div','','line'),link=button('',fn,'link');
 const span=el('span',name);if(subtitle)span.append(el('small',subtitle));
 link.append(icon(symbol),span);link.title=subtitle||name;line.append(link);
 if(del){const remove=button('',del,'remove');remove.append(icon('x'));remove.title=tr('Удалить');line.append(remove)}
 return line
}
function shortcutList(back=null){
 const reopenList=()=>shortcutList(back);
 const rows=quick.map(([title,url,key],i)=>row(title,()=>editQuick(i,reopenList),()=>{quick.splice(i,1);save('quick',quick);renderQuick();reopenList()},hostname(url),key||'globe'));
 dialog(tr('Быстрый доступ'),[...rows,quick.length<5?item('plus',tr('Добавить сайт'),()=>editQuick(undefined,reopenList)):el('p',tr('На главной можно закрепить пять сайтов.')),el('p',tr('Нажми на сайт, чтобы изменить название или ссылку.'))],true,back)
}
let appVersion=document.querySelector('#updatesPage .headline h3 span')?.textContent?.trim()||'0.6.5';
function syncVersion(v){
 if(!v)return;
 appVersion=String(v).trim();
 const vb=$('versionTab');
 if(vb){const ic=vb.querySelector('svg');vb.replaceChildren(...(ic?[ic]:[]),document.createTextNode(appVersion));vb.setAttribute('aria-label',`Aggiornamenti KASE ${appVersion}`)}
 const hs=document.querySelector('#updatesPage .headline h3 span');
 if(hs)hs.textContent=appVersion;
}
syncVersion(appVersion);
let startupMode=read('startupMode',null);
if(!['new_tab','restore_session','restore_and_new_tab'].includes(startupMode))startupMode=read('restoreOn',true)?'restore_and_new_tab':'new_tab';
let restoreOn=startupMode!=='new_tab',lastNormal=0,lastSaved='',refreshHistory=null;
let searches=volatileHistory?[]:read('searches',[]);
if(!Object.hasOwn(engines,engine))engine='Google';
if(!read('v020Engine',false)){if(engine==='DuckDuckGo'){engine='Google';save('engine','Google')}save('v020Engine',true)}
if(!['moon','ice','iris','rose'].includes(tone))tone='moon';
if(!['normal','large','close'].includes(zoom))zoom='normal';
if(!['0.55','1','1.35'].includes(power))power='1';
const validLink=v=>typeof v?.title==='string'&&!!safeURL(v.url);
quick=quick.filter(v=>Array.isArray(v)&&typeof v[0]==='string'&&safeURL(v[1])).slice(0,5);
marks=marks.filter(validLink);readQueue=readQueue.filter(validLink);
sessions=sessions.filter(v=>typeof v?.name==='string'&&Array.isArray(v.entries))
 .map(v=>({name:v.name,entries:v.entries.filter(validLink).slice(0,100)})).filter(v=>v.entries.length);
const isExtURL=u=>typeof u==='string'&&/^chrome-extension:\/\/[a-z]{32}\//i.test(u);
function safeURL(u){return typeof u==='string' && /^https?:\/\//i.test(u)?toURL(u,false):''}
function cleanHistory(list){
 const entries=list.filter(validLink);
 for(const entry of entries)if(!Number.isFinite(entry.at)||Math.abs(entry.at)>8640000000000000)entry.at=0;
 return entries.sort((a,b)=>b.at-a.at)
}
visits=cleanHistory(visits);searches=cleanHistory(searches);
let snapTimer=0;
function snapshotNow(){
 clearTimeout(snapTimer);snapTimer=0;
 if(volatileHistory||!restoreOn||clearing||!current)return;
 if(!temporary(current))lastNormal=current.id;
 const regular=tabs.filter(t=>{
    if(temporary(t))return false;
    if(!t.url||t.checkedURL===t.url)return true;
    if(!safeURL(t.url))return false;
    t.checkedURL=t.url;return true
 });
 const state={active:Math.max(0,regular.findIndex(t=>t.id===lastNormal)),items:regular.map(t=>({
    url:t.url,title:t.title.slice(0,256),pinned:!!t.pinned,updates:!!t.updates
 }))};
 const raw=JSON.stringify(state);
 if(raw!==lastSaved){try{localStorage.setItem('lastSession',raw);lastSaved=raw}catch{notify(tr('Не удалось сохранить вкладки'))}}
}
function snapshot(){
 if(volatileHistory||!restoreOn||clearing||!current)return;
 clearTimeout(snapTimer);
 snapTimer=setTimeout(snapshotNow,600)
}
window.addEventListener('pagehide',snapshotNow);
window.addEventListener('beforeunload',snapshotNow);
function restoreToggle(){
 const opts={
    restore_and_new_tab:t3('Riprendi sessione + Nuova Scheda','Restore session + New Tab','Восстановить сеанс + Новая вкладка'),
    restore_session:t3('Riprendi ultima sessione','Restore last session','Восстановить последний сеанс'),
    new_tab:t3('Apri Nuova Scheda','Open New Tab','Открыть новую вкладку')
 };
 const row=select(t3('All’avvio','On startup','При запуске'),opts,volatileHistory?'new_tab':startupMode,v=>{
    startupMode=v;save('startupMode',v);
    restoreOn=v!=='new_tab';save('restoreOn',restoreOn);lastSaved='';
    if(restoreOn)snapshot();else save('lastSession',null)
 });
 if(volatileHistory){row.querySelector('select').disabled=true;return group(row,el('p',tr('Восстановление приостановлено, пока история хранится в памяти.'),'fine'))}
 return row
}
function resume(){
 const prev=startSession;startSession=null;
 if(startupMode==='new_tab'||!restoreOn||!bridge||!Array.isArray(prev?.items)){goHome(false);return}
 let selected;
 prev.items.slice(0,100).forEach((v,i)=>{
   if(!v||typeof v.url!=='string')return;
   const url=safeURL(v.url);
   if(v.url&&!url)return;
   const updates=!url&&!!v.updates;
   if(!url&&!updates)return;
   const title=url?(typeof v.title==='string'&&v.title?v.title.slice(0,256):hostname(url)):tr('Обновления');
   const t={id:++id,url,title,pinned:!!v.pinned,privateTab:false,updates,lazy:!!url,muted:false,zoom:100};
   tabs.push(t);if(i===prev.active)selected=t
 });
 if(!tabs.length||startupMode==='restore_and_new_tab'){goHome(false);return}
 current=selected||tabs[0];
 if(current.url||current.updates)skipIntro();
 showTab()
}
function submitText(input){
 clearTimeout(suggestTimer);
 const text=input.trim(),url=toURL(text);
 navigate(text);
 if(url&&logOn&&!temporary(current)&&!toURL(text,false)&&bridge&&!/^kase:/i.test(text)){
   searches=[{url,title:text,at:Date.now()},...searches.filter((s,i)=>i!==0||s.url!==url||Date.now()-s.at>3000)].slice(0,150);
   setTimeout(()=>save('searches',searches),0)
 }
}
function historyPanel(){
 let filter='all',dateKey='',period='all';
 const field=el('input');field.type='text';field.placeholder=tr('Поиск по истории');field.setAttribute('aria-label',field.placeholder);
 const side=el('aside','','historySide'),dates=el('div','','historyDates'),content=el('div','','historyMain');
 const list=el('div','','journal'),bar=el('div','','filterBar'),count=el('span','','historyCount');
 const toggle=check(tr('Запись истории'),logOn,on=>{logOn=on;save('logOn',on);refresh()});
 const dayOf=at=>new Date(at).toDateString();
 const time=new Intl.DateTimeFormat(locale(),{hour:'2-digit',minute:'2-digit'});
 const full=new Intl.DateTimeFormat(locale(),{day:'numeric',month:'long',weekday:'long',year:'numeric'});
 const month=new Intl.DateTimeFormat(locale(),{month:'long',year:'numeric'});
 const today=new Date(),yesterday=new Date();yesterday.setDate(today.getDate()-1);
 const label=d=>d===dayOf(today)?tr('Сегодня'):d===dayOf(yesterday)?tr('Вчера'):full.format(new Date(d));
 function persist(){save('visits',visits);save('searches',searches)}
 const clear=button(tr('Очистить историю'),()=>{
    const options=el('select');options.setAttribute('aria-label',tr('Период удаления'));
    for(const [key,name] of [['all',tr('За всё время')],['hour',tr('За последний час')],['today',tr('За сегодня')],['week',tr('За последние 7 дней')],...(dateKey?[[dateKey,label(dateKey)]]:[])]){
      options.add(new Option(name,key))
    }
    const erase=button(tr('Удалить всё'),()=>{
      const now=Date.now();
      const keep=v=>period==='all'?false:period==='today'?dayOf(v.at)!==dayOf(now):
        period==='hour'||period==='week'?v.at<now-(period==='hour'?3600000:604800000):dayOf(v.at)!==period;
      visits=visits.filter(keep);searches=searches.filter(keep);persist();historyPanel()
    },'action primary');
    options.onchange=()=>{period=options.value;erase.textContent=period==='all'?tr('Удалить всё'):tr('Удалить за период')};
    openPanel(tr('Очистить историю?'),el('p',tr('Удалятся все запросы и посещения за выбранный период, включая скрытые фильтрами. Вкладки и закладки останутся.')),options,erase,button(tr('Отмена'),historyPanel))
 });
 function records(){
    // Pair only the search and its corresponding result visit. Preserve later visits.
    const paired=new Set(),out=[],byURL=new Map();
    for(const v of visits){
       if(!byURL.has(v.url))byURL.set(v.url,[]);
       byURL.get(v.url).push(v)
    }
    for(const s of searches){
       const hit=byURL.get(s.url)?.find(v=>!paired.has(v)&&v.at>=s.at&&v.at-s.at<120000);
       if(hit)paired.add(hit);
       if(filter!=='sites')out.push({v:s,hit,query:true})
    }
    if(filter!=='queries')for(const v of visits)if(!paired.has(v))out.push({v});
    return out.sort((a,b)=>b.v.at-a.v.at)
 }
 function refresh(reset=false){
   const q=norm(field.value),scroll=reset?0:list.scrollTop;
   list.replaceChildren();dates.replaceChildren();
   clear.disabled=!visits.length&&!searches.length;
   for(const b of bar.children)b.setAttribute('aria-pressed',String(b.dataset.mode===filter));
   const groups=new Map();
   for(const r of records()){
      const {v,hit}=r;
      let url=v.url;try{url=decodeURIComponent(v.url)}catch{}
      if(q&&!norm([v.title,url,v.url,hit?.title].join(' ')).includes(q))continue;
      const d=dayOf(v.at);
      if(!groups.has(d))groups.set(d,[]);
      groups.get(d).push(r)
   }
   if(!groups.has(dateKey))dateKey='';
   function dateButton(d){
      const b=button(d?label(d):tr('Все даты'),()=>{dateKey=d;refresh(true)},'');
      b.setAttribute('aria-pressed',String(d===dateKey));b.title=b.textContent;return b
   }
   dates.append(dateButton(''));
   let monthBox,lastMonth='',total=0,index=0;
   for(const [d,items] of groups){
      const m=month.format(new Date(d));
      if(index++<5)dates.append(dateButton(d));
      else{
         if(m!==lastMonth){
            monthBox=el('details');monthBox.append(el('summary',m));dates.append(monthBox);lastMonth=m
         }
         if(d===dateKey)monthBox.open=true;
         monthBox.append(dateButton(d))
      }
      if(dateKey&&dateKey!==d)continue;
      const section=el('section');section.append(el('h3',label(d)));
      for(const {v,hit,query} of items){
         const host=hostname(v.url).replace(/^www\./,'');
         const brand=['youtube','github','telegram','vk'].find(k=>host===k+'.com'||host===k+'.org'||host==='web.'+k+'.org');
         const r=row(v.title||host,()=>navigate(v.url),()=>{
            visits=visits.filter(x=>x!==v&&x!==hit);searches=searches.filter(x=>x!==v);persist();refresh()
         },'',query?'search':brand||'globe');
         const link=r.firstChild;link.title=v.title+'\n'+v.url;
         link.prepend(el('time',time.format(v.at)));link.append(el('small',host));
         r.lastChild.setAttribute('aria-label',tr('Удалить ')+v.title);
         if(!query&&brand)r.classList.add('site-'+brand);
         section.append(r);total++
      }
      list.append(section)
   }
   count.textContent=tr('Найдено · ')+total;
   if(!total)list.append(el('p',q?tr('Совпадений нет. Попробуй другое слово.'):!logOn?tr('Запись истории на паузе.'):tr('Здесь появятся твои запросы и посещённые сайты.')));
   list.scrollTop=scroll
 }
 for(const [key,name] of [['all',tr('Всё')],['queries',tr('Запросы')],['sites',tr('Сайты')]]){
   const b=button(name,()=>{filter=key;refresh(true)},'');b.dataset.mode=key;bar.append(b)
 }
 field.oninput=()=>refresh(true);field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();list.querySelector('.link')?.click()}};
 refreshHistory=()=>{if(modal.open&&list.isConnected)refresh()};
 side.append(field,dates,toggle,clear);content.append(bar,count,list);
 dialog(tr('История'),[side,content]);refresh();field.focus()
}
function library(mode){
 const book=mode==='marks',switcher=mode==='tabs';
 const headline=book?tr('Закладки'):switcher?tr('Вкладки'):tr('История');
 const list=el('div','','list'),input=el('input');input.type='text';input.placeholder=book?tr('Поиск по закладкам'):switcher?tr('Поиск по вкладкам'):tr('Поиск по истории');
 function refresh(){
   list.replaceChildren();const q=input.value.trim().toLowerCase();
   const entries=book?marks:switcher?tabs:visits;
   entries.forEach((v,i)=>{
      if(!(v.title+' '+v.url).toLowerCase().includes(q))return;
      const title=v.title||v.url;
      const stamp=v.at?new Date(v.at).toLocaleString(locale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · ':'';
      const go=()=>{if(switcher){current=v;showTab()}else navigate(v.url)};
      const del=()=>{if(switcher){closeTab(v);if(modal.open)refresh();return}entries.splice(i,1);save(book?'marks':'visits',entries);refresh();render()};
      const r=row(title,go,del,stamp+(hostname(v.url)||'KASE'),switcher&&v===current?'check':book?'bookmark':'globe');r.firstChild.onauxclick=e=>{if(e.button===1&&!switcher&&safeURL(v.url)&&add(!!current.privateTab))navigate(v.url)};
      r.firstChild.title=v.url||title;list.append(r)
   });
   if(!list.children.length)list.append(el('p',q?tr('Совпадений нет.'):book?tr('Нажми на звезду в адресной строке или Ctrl+D, чтобы сохранить сайт.'):logOn?tr('Сохранённых посещений пока нет.'):tr('История KASE выключена. Движок может хранить данные сайтов отдельно.')))
 }
 input.oninput=refresh;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();list.querySelector('.link')?.click()}};
 const nodes=[input];
 if(switcher&&closed.length)nodes.push(item('reopen',tr('Вернуть закрытую вкладку'),reopen,'Ctrl+Shift+T'));
 nodes.push(list);refresh();dialog(headline,nodes,true);input.focus()
}
function favorites(){library('marks')}

function check(label,on,change){
 const l=el('label',label,'line'),c=el('input');c.type='checkbox';c.checked=on;c.onchange=()=>change(c.checked);l.append(c);return l
}
function select(label,entries,value,change){
 const field=el('label',label,'line'),s=el('select');for(const [k,v]of Object.entries(entries))s.add(new Option(v,k));
 s.value=value;s.onchange=()=>change(s.value);field.append(s);return field
}
let trayOn=read('trayOn',false);
let effects=read('effects',true),mini=read('mini',true),login=false;
const validChoice=(k,options,fallback)=>{const v=read(k,fallback);return options.includes(v)?v:fallback};
let speed=validChoice('speed',['slow','normal','fast'],'normal');
let corner=validChoice('corner',['tl','tr','bl','br'],'tr'),searchSize=validChoice('searchSize',['small','normal','large'],'normal');
let tabMode=validChoice('tabMode',['shrink','scroll'],'shrink');
let zone=read('zone','local'),zoneFormat,clockTimer,lastDate='';
function syncTabDensity(){
 const strip=$('tabs');if(!strip)return;
 if(tabMode!=='shrink'){strip.classList.remove('compactTabs','iconTabs');return}
 const bar=$('titlebar');
 let avail=bar?bar.clientWidth:innerWidth;
 if(bar){
   for(const ch of bar.children){
     if(ch===strip||ch.id==='drag'||ch.hidden)continue;
     avail-=ch.offsetWidth+7
   }
   avail-=48;
 }else{
   avail-=485;
 }
 const pinnedCount=tabs.filter(t=>t.pinned).length;
 const activeReg=current&&!current.pinned?1:0;
 const inactiveReg=Math.max(1,tabs.length-pinnedCount-activeReg);
 const rem=Math.max(0,avail-pinnedCount*40-activeReg*114);
 const avg=tabs.length<=1?220:rem/inactiveReg;
 strip.classList.toggle('compactTabs',avg<115);
 strip.classList.toggle('iconTabs',avg<60)
}
function applyTabMode(){
 document.documentElement.dataset.tabMode=tabMode;
 const btn=$('tabLayout');
 if(btn){
   btn.classList.toggle('active',tabMode==='shrink');
   btn.title=tabMode==='shrink'
     ?t3('Stile schede: Adattive · clicca per cambiare','Tab style: Adaptive · click to switch','Стиль вкладок: Адаптивные · нажмите для смены')
     :t3('Stile schede: Scorrevoli · clicca per cambiare','Tab style: Scrollable · click to switch','Стиль вкладок: Прокрутка · нажмите для смены')
 }
 syncTabDensity()
}
function applyHome(){
 Object.assign(document.documentElement.dataset,{corner,searchSize,speed,effects:effects?'on':'off'});
 applyTabMode()
}
window.addEventListener('resize',syncTabDensity);
applyHome();
function resetZone(){
 zoneFormat=null;
 if(zone!=='local')try{
   zoneFormat=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
 }catch{zone='local'}
}
resetZone();
function wallTime(now=new Date()){
 if(!zoneFormat)return now;
 const v=Object.fromEntries(zoneFormat.formatToParts(now).map(x=>[x.type,x.value]));
 return new Date(Date.UTC(+v.year,+v.month-1,+v.day,+v.hour,+v.minute))
}
function clock(){
 clearTimeout(clockTimer);
 if(!showClock||document.hidden||winOccluded||!winFocused||current?.url||current?.updates){
   if(!showClock||current?.url||current?.updates)$('clock').hidden=true;
   return
 }
 clockTimer=setTimeout(clock,60025-Date.now()%60000);
 $('clock').hidden=false;
 const now=wallTime();
 const get=part=>now[(zoneFormat?'getUTC':'get')+part]();
 $('clock').querySelector('time').textContent=String(get('Hours')).padStart(2,'0')+':'+String(get('Minutes')).padStart(2,'0');
 const dateKey=language+zone+get('FullYear')+'-'+get('Month')+'-'+get('Date');
 if(lastDate!==dateKey){
   lastDate=dateKey;
   const days=(language==='it'?'domenica lunedì martedì mercoledì giovedì venerdì sabato':language==='en'?'Sunday Monday Tuesday Wednesday Thursday Friday Saturday':'воскресенье понедельник вторник среда четверг пятница суббота').split(' ');
   const months=(language==='it'?'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre':language==='en'?'January February March April May June July August September October November December':'января февраля марта апреля мая июня июля августа сентября октября ноября декабря').split(' ');
   $('date').textContent=days[get('Day')]+', '+get('Date')+' '+months[get('Month')];
   $('clock').title=tr('Календарь')+' · '+(zone==='local'?tr('Как в Windows'):zone)
 }
}
function calendarToday(){
 const d=wallTime();return zoneFormat?new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),12):d
}
function calendar(d=calendarToday()){
 const y=d.getFullYear(),m=d.getMonth(),today=calendarToday();
 const month=el('div','','month'),bar=el('div','','line');
 const prev=button('',()=>calendar(new Date(y,m-1,1)),''),next=button('',()=>calendar(new Date(y,m+1,1)),'');
 prev.title=tr('Предыдущий месяц');next.title=tr('Следующий месяц');prev.append(icon('back'));next.append(icon('next'));
 const label=d.toLocaleDateString(locale(),{month:'long',year:'numeric'});
 bar.append(prev,el('b',label[0].toUpperCase()+label.slice(1)),next);
 for(const day of [tr('Пн'),tr('Вт'),tr('Ср'),tr('Чт'),tr('Пт'),tr('Сб'),tr('Вс')])month.append(el('b',day));
 for(let k=0;k<(new Date(y,m,1).getDay()+6)%7;k++)month.append(el('span'));
 for(let k=1;k<=new Date(y,m+1,0).getDate();k++)month.append(el('span',String(k),new Date(y,m,k).toDateString()===today.toDateString()?'today':''));
 openPanel(tr('Календарь'),bar,month,button(tr('Сегодня'),()=>calendar()))
}
let notePending=null;
function lockedNote(){
 if(notePending||!bridge){notify(tr('Чтение…'));return}
 const area=el('textarea'),state=el('p',tr('Чтение…'),'fine');
 area.maxLength=10000;area.readOnly=true;area.autocomplete='off';area.spellcheck=false;area.id='privateNote';
 const saveNote=button(tr('Зашифровать и сохранить'),()=>{
   if(notePending||area.readOnly)return;
   if(area.value.includes('\0')||area.value.length>10000){state.textContent=tr('Не удалось сохранить. Повтори попытку.');return}
   area.readOnly=true;saveNote.disabled=true;state.textContent=tr('Сохранение…');
   notePending={area,state,saveNote,write:true};send('note-save',area.value.toWellFormed())
 },'action primary');
 saveNote.disabled=true;
 dialog(tr('Защищённая заметка'),[area,state,saveNote,el('p',tr('Отдельный файл под учётной записью Windows. Сохраняй вручную. Другие программы под этой учётной записью могут прочитать запись.'),'fine')],true,notes);
 notePending={area,state,saveNote,write:false};send('note-load')
}
function noteReply(data){
 const job=notePending;
 if(!job||!(data==='note-error'||(job.write?data==='note-saved':data.startsWith('note-text\t'))))return;
 notePending=null;
 const {area,state,saveNote,write}=job;
 if(!area.isConnected||!modal.open)return;
 if(data==='note-error'&&!write){state.textContent=tr('Ошибка чтения. Файл не изменён.');return}
 if(!write)area.value=data.slice(10);
 state.textContent=!write?'':data==='note-saved'?tr('Сохранено'):tr('Не удалось сохранить. Повтори попытку.');
 area.readOnly=false;saveNote.disabled=false;area.oninput=()=>state.textContent='';area.focus()
}
modal.addEventListener('close',()=>{notePending=null;const area=$('privateNote');if(area&&!modal.open){area.value='';box.replaceChildren()}});
function notes(){
 const area=el('textarea');area.value=read('memo','');area.maxLength=10000;
 area.placeholder=tr('Запиши идею, ссылку или список дел…');area.oninput=()=>save('memo',area.value);
 dialog(tr('Заметки'),[area,el('p',tr('Текст сохраняется на этом компьютере.')),...(bridge?[button(tr('Защищённая заметка'),lockedNote)]:[])],true);area.focus()
}
function changeMotion(on){
 if(on){setFpsMode(lastActiveFps||'30',true)}
 else{setFpsMode('off',true)}
}
let zoomTimer=0;
function appearance(){
 document.documentElement.dataset.tone=tone;
 document.documentElement.dataset.zoom=zoom;
 send('overlay-tone',tone)
}
function setZoomAnimated(nextZoom){
 zoom=nextZoom;save('zoom',zoom);
 document.documentElement.classList.add('zooming');
 clearTimeout(zoomTimer);
 zoomTimer=setTimeout(()=>document.documentElement.classList.remove('zooming'),280);
 appearance()
}
const local=(ru,en)=>language==='it'&&Object.hasOwn(italiano,ru)?italiano[ru]:language==='en'?en:ru.replaceAll('KASE','KASE');
let savingMode=validChoice('savingMode',['0','1','2'],'1');
const deviceName=k=>+k===1?local('Микрофон','Microphone'):local('Камера','Camera');
let rules=read('devices',[]).filter(r=>r&&typeof r.origin==='string'&&[1,2].includes(r.kind)&&typeof r.allow==='boolean');
const prompts=new Map(),indicator=button('',devicePanel,'');
let activeOverlayPermSeq='';
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&activeOverlayPermSeq){e.preventDefault();e.stopImmediatePropagation();send('overlay-hide','perm');answerOverlayPerm(activeOverlayPermSeq,false,false)}},true);
indicator.hidden=true;indicator.id='deviceStatus';$('privacy').before(indicator);
function deviceState(){
 const allowed=tabs.filter(t=>t.media);
 indicator.hidden=!allowed.length;
 indicator.textContent='● '+local('Доступ','Access');
 indicator.title=allowed.filter(t=>t===current||(!temporary(t)&&!temporary(current))).map(t=>t.mediaOrigin+' '+[1,2].filter(k=>t.media&k).map(deviceName).join(', ')).join('\n');
}
let pendingApply=null,deviceRequest=0;
function resetOrigin(origin,apply=false){
 pendingApply=apply?{id:current.id,url:current.url,origin}:null;
 send('device-reset',++deviceRequest,origin)
}
function devicePanel(){
 const rows=[];
 const ask=local('Спрашивать','Ask'),deny=local('Запретить','Block'),allow=local('Разрешать','Always allow');
 const secure=current.url.startsWith('https://')&&!temporary(current);
 if(protection==='2')rows.push(el('strong',local('Максимальная защита блокирует камеру и микрофон.','Maximum protection blocks camera and microphone requests.')));
 if(secure){
    const origin=new URL(current.url).origin;
    rows.push(el('strong',origin,'exactOrigin'),el('p',local('Только для этого сайта. После изменения обнови страницу.','Only for this site. Reload after changing permissions.'),'fine'));
    const controls=[1,2].map(kind=>{
      const old=rules.find(r=>r.origin===origin&&r.kind===kind);
      const row=select(deviceName(kind),{ask,allow,deny},old?(old.allow?'allow':'deny'):'ask',value=>{
        rules=rules.filter(r=>r.origin!==origin||r.kind!==kind);
        if(value!=='ask')rules.push({origin,kind,allow:value==='allow'});
        save('devices',rules);resetOrigin(origin);devicePanel()
      });
      const field=row.querySelector('select');field.id='permission'+kind;field.disabled=protection==='2';return row
    });
    const apply=button(local('Применить и перезагрузить','Apply and reload'),()=>{
       if(!current.url.startsWith('https://')||new URL(current.url).origin!==origin||temporary(current)||protection==='2')return;
       apply.disabled=true;apply.textContent=local('Применяем…','Applying…');resetOrigin(origin,true)
    },'action primary');
    apply.id='applyMedia';apply.disabled=protection==='2'||blockScripts;
    rows.push(group(...controls),apply);
    if(blockScripts)rows.push(el('p',local('Для звонков и голосовых нужен JavaScript. Проверь раздел «Защита».','Voice messages and calls require JavaScript. Check Security.')));
    if(origin==='https://web.telegram.org')rows.push(el('p',local('Для голосовых разреши микрофон. Сохрани черновик перед перезагрузкой. Если запись не начнётся, проверь устройство ввода и доступ классических приложений в Windows.','Allow microphone access for voice messages. Save drafts before reloading. Check the Windows input device and desktop app permissions if recording fails.'),'fine'));
    rows.push(button(local('Сбросить доступ для ','Reset permissions for ')+origin,()=>{
      rules=rules.filter(r=>r.origin!==origin);save('devices',rules);resetOrigin(origin);devicePanel()
    }))
 }
 if(!secure)rows.push(el('p',local('Открой сайт по HTTPS в обычной вкладке, чтобы сохранить разрешение. В инкогнито доступ только разовый.','Open an HTTPS site in a regular tab to save permissions. Private grants last one request.')));
 rows.push(el('p',local('Без сохранённого решения KASE спросит разрешение. Чтобы остановить текущую запись, закрой вкладку.','Without a saved decision KASE will ask. Close the tab to stop current capture.'),'fine'),
 item('tune',local('Выбрать микрофон в Windows','Choose microphone in Windows'),()=>send('sound-input')),
 item('tune',local('Микрофон в Windows','Windows microphone settings'),()=>send('mic-settings')),
 item('tune',local('Камера в Windows','Windows camera settings'),()=>send('camera-settings')));
 for(const t of tabs)if(t.media&&(t===current||(!temporary(t)&&!temporary(current))))rows.push(el('p',t.mediaOrigin+' · '+[1,2].filter(k=>t.media&k).map(deviceName).join(', ')));
 for(const r of temporary(current)?[]:rules)rows.push(group(el('p',r.origin+' · '+deviceName(r.kind)+' · '+(r.allow?local('Разрешено','Allowed'):local('Запрещено','Blocked'))),button(local('Сбросить','Reset'),()=>{rules=rules.filter(x=>x!==r);save('devices',rules);resetOrigin(r.origin);devicePanel()})));
 if(!rules.length||temporary(current))rows.push(el('p',local('Нет сохранённых решений','No saved decisions'),'fine'));
 dialog(local('Разрешения сайтов','Site permissions'),rows,true)
}
function answerOverlayPerm(seq,ok,keep=false){
 const key=String(seq);
 const r=prompts.get(key);
 if(activeOverlayPermSeq===key)activeOverlayPermSeq='';
 if(!r||!prompts.delete(key))return;
 const priv=temporary(current);
 if(current.id!==r.tab||modal.open||protection==='2'||!current.url.startsWith('https://')||new URL(current.url).origin!==r.origin){ok=false;keep=false}
 if(keep&&!priv){rules=rules.filter(x=>x.origin!==r.origin||x.kind!==r.kind);rules.push({origin:r.origin,kind:r.kind,allow:!!ok});save('devices',rules)}
 send('media',key,ok?1:0);
 showPrompt()
}
function showPrompt(){
 if(modal.open){
   if(activeOverlayPermSeq){activeOverlayPermSeq='';send('overlay-hide','perm')}
   return
 }
 const first=prompts.entries().next().value;
 if(first&&activeOverlayPermSeq===first[0]&&current.id===first[1].tab&&!modal.open&&protection!=='2'&&current.url.startsWith('https://')&&new URL(current.url).origin===first[1].origin)return;
 if(activeOverlayPermSeq){activeOverlayPermSeq='';send('overlay-hide','perm')}
 for(const [seq,r] of prompts){
   if(current.id!==r.tab||modal.open||protection==='2'||!current.url.startsWith('https://')||new URL(current.url).origin!==r.origin){prompts.delete(seq);send('media',seq,0);continue}
   const priv=temporary(current);
   const rule=!priv&&rules.find(x=>x.origin===r.origin&&x.kind===r.kind);
   if(rule){answerOverlayPerm(seq,rule.allow,false);return}
   hideFloat();
   activeOverlayPermSeq=seq;
   send('overlay-perm',seq,r.origin,r.kind,deviceName(r.kind)+'?',priv,local('Один раз','Once'),local('Всегда разрешать','Always allow'),local('Запретить','Block'));
   return
 }
}
let isDefaultBrowser=false,lastDefaultState='';
function browserCard(){
 const card=el('div','','defaultCard');
 const status=el('p',local('Проверяем HTTP и HTTPS…','Checking HTTP and HTTPS…'));
 status.id='defaultState';status.setAttribute('role','status');
 const btn=button(t3('Imposta come predefinito','Set as default','Сделать основным'),()=>send('set-default-browser'),'action primary');
 btn.id='makeDefault';
 const controls=el('div','','defaultActions');
 controls.append(btn,button(local('Проверить','Check again'),()=>send('default-check')));
 card.append(el('strong',local('Браузер по умолчанию','Default browser')),status,controls);
 return card
}
function refreshDefault(){
 if(modal.open&&$('defaultState')){
   if(lastDefaultState)defaultResult(lastDefaultState);
   send('default-check')
 }
}
function defaultResult(state){
 lastDefaultState=state||lastDefaultState;
 isDefaultBrowser=state==='both'||state==='https';
 const status=$('defaultState');if(!status||!modal.open)return;
 const labels={
  both:t3('KASE è il tuo browser predefinito.','KASE is your default browser.','KASE установлен как браузер по умолчанию.'),
  http:local('KASE открывает HTTP. Выбери его также для HTTPS.','KASE opens HTTP. Select it for HTTPS too.'),
  https:t3('KASE è il tuo browser predefinito (HTTPS).','KASE is your default browser (HTTPS).','KASE открывает HTTPS по умолчанию.'),
  none:local('Выбери KASE для HTTP и HTTPS в настройках Windows.','Choose KASE for HTTP and HTTPS in Windows Settings.'),
  missing:local('KASE не зарегистрирован в Windows. Проверь установку браузера.','KASE is not registered in Windows. Check your installation.'),
  error:local('Открой вручную параметры Windows → Приложения → Приложения по умолчанию.','Open Windows Settings → Apps → Default apps manually.')
 };
 status.textContent=labels[state]||local('Не удалось проверить выбор. Проверь HTTP и HTTPS в Windows.','Check HTTP and HTTPS in Windows. Status unavailable.');
 const btn=$('makeDefault');
 if(btn){
   btn.textContent=isDefaultBrowser||state==='missing'?local('Открыть параметры Windows','Open Windows Settings'):t3('Imposta come predefinito','Set as default','Сделать основным');
   btn.classList.toggle('primary',!isDefaultBrowser)
 }
}

function extraSettings(){
 const sleepRow=select(
   t3('Sospensione schede (Tab Sleeping)','Tab Sleeping','Сон неактивных вкладок'),
   {
     '1':t3('Dopo 1 min','After 1 min','Через 1 мин'),
     '5':t3('Dopo 5 min','After 5 min','Через 5 мин'),
     '15':t3('Dopo 15 min','After 15 min','Через 15 мин'),
     '0':t3('Mai','Never','Никогда')
   },
   String(sleepMins),
   v=>{
     sleepMins=Number(v);
     save('sleepMins',sleepMins);
     send('config-sleep',sleepMins,sleepExceptions)
   }
 );
 sleepRow.querySelector('select').id='sleepMode';
 const discardRow=select(
   t3('Scarica schede inattive','Unload inactive tabs','Выгружать неактивные вкладки'),
   {
     '5':t3('Dopo 5 min','After 5 min','Через 5 мин'),
     '10':t3('Dopo 10 min','After 10 min','Через 10 мин'),
     '30':t3('Dopo 30 min','After 30 min','Через 30 мин'),
     '0':t3('Mai','Never','Никогда')
   },
   String(discardMins),
   v=>{
     discardMins=Number(v);
     save('discardMins',discardMins);
     send('config-discard',discardMins)
   }
 );
 discardRow.querySelector('select').id='memoryMode';
 const sleepExBox=domainListEditor(
   t3('Domini esclusi da Tab Sleeping','Domains excluded from Tab Sleeping','Исключения сна вкладок'),
   sleepExceptions,
   next=>{sleepExceptions=next;save('sleepExceptions',next);send('config-sleep',sleepMins,next)}
 );
 return [group(sleepRow,discardRow),sleepExBox,item('shield',local('Разрешения сайтов','Site permissions'),devicePanel),browserCard()]
}
function domainListEditor(title,items,onChange){
 const wrap=el('div','','set domainCard');
 wrap.append(el('strong',title));
 const row=el('div','','domainAddRow');
 const inp=el('input');inp.type='text';inp.placeholder='es. twitch.tv';
 const chips=el('div','','domainChips');
 const draw=()=>{
   chips.replaceChildren();
   if(!items.length){chips.append(el('p',t3('Nessun dominio escluso.','No excluded domains.','Нет исключённых доменов.'),'fine'));return}
   for(const d of items){
     const chip=el('span',d,'domainChip');
     const rm=button('×',()=>{items=items.filter(x=>x!==d);onChange(items);draw()});
     rm.title=t3('Rimuovi','Remove','Удалить');
     chip.append(rm);chips.append(chip)
   }
 };
 const addDomain=()=>{
   const d=normDomainClient(inp.value);
   if(!d){notify(t3('Inserisci un dominio valido','Enter a valid domain','Введите корректный домен'));return}
   if(!items.includes(d)){items=[...items,d].sort();onChange(items)}
   inp.value='';draw()
 };
 inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();addDomain()}};
 row.append(inp,button(t3('Aggiungi','Add','Добавить'),addDomain,'action'));
 draw();
 wrap.append(row,chips);
 return wrap
}
function shieldLevelSelector(onChanged){
 const bar=el('div','','shieldLevels');
 const labels=[
   [0,t3('Disattivato','Off','Выкл')],
   [1,t3('Standard','Standard','Стандарт')],
   [2,t3('Aggressivo','Aggressive','Строгий')]
 ];
 for(const [lvl,label] of labels){
   const b=button(label,()=>{
     shieldState.level=lvl;
     send('shield-set',{level:lvl});
     updateShieldButton();
     if(onChanged)onChanged()
   },shieldState.level===lvl?'active':'');
   b.dataset.level=String(lvl);
   bar.append(b)
 }
 return bar
}
function shieldPanel(){
 const host=current&&safeURL(current.url)?normDomainClient(hostname(current.url)):'';
 const excluded=host?isShieldExcluded(host):false;
 const active=shieldState.level>0&&!excluded;
 const pageCount=current&&current.id?Number(tabShieldCounts.get(current.id)||0):0;
 const hero=el('div','','shieldHero');
 const top=el('div','','shieldTop');
 top.append(
   el('span',host||t3('KASE Home','KASE Home','Главная KASE'),'shieldHost'),
   el('span',active?t3('Attivo','Active','Активен'):t3('Disattivato','Off','Отключён'),active?'shieldPill':'shieldPill off')
 );
 const stats=el('div','','shieldStats');
 const s1=el('div','','shieldStat'),n1=el('strong',String(pageCount));n1.id='shieldPageCount';
 s1.append(n1,el('small',t3('Bloccati su questa pagina','Blocked on this page','На этой странице')));
 const s2=el('div','','shieldStat'),n2=el('strong',String(shieldState.totalBlocked||0));n2.id='shieldTotalCount';
 s2.append(n2,el('small',t3('Totale bloccati','Total blocked','Всего заблокировано')));
 stats.append(s1,s2);
 hero.append(top,stats);
 const parts=[hero];
 if(host){
   const siteToggle=button(
     excluded
       ?t3('Riattiva Scudo su '+host,'Enable Shield on '+host,'Включить Shield на '+host)
       :t3('Disattiva Scudo su questo dominio','Disable Shield on this domain','Отключить Shield на этом сайте'),
     ()=>{
       send('shield-toggle-site',host,true);
       toggleShieldExceptionClient(host,excluded);
       updateShieldButton();
       shieldPanel()
     },
     excluded?'action primary':'action'
   );
   siteToggle.id='shieldSiteToggle';
   parts.push(siteToggle)
 }
 parts.push(
   el('h3',t3('Livello KASE Shield','KASE Shield level','Уровень KASE Shield')),
   shieldLevelSelector(()=>shieldPanel()),
   el('p',t3('Blocca pubblicità, tracker, popunder, redirect cross-domain e parametri traccianti prima del download.','Blocks ads, trackers, popunders, cross-domain redirects and tracking parameters before download.','Блокирует рекламу, трекеры, попандеры и редиректы до загрузки.'),'fine'),
   item('shield',t3('Scudo & Privacy (Impostazioni)','Shield & Privacy (Settings)','Shield и приватность'),()=>settings(4))
 );
 dialog('KASE Shield',parts,true)
}

function t3(it,en,ru){return language==='it'?it:language==='ru'?ru:en}
let detectedBrowsers=null,importBusy=false,pendingUpdate=null;
function openTabsLazy(entries){
 let opened=0;
 const existing=new Set(tabs.map(t=>t.url).filter(Boolean));
 for(const entry of entries){
   if(tabs.length>=100)break;
   const u=safeURL(entry.url||'');
   if(!u||existing.has(u))continue;
   if(onlyHTTPS&&u.startsWith('http:'))continue;
   existing.add(u);
   tabs.push({id:++id,url:u,title:String(entry.title||hostname(u)).slice(0,200),pinned:false,privateTab:false,updates:false,compat:false,lazy:true,muted:false,zoom:100});
   opened++
 }
 if(opened){renderTabs();snapshot()}
 return opened
}

function parseBookmarksHtml(raw){
 const doc=new DOMParser().parseFromString(raw,'text/html');
 const out=[],seen=new Set();
 for(const a of doc.querySelectorAll('a[href]')){
   const url=safeURL(a.getAttribute('href')||'');
   if(!url||seen.has(url))continue;
   seen.add(url);
   const title=(a.textContent||hostname(url)).trim().slice(0,200);
   out.push({title:title||hostname(url),url});
   if(out.length>=2000)break
 }
 return out
}

let installedExts=null;
function openExtensionPage(extId,page){
 if(!extId||!page)return;
 const url='chrome-extension://'+extId+'/'+page.replace(/^\/+/, '');
 if(!add(false))return;
 if(modal.open)modal.close();
 current.restoring=false;current.lazy=false;current.draft='';current.updates=false;
 current.url=url;current.issue=null;current.title=t3('Estensione','Extension','Расширение');current.loading=true;
 send('go',current.id,url);render(true)
}
function extensionsPanel(){
 hideFloat();
 const listBox=el('div','','list');listBox.id='extList';
 const rows=[
   el('p',t3(
     'Gestisci le estensioni Chromium (MV3) importate in KASE. Ad-blocker e script sulle pagine lavorano automaticamente.',
     'Manage Chromium (MV3) extensions imported into KASE. Ad-blockers and page scripts run automatically.',
     'Управляйте расширениями Chromium (MV3), импортированными в KASE. Блокировщики рекламы и скрипты работают автоматически.'
   )),
   button(t3('Importa estensioni da altri browser','Import extensions from other browsers','Импорт расширений из браузеров'),()=>importPanel(true),'action primary'),
   listBox
 ];
 dialog(t3('Estensioni','Extensions','Расширения'),rows,true);
 paintInstalledExts();
 send('ext-list')
}
function paintInstalledExts(){
 const boxEl=$('extList');if(!boxEl)return;
 boxEl.replaceChildren();
 if(installedExts===null){
   boxEl.append(el('p',t3('Lettura estensioni…','Loading extensions…','Загрузка расширений…'),'fine'));
   return
 }
 if(!installedExts.length){
   boxEl.append(el('p',t3('Nessuna estensione installata. Clicca «Importa estensioni da altri browser» per scegliere quali portare dai browser rilevati su questo PC.','No extensions installed yet. Click «Import extensions from other browsers» to pick extensions from the browsers detected on this PC.','Расширений пока нет. Нажмите «Импорт расширений» выше.'),'fine'));
   return
 }
 for(const ext of installedExts){
   const card=el('div','','extItem');
   const top=el('div','','extTop');
   top.append(el('strong',ext.name));
   const toggle=el('input');toggle.type='checkbox';toggle.checked=!!ext.enabled;
   toggle.onchange=()=>send('ext-toggle',ext.id,toggle.checked);
   top.append(toggle);
   const meta=el('div',`v${ext.version||'?'} · MV${ext.mv||3}`+(ext.isVpn?' · '+t3('VPN (supporto limitato in WebView2)','VPN (limited in WebView2)','VPN (ограничено в WebView2)'):''),'extMeta');
   const acts=el('div','','extActions');
   if(ext.enabled&&ext.page){
     acts.append(button(t3('Apri pannello / opzioni','Open popup / options','Открыть панель / настройки'),()=>openExtensionPage(ext.id,ext.page),'action'))
   }
   acts.append(button(t3('Rimuovi','Remove','Удалить'),()=>send('ext-remove',ext.id),'action'));
   card.append(top,meta,acts);
   boxEl.append(card)
 }
}
function mergeImportedData(msg){
 importBusy=false;
 if(!msg.ok){
   openPanel(t3('Importazione non riuscita','Import failed','Ошибка импорта'),
     el('p',msg.error||t3('Impossibile leggere i dati dal browser selezionato.','Could not read data from the selected browser.','Не удалось прочитать данные браузера.')),
     button(t3('Indietro','Back','Назад'),()=>importPanel(importOnlyExts,lastImportBack)));
   return
 }
 let addedBm=0,addedHist=0;
 const bmSeen=new Set(marks.map(m=>m.url));
 for(const b of (msg.bookmarks||[])){
   const url=safeURL(b.url||'');if(!url||bmSeen.has(url))continue;
   bmSeen.add(url);marks.unshift({title:String(b.title||hostname(url)).slice(0,200),url});addedBm++
 }
 if(addedBm)save('marks',marks);

 const histSeen=new Set(visits.map(v=>v.url));
 for(const h of (msg.history||[])){
   const url=safeURL(h.url||'');if(!url||histSeen.has(url))continue;
   histSeen.add(url);
   const at=Number.isFinite(h.at)&&h.at>0?h.at:Date.now();
   visits.push({title:String(h.title||hostname(url)).slice(0,200),url,at});addedHist++
 }
 if(addedHist){
   visits=visits.sort((a,b)=>b.at-a.at).slice(0,500);
   save('visits',visits)
 }

 const tabEntries=[];
 const tabSeen=new Set();
 for(const t of (msg.tabs||[])){
   const url=safeURL(t.url||'');if(!url||tabSeen.has(url))continue;
   tabSeen.add(url);tabEntries.push({title:String(t.title||hostname(url)).slice(0,200),url})
 }
 if(tabEntries.length){
   const gName=t3('Schede ','Tabs from ','Вкладки ')+(msg.browser||'Browser');
   sessions=sessions.filter(s=>s.name!==gName);
   sessions.unshift({name:gName,entries:tabEntries.slice(0,100)});
   save('tabSets',sessions)
 }

 render();
 const extCount=Array.isArray(msg.extensions)?msg.extensions.length:0;
 const summary=t3(
   `Importati da ${msg.browser||'browser'}: ${addedBm} preferiti, ${addedHist} cronologia, ${tabEntries.length} schede`+(extCount?`, ${extCount} estensioni (${msg.extensions.join(', ')})`:'')+'.',
   `Imported from ${msg.browser||'browser'}: ${addedBm} bookmarks, ${addedHist} history, ${tabEntries.length} tabs`+(extCount?`, ${extCount} extensions (${msg.extensions.join(', ')})`:'')+'.',
   `Импорт из ${msg.browser||'браузера'}: закладок ${addedBm}, истории ${addedHist}, вкладок ${tabEntries.length}`+(extCount?`, расширений ${extCount}`:'')+'.'
 );
 if(!modal.open){notify(summary);return}
 const nodes=[el('p',summary)];
 if(msg.note)nodes.push(el('p',msg.note,'fine'));
 if(tabEntries.length){
   const countAvail=Math.min(tabEntries.length,Math.max(0,100-tabs.length));
   const openBtn=button(t3(`Apri subito le schede (${countAvail})`,`Open tabs now (${countAvail})`,`Открыть вкладки (${countAvail})`),()=>{
     modal.close();
     const opened=openTabsLazy(tabEntries);
     if(opened)notify(t3(`Aggiunte ${opened} schede (caricamento al clic)`,`Added ${opened} tabs (loaded on click)`,`Добавлено вкладок: ${opened}`))
   },'action primary');
   nodes.push(openBtn)
 }
 nodes.push(button(t3('Chiudi','Close','Закрыть'),()=>modal.close()));
 openPanel(t3('Importazione completata','Import complete','Импорт завершён'),...nodes)
}

let importOnlyExts=false,lastImportBack=null;
function importPanel(onlyExts=false,back=null){
 importOnlyExts=onlyExts===true;
 lastImportBack=typeof back==='function'?back:(importOnlyExts?extensionsPanel:null);
 hideFloat();
 const rows=[];
 let bmOpt=null,histOpt=null,tabsOpt=null,extOpt=null;
 if(importOnlyExts){
   rows.push(
     el('p',t3(
       'Scegli le singole estensioni Chromium (MV3) dai browser rilevati su questo PC.',
       'Choose individual Chromium (MV3) extensions from the browsers detected on this PC.',
       'Выберите отдельные расширения Chromium (MV3) из браузеров, найденных на этом ПК.'
     ))
   )
 }else{
   rows.push(
     el('p',t3(
       'Trasferisci preferiti, cronologia e schede aperte dai browser locali rilevati su questo PC, oppure da un file HTML standard. Funziona in sicurezza anche con i browser aperti.',
       'Transfer bookmarks, history and open tabs from local browsers detected on this PC, or from a standard HTML file. Works safely even while browsers are open.',
       'Перенесите закладки, историю и открытые вкладки из локальных браузеров, найденных на этом ПК, или из HTML-файла. Работает безопасно даже при открытых браузерах.'
     )),
     el('p',t3(
       'Per sicurezza KASE non legge mai cookie o password cifrate di altri browser: dovrai accedere ai tuoi account Google una sola volta in KASE.',
       'For security, KASE never reads encrypted cookies or passwords from other browsers: sign in to your Google accounts once in KASE.',
       'Для безопасности KASE не читает зашифрованные cookie и пароли других браузеров: войдите в аккаунты Google один раз в KASE.'
     ),'fine')
   );
   bmOpt=check(t3('Preferiti','Bookmarks','Закладки'),true,()=>{});
   histOpt=check(t3('Cronologia','History','История'),true,()=>{});
   tabsOpt=check(t3('Schede aperte (come gruppo di schede)','Open tabs (saved as tab group)','Открытые вкладки (набор вкладок)'),true,()=>{});
   extOpt=check(t3('Estensioni (MV3)','Extensions (MV3)','Расширения (MV3)'),true,()=>{});
   rows.push(group(bmOpt,histOpt,tabsOpt,extOpt))
 }

 const listBox=el('div','','list');
 listBox.id='importList';
 rows.push(listBox);

 if(!importOnlyExts){
   const htmlInput=el('input');htmlInput.type='file';htmlInput.accept='.html,.htm';htmlInput.hidden=true;
   htmlInput.onchange=async()=>{
     const file=htmlInput.files?.[0];if(!file)return;
     try{
       const items=parseBookmarksHtml(await file.text());
       const seen=new Set(marks.map(m=>m.url));let added=0;
       for(const it of items){if(!seen.has(it.url)){seen.add(it.url);marks.unshift(it);added++}}
       if(added)save('marks',marks);
       render();
       notify(t3(`Importati ${added} preferiti dal file HTML`,`Imported ${added} bookmarks from HTML`,`Импортировано закладок из HTML: ${added}`))
     }catch{notify(t3('File HTML non valido','Invalid HTML file','Некорректный HTML-файл'))}
     htmlInput.value=''
   };
   const fileRow=el('div','','importRow');
   fileRow.append(
     button(t3('Importa file HTML','Import HTML file','Импорт HTML'),()=>htmlInput.click(),'action'),
     button(t3('Esporta preferiti (.html)','Export bookmarks (.html)','Экспорт закладок (.html)'),()=>{
       if(!marks.length){notify(t3('Nessun preferito da esportare','No bookmarks to export','Нет закладок для экспорта'));return}
       send('export-bookmarks',marks.map(m=>({title:m.title,url:m.url})))
     },'action')
   );
   rows.push(el('h3',t3('File standard (qualsiasi browser)','Standard file (any browser)','Стандартный файл (любой браузер)')),fileRow,htmlInput)
 }

 dialog(
   importOnlyExts?t3('Importa estensioni','Import extensions','Импорт расширений'):t3('Importa da altri browser','Import from other browsers','Импорт из других браузеров'),
   rows,true,lastImportBack
 );
 paintDetectedBrowsers(bmOpt?.querySelector('input'),histOpt?.querySelector('input'),tabsOpt?.querySelector('input'),extOpt?.querySelector('input'));
 send('import-detect')
}

function paintDetectedBrowsers(bmBox,histBox,tabsBox,extBox){
 const boxEl=$('importList');if(!boxEl)return;
 boxEl.replaceChildren();
 if(detectedBrowsers===null){
   boxEl.append(el('p',t3('Ricerca browser installati…','Scanning installed browsers…','Поиск установленных браузеров…'),'fine'));
   return
 }
 const listToShow=importOnlyExts?detectedBrowsers.filter(b=>Array.isArray(b.extensions)&&b.extensions.length):detectedBrowsers;
 if(!listToShow.length){
   boxEl.append(el('p',importOnlyExts
     ?t3('Nessuna estensione trovata nei browser installati.','No extensions found in installed browsers.','Расширения в других браузерах не найдены.')
     :t3('Nessun profilo rilevato automaticamente. Usa «Importa file HTML» qui sotto.','No profiles auto-detected. Use «Import HTML file» below.','Профили не найдены. Используйте «Импорт HTML» ниже.'),'fine'));
   return
 }
 for(const b of listToShow){
   const card=el('div','','importCard');
   const head=el('div','','importHead');
   head.append(el('strong',b.name));
   const badges=el('div','','importBadges');
   if(b.profile&&!String(b.name||'').toLowerCase().includes(String(b.profile).toLowerCase()))badges.append(el('span',String(b.profile)));
   if(b.family==='firefox'&&!String(b.name||'').toLowerCase().includes('firefox'))badges.append(el('span','Firefox'));
   if(!importOnlyExts&&b.bookmarks)badges.append(el('span',t3('Preferiti','Bookmarks','Закладки')));
   if(!importOnlyExts&&b.history)badges.append(el('span',t3('Cronologia','History','История')));
   if(!importOnlyExts&&b.tabs)badges.append(el('span',t3('Schede','Tabs','Вкладки')));
   const exts=Array.isArray(b.extensions)?b.extensions:[];
   if(exts.length)badges.append(el('span',`${exts.length} `+t3('estensioni','extensions','расшир.')));
   head.append(badges);
   card.append(head);

   const extChecks=[];
   if(exts.length){
     const det=el('details','','extDetails');
     det.open=importOnlyExts||b===listToShow[0];
     det.append(el('summary',t3(`Scegli estensioni da importare (${exts.length})`,`Choose extensions to import (${exts.length})`,`Выбрать расширения (${exts.length})`)));
     const cl=el('div','','extChecklist');
     for(const e of exts){
       const lbl=el('label','','line');
       const titleWrap=el('span',e.name);
       if(e.isVpn)titleWrap.append(el('small',t3('(VPN: limitata in WebView2)','(VPN: limited in WebView2)','(VPN: ограничено)')));
       const cb=el('input');cb.type='checkbox';cb.checked=!e.isVpn;cb.dataset.extId=e.id;
       lbl.append(titleWrap,cb);cl.append(lbl);extChecks.push(cb)
     }
     det.append(cl);card.append(det)
   }

   const go=button(importOnlyExts
     ?t3(`Importa estensioni da ${b.name}`,`Import extensions from ${b.name}`,`Импорт расширений из ${b.name}`)
     :t3(`Importa da ${b.name}`,`Import from ${b.name}`,`Импорт из ${b.name}`),()=>{
     if(importBusy)return;
     const wantBm=importOnlyExts?false:(bmBox?bmBox.checked:true);
     const wantHist=importOnlyExts?false:(histBox?histBox.checked:true);
     const wantTabs=importOnlyExts?false:(tabsBox?tabsBox.checked:true);
     const wantExt=importOnlyExts?true:(extBox?extBox.checked:true);
     const selectedExts=wantExt?extChecks.filter(c=>c.checked).map(c=>c.dataset.extId):[];
     if(!wantBm&&!wantHist&&!wantTabs&&!selectedExts.length){notify(t3('Seleziona almeno un elemento','Select at least one item','Выберите хотя бы один пункт'));return}
     importBusy=true;go.disabled=true;go.textContent=t3('Importazione in corso…','Importing…','Импорт…');
     send('import-run',b.id,wantBm,wantHist,wantTabs,selectedExts)
   },'action primary');
   if(importBusy){go.disabled=true;go.textContent=t3('Importazione in corso…','Importing…','Импорт…')}
   card.append(go);
   boxEl.append(card)
 }
}

let autoUpdateSilent=false;
function handleUpdateInfo(msg){
 const silent=autoUpdateSilent;autoUpdateSilent=false;
 const st=$('updateStatus'),checkBtn=$('checkUpdate'),instBtn=$('installUpdate'),vBtn=$('versionTab'),hBadge=$('homeUpdateBadge');
 if(checkBtn)checkBtn.disabled=false;
 pendingUpdate=null;
 if(instBtn)instBtn.hidden=true;
 if(vBtn)vBtn.classList.remove('hasUpdate');
 if(hBadge)hBadge.hidden=true;
 if(!st)return;
 if(msg.status==='up-to-date'){
   st.textContent=t3(
     `KASE ${msg.current||appVersion} è già aggiornato all'ultima versione.`,
     `KASE ${msg.current||appVersion} is already up to date.`,
     `KASE ${msg.current||appVersion} — установлена последняя версия.`
   );
   return
 }
 if(msg.status==='available'){
   pendingUpdate={url:msg.url||'',sha256:msg.sha256||'',version:msg.version||''};
   if(vBtn){
     vBtn.classList.add('hasUpdate');
     vBtn.title=t3(`Aggiornamento KASE ${msg.version} disponibile`,`KASE ${msg.version} update available`,`Доступно обновление KASE ${msg.version}`)
   }
   if(hBadge){
     hBadge.textContent=t3(`Aggiorna ${msg.version}`,`Update ${msg.version}`,`Обновить ${msg.version}`);
     hBadge.title=t3(`Disponibile KASE ${msg.version}`,`KASE ${msg.version} available`,`Доступен KASE ${msg.version}`);
     hBadge.hidden=false
   }
   st.textContent=t3(
     `È disponibile la versione ${msg.version}.`,
     `Version ${msg.version} is available.`,
     `Доступна версия ${msg.version}.`
   );
   if(instBtn&&pendingUpdate.url){instBtn.hidden=false;instBtn.disabled=false}
   return
 }
 if(!silent)st.textContent=msg.message||t3('Controllo aggiornamenti non riuscito.','Update check failed.','Не удалось проверить обновления.')
}

function settings(section=0){
 if(!Number.isInteger(section))section=0;
 const color=el('div',tr('Акцент'),'line'),chips=el('div','','chips');
 for(const [k,label]of Object.entries({moon:tr('Луна'),ice:tr('Лёд'),iris:tr('Ирис'),rose:tr('Роза')})){
    const c=button('',()=>{tone=k;save('tone',k);appearance();for(const n of chips.children)n.classList.toggle('chosen',n===c)},k===tone?'chosen':'');
    c.title=label;chips.append(c)
 }
 color.append(chips);
 const languageRow=select(tr('Язык интерфейса'),{it:'Italiano',en:'English',ru:'Русский'},language,changeLanguage);
 languageRow.querySelector('select').id='language';
 const loginRow=check(t3('Avvia KASE all\'avvio di Windows','Launch KASE on Windows startup','Запускать KASE при старте Windows'),login,v=>{loginBox.disabled=true;send('autostart-set',v)});
 const loginBox=loginRow.querySelector('input');loginBox.id='loginToggle';loginBox.disabled=!bridge;
 const zones={local:tr('Как в Windows'),UTC:'UTC','Europe/Moscow':tr('Москва')};
 for(const z of Intl.supportedValuesOf?.('timeZone')||['Europe/London','Europe/Warsaw','America/New_York','Asia/Tokyo'])zones[z]??=z.replaceAll('_',' ');
 if(zone!=='local')zones[zone]??=zone;
 const rows=[
    group(select(tr('Угол экрана'),{tr:tr('Сверху справа'),tl:tr('Сверху слева'),br:tr('Снизу справа'),bl:tr('Снизу слева')},corner,v=>{corner=v;save('corner',v);applyHome()}),
    select(tr('Часовой пояс'),zones,zone,v=>{zone=v;resetZone();save('zone',zone);clock()}),
    select(tr('Размер поиска'),{small:tr('Компактный'),normal:tr('Обычный'),large:tr('Крупный')},searchSize,v=>{searchSize=v;save('searchSize',v);applyHome()})),
    group(color,select(tr('Масштаб портрета'),{normal:tr('Обычный'),large:tr('Крупнее'),close:tr('Крупный план')},zoom,setZoomAnimated),
     check(tr('Часы и дата'),showClock,on=>{showClock=on;save('clock',on);clock()})),
    group(check(tr('Анимации интерфейса'),effects,v=>{effects=v;save('effects',v);applyHome()}),select(tr('Скорость анимаций'),{slow:tr('Медленно'),normal:tr('Обычно'),fast:tr('Быстро')},speed,v=>{speed=v;save('speed',v);applyHome()}),check(tr('Движение волос'),motion&&hairOn,v=>{hairOn=v;save('hairOn',v);if(v)changeMotion(true);else updateMotion();settings(section)}),check(tr('Моргание'),blink&&motion,v=>{changeBlink(v);settings(section)}),check(tr('Звездопад'),shower&&motion,v=>{changeShower(v);settings(section)}),check(tr('Пропускать заставку'),!$('showIntro').checked,skip=>setIntro(!skip)),select(tr('Сила ветра'),{'0.55':tr('Лёгкая'),'1':tr('Обычная'),'1.35':tr('Выразительная')},power,v=>{power=v;save('wind',v);updateMotion()})),
    group(restoreToggle(),select(tr('Поиск'),Object.fromEntries(Object.keys(engines).map(n=>[n,tr(n)])),engine,v=>{engine=v;save('engine',engine);engineState()})),
    item('layers',tr('Быстрый доступ'),()=>shortcutList(()=>settings(1)),quick.length+tr(' из 5')),
    item('command',tr('Быстрые команды'),()=>commands(false),'Ctrl+K')
 ];
 const [clockRows,theme,motionRows,home,shortcuts,cmd]=rows;
 const [effectsRow,speedRow,hairRow,blinkRow,starsRow,introRow,windRow]=[...motionRows.children];
 const hairInp=hairRow.querySelector('input');if(hairInp)hairInp.id='hairToggle';
 const blinkInp=blinkRow.querySelector('input');if(blinkInp)blinkInp.id='blinkToggle';
 const starsInp=starsRow.querySelector('input');if(starsInp)starsInp.id='starsToggle';
 const [restore,engineRow]=[...home.children];
 const [accent,zoomRow,timeRow]=[...theme.children];
 const heading=txt=>el('h3',tr(txt));
 const preview=el('div','','stylePreview');
 preview.setAttribute('aria-hidden','true');
 const logo=el('img');logo.src='word.svg';logo.alt='';
 const field=el('div');field.append(icon('search'),el('span'),el('b','→'));
 preview.append(logo,field);
 const [memory,sleepExBox,devices,defaults]=extraSettings();
 const titles=['Общие','Главная','Вид','Анимации'].map(tr).concat([t3('Scudo & Privacy','Shield & Privacy','Щит и приватность'),local('Разрешения','Permissions'),local('Система','System'),tr('Обновления')]);
 const shieldCounter=el('div','','shieldStats');
 const shTot=el('div','','shieldStat'),shTotNum=el('strong',String(shieldState.totalBlocked||0));shTotNum.id='shieldTotalCount';
 shTot.append(shTotNum,el('small',t3('Elementi bloccati in totale','Total blocked elements','Всего заблокировано')));
 const shLvl=el('div','','shieldStat');
 shLvl.append(el('strong',[t3('Off','Off','Выкл'),t3('Standard','Standard','Стандарт'),t3('Aggressivo','Aggressive','Строгий')][shieldState.level]||'Standard'),el('small',t3('Modalità KASE Shield','KASE Shield mode','Режим KASE Shield')));
 shieldCounter.append(shTot,shLvl);
 const shieldControls=group(
   check(t3('Blocca cookie di terze parti','Block third-party cookies','Блокировать сторонние cookie'),shieldState.block3pCookies,v=>{shieldState.block3pCookies=v;send('shield-set',{block3pCookies:v})}),
   check(t3('Nascondi banner cookie','Hide cookie banners','Скрывать баннеры cookie'),shieldState.hideCookieBanners,v=>{shieldState.hideCookieBanners=v;send('shield-set',{hideCookieBanners:v})}),
   check(t3('Rimuovi parametri traccianti URL','Strip URL tracking parameters','Очищать параметры слежки в URL'),shieldState.stripTrackingParams,v=>{shieldState.stripTrackingParams=v;send('shield-set',{stripTrackingParams:v})}),
   check(t3('Anti-fingerprinting conservativo','Conservative anti-fingerprinting','Защита от фингерпринтинга'),shieldState.antiFingerprint,v=>{shieldState.antiFingerprint=v;send('shield-set',{antiFingerprint:v})})
 );
 const shieldExBox=domainListEditor(
   t3('Domini esclusi da KASE Shield','Domains excluded from KASE Shield','Исключения KASE Shield'),
   [...(shieldState.exceptions||[])],
   next=>{shieldState.exceptions=next;send('shield-set',{exceptions:next});updateShieldButton()}
 );
 const httpsRow=check(tr('Только HTTPS'),onlyHTTPS,on=>{onlyHTTPS=on;save('onlyHTTPS',on);send(on?'https-on':'https-off')});
 const memHistRow=check(tr('История только в памяти'),volatileHistory,on=>{
   if(!on){
     try{localStorage.setItem('volatileHistory','false')}catch{memHistRow.querySelector('input').checked=true;notify(tr('Не удалось сохранить изменения'));return}
     visits=[];searches=[];closed=[];volatileHistory=false;lastSaved='';snapshot();return
   }
   memHistRow.querySelector('input').checked=false;
   dialog(tr('Удалить сохранённую историю?'),[el('p',tr('Удалить посещения, запросы и сохранённую сессию? Вкладки останутся открытыми. Пока режим включён, KASE не записывает их адреса для восстановления. Данные сайтов сохраняются отдельно.')),
   button(tr('Удалить и включить'),()=>{
     try{localStorage.setItem('volatileHistory','true')}catch{notify(tr('Не удалось сохранить изменения'));return}
     try{for(const key of ['lastSession','visits','searches'])localStorage.removeItem(key)}
     catch{notify(tr('Не удалось очистить сохранённую сессию'))}
     volatileHistory=true;lastSaved='';visits=[];searches=[];closed=[];settings(4)
   },'action primary'),button(tr('Отмена'),()=>settings(4))],false,()=>settings(4))
 });
 memHistRow.querySelector('input').id='volatileHistory';
 const privacyControls=group(
   httpsRow,
   check(tr('Блокировать JavaScript на сайтах'),blockScripts,on=>{blockScripts=on;save('blockScripts',on);send(on?'scripts-block':'scripts-allow')}),
   check(tr('Подсказки из локальных данных'),hints,on=>{hints=on;save('hints',on);hideFloat()}),
   check(tr('Помнить закрытые вкладки'),undo,on=>{undo=on;save('undo',on);if(!on)closed=[]}),
   memHistRow
 );
 const clearDataBtn=button(tr('Очистить данные сайтов'),()=>{
   const confirm=button(tr('Очистить'),()=>{
     clearing=true;confirm.disabled=true;cancel.disabled=true;confirm.textContent=tr('Очистка…');
     preservedBeforeClear={};
     try{
       for(let i=0;i<localStorage.length;i++){
         const k=localStorage.key(i);
         if(k&&!['visits','searches','lastSession','devices'].includes(k))preservedBeforeClear[k]=localStorage.getItem(k);
       }
     }catch{preservedBeforeClear=null}
     send('clear')
   },'action primary');
   const cancel=button(tr('Отмена'),()=>settings(4));
   openPanel(tr('Очистить данные?'),el('p',tr('Вкладки сайтов закроются. Удалятся файлы cookie, кэш, история и сохранённые сеансы сайтов. Закладки, наборы, список чтения, заметки и настройки останутся.')),confirm,cancel)
 });
 clearDataBtn.id='wipe';clearDataBtn.disabled=!bridge;
 const startIncognitoBtn=button(tr('Режим инкогнито'),()=>key('private'),'action');
 startIncognitoBtn.prepend(icon('mask'));
 const note=(ru,en)=>el('p',local(ru,en),'fine');
 const reset=idx=>{
   const b=button(local('Сбросить раздел','Reset section'),()=>{
     b.textContent=local('Подтвердить сброс','Confirm reset');
     b.onclick=()=>{
       if(idx===1){corner='tr';searchSize='normal';zone='local';showClock=true;engine='Google';save('engine',engine);engineState();save('corner',corner);save('searchSize',searchSize);save('zone',zone);save('clock',true);resetZone();clock()}
       if(idx===2){tone='moon';zoom='normal';save('tone',tone);save('zoom',zoom);appearance();if(hasCustomBg)send('custom-bg-reset')}
       if(idx===3){speed='normal';effects=hairOn=blink=true;shower=!matchMedia('(prefers-reduced-motion: reduce)').matches;power='1';for(const [k,v] of Object.entries({speed,effects,hairOn,blink,shower,wind:power}))save(k,v);changeMotion(true)}
       applyHome();settings(idx)
     }
   },'action resetCategory');return b
 };
 const customBgRow=el('div','','line customBgRow');
 const customBgBtns=el('div','','customBgBtns');
 const pickBgBtn=button(tr('Выбрать изображение…'),pickCustomBg,'action');
 const resetBgBtn=button(tr('Сбросить по умолчанию'),()=>send('custom-bg-reset'),'action');
 resetBgBtn.id='customBgReset';resetBgBtn.disabled=!hasCustomBg;resetBgBtn.hidden=!hasCustomBg;
 customBgBtns.append(pickBgBtn,resetBgBtn);
 customBgRow.append(el('span',tr('Изображение новой вкладки')),customBgBtns);
 const outfitRow=el('div','','outfitSection'+(hasCustomBg?' disabled':''));
 outfitRow.id='lunaOutfitGrid';
 outfitRow.append(el('span','Outfit','outfitLabel'));
 const outfitCards=el('div','','outfitGrid');
 for(const [key,label] of [['default','Default'],['lace','Lace'],['choker','Choker'],['techwear','Techwear']]){
   const card=button('',()=>applyLunaOutfit(key),'outfitCard'+(lunaOutfit===key?' active':''));
   card.dataset.outfit=key;
   card.setAttribute('aria-pressed',String(lunaOutfit===key));
   card.disabled=hasCustomBg;
   const thumb=el('img');thumb.src=LUNA_OUTFITS[key];thumb.alt=label;thumb.loading='lazy';thumb.decoding='async';
   card.append(thumb,el('span',label));
   outfitCards.append(card)
 }
 outfitRow.append(outfitCards);
 const importBtn=item('download',t3('Importa da altri browser','Import from other browsers','Импорт из других браузеров'),()=>importPanel(false,()=>settings(0)),t3('Rilevamento automatico','Auto-detect','Автопоиск'));
 const backupCard=el('div','','backupCard');
 backupCard.append(
   el('strong',t3('Backup e ripristino configurazione','Backup & restore configuration','Резервное копирование настроек')),
   el('p',t3('Include preferiti, whitelist KASE Shield, outfit di Luna e preferenze principali.','Includes bookmarks, KASE Shield whitelist, Luna outfit and main preferences.','Включает закладки, исключения Shield, образ и основные настройки.'),'fine')
 );
 const backupRow=el('div','','backupRow');
 backupRow.append(
   button(t3('Esporta JSON','Export JSON','Экспорт JSON'),exportConfigJson,'action'),
   button(t3('Importa JSON','Import JSON','Импорт JSON'),importConfigJsonFile,'action')
 );
 const importHtmlBtn=button(t3('Importa preferiti (bookmarks.html)','Import bookmarks (bookmarks.html)','Импорт закладок (bookmarks.html)'),importBookmarksHtmlFile,'action');
 backupCard.append(backupRow,importHtmlBtn);
 const panels=[
  [defaults,importBtn,backupCard,group(languageRow),heading('Запуск'),group(restore,loginRow,introRow)],
  [heading('Поиск и часы'),group(engineRow,clockRows.children[2],timeRow,clockRows.children[0],clockRows.children[1]),shortcuts,cmd,reset(1)],
  [preview,group(accent,zoomRow,customBgRow,outfitRow,select(t3('Barra delle schede','Tab bar style','Панель вкладок'),{shrink:t3('Adattive','Adaptive','Адаптивные'),scroll:t3('Scorrevoli','Scrollable','Прокрутка')},tabMode,v=>{tabMode=v;save('tabMode',v);applyTabMode()})),reset(2)],
  [heading('Интерфейс'),group(effectsRow,speedRow),heading('Портрет и фон'),group(fpsControl(),hairRow,windRow,blinkRow,starsRow),reset(3)],
  [shieldCounter,el('h3',t3('Livello KASE Shield','KASE Shield level','Уровень KASE Shield')),shieldLevelSelector(()=>settings(4)),shieldControls,shieldExBox,el('h3',t3('Privacy e dati','Privacy & data','Приватность и данные')),privacyControls,startIncognitoBtn,clearDataBtn],
  [devices,item('tune',local('Выбрать микрофон в Windows','Choose microphone in Windows'),()=>send('sound-input')),note('В разделе «Ввод» выбери устройство записи. Это общий выбор Windows. Вкладку с голосовым чатом затем обнови.','Select the system input device in Sound, then reload your voice chat tab.')],
  [memory,sleepExBox,note('Неактивные вкладки могут приостанавливаться. Звук, мини-плеер и выданный доступ к устройствам исключаются.','Inactive tabs may sleep. Audio, mini-player and device grants are excluded.')]
 ];
 const nav=el('div','','settingsNav'),sheet=el('div','','settingsPage'),query=el('input','','settingsSearch');
 query.type='search';query.placeholder=local('Найти настройку','Find a setting');query.setAttribute('aria-label',query.placeholder);
 const glyph=['tune','home','spark','play','shield','lock','command','recent'];
 const keys=titles.map((t,i)=>i<panels.length?[t,...panels[i].map(n=>n.textContent),['startup avvio lingua predefinito browser запуск язык основной по умолчанию default browser HTTP HTTPS','orologio ora ricerca fuso часы время поиск','colore tema zoom ritratto цвет тема','capelli vento battito meteore velocità волос','cookies privacy sicurezza javascript https приватность','fotocamera microfono audio permessi камера звук microphone camera','memoria ram risparmio память оперативка'][i]].join(' ').toLowerCase():(t+' versione aggiornamenti версия version').toLowerCase());
 function choose(i){
   if(i===7){showUpdates();return}
   section=i;sheet.replaceChildren(el('strong',titles[i],'categoryTitle'),...panels[i]);
   if(i===0&&bridge){refreshDefault()}
   [...nav.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
   sheet.scrollTop=0;syncPanel()
 }
 titles.forEach((title,i)=>{
   const b=button(title,()=>choose(i),'choice');b.prepend(icon(glyph[i]));b.id='section'+i;nav.append(b)
 });
 query.oninput=()=>{
    const q=query.value.trim().toLowerCase();let first=-1;
    [...nav.children].forEach((b,i)=>{b.hidden=!keys[i].includes(q);if(!b.hidden&&first<0)first=i});
    if(first>=0&&first<panels.length)choose(q?first:section);
    else if(first===7){
      [...nav.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(j===7)));
      sheet.replaceChildren(
        el('strong',titles[7],'categoryTitle'),
        item('spark',t3('Aggiornamenti · KASE '+appVersion,'Updates · KASE '+appVersion,'Обновления · KASE '+appVersion),showUpdates,appVersion)
      );
      sheet.scrollTop=0;syncPanel()
    }else sheet.replaceChildren(note('Ничего не найдено','No results'))
 };
 dialog(tr('Настроить'),[query,nav,sheet],true);choose(section>=0&&section<panels.length?section:0)

}
function importBookmarksHtmlFile(){
 const inp=document.createElement('input');
 inp.type='file';inp.accept='.html,.htm,text/html';
 inp.onchange=async()=>{
   const file=inp.files?.[0];if(!file)return;
   try{
     const text=await file.text();
     const doc=new DOMParser().parseFromString(text,'text/html');
     const links=[...doc.querySelectorAll('a[href]')];
     const seen=new Set(marks.map(m=>m.url));
     let added=0;
     for(const a of links){
       const raw=a.getAttribute('href')||'';
       const u=safeURL(raw);
       if(!u||seen.has(u))continue;
       seen.add(u);
       const title=(a.textContent||'').trim().slice(0,200)||hostname(u);
       marks.push({url:u,title});
       added++;
       if(marks.length>=2000)break
     }
     if(added>0){save('marks',marks);render()}
     notify(added>0
       ?t3('Importati '+added+' preferiti da HTML','Imported '+added+' bookmarks from HTML','Импортировано закладок: '+added)
       :t3('Nessun nuovo preferito trovato nel file HTML','No new bookmarks found in HTML file','Новых закладок в файле не найдено'))
   }catch{
     notify(t3('Impossibile leggere il file bookmarks.html','Unable to read bookmarks.html','Не удалось прочитать файл bookmarks.html'))
   }
 };
 inp.click()
}
function exportConfigJson(){
 try{
   const payload={
     app:'KASE',
     version:appVersion,
     exportedAt:new Date().toISOString(),
     marks:marks.slice(0,2000),
     shield:{
       level:shieldState.level,
       block3pCookies:!!shieldState.block3pCookies,
       hideCookieBanners:!!shieldState.hideCookieBanners,
       stripTrackingParams:!!shieldState.stripTrackingParams,
       antiFingerprint:!!shieldState.antiFingerprint,
       exceptions:[...(shieldState.exceptions||[])]
     },
     lunaOutfit,
     preferences:{
       tone,zoom,fpsMode,discardMins,sleepMins,sleepExceptions:[...sleepExceptions],
       tabMode,language,engine,onlyHTTPS,effects,speed,hairOn,blink,shower,wind:power,
       showClock,corner,searchSize,startupMode,restoreMode:startupMode
     }
   };
   const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
   const url=URL.createObjectURL(blob);
   const a=document.createElement('a');
   a.href=url;a.download='kase-config.json';
   document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),1500);
   notify(t3('Configurazione esportata (kase-config.json)','Configuration exported (kase-config.json)','Настройки экспортированы (kase-config.json)'))
 }catch{
   notify(t3('Esportazione configurazione non riuscita','Configuration export failed','Ошибка экспорта настроек'))
 }
}
function importConfigJsonFile(){
 const inp=document.createElement('input');
 inp.type='file';inp.accept='.json,application/json';
 inp.onchange=async()=>{
   const file=inp.files?.[0];if(!file)return;
   try{
     const data=JSON.parse(await file.text());
     if(!data||typeof data!=='object')throw new Error('invalid');
     if(Array.isArray(data.marks)){
       const seen=new Set(marks.map(m=>m.url));
       for(const m of data.marks){
         const u=safeURL(m?.url||'');
         if(!u||seen.has(u))continue;
         seen.add(u);
         marks.push({url:u,title:String(m?.title||hostname(u)).slice(0,200)});
         if(marks.length>=2000)break
       }
       save('marks',marks);
       render()
     }
     if(data.shield&&typeof data.shield==='object'){
       const sh={};
       if(typeof data.shield.level==='number')sh.level=Math.max(0,Math.min(2,Math.round(data.shield.level)));
       if(typeof data.shield.block3pCookies==='boolean')sh.block3pCookies=data.shield.block3pCookies;
       if(typeof data.shield.hideCookieBanners==='boolean')sh.hideCookieBanners=data.shield.hideCookieBanners;
       if(typeof data.shield.stripTrackingParams==='boolean')sh.stripTrackingParams=data.shield.stripTrackingParams;
       if(typeof data.shield.antiFingerprint==='boolean')sh.antiFingerprint=data.shield.antiFingerprint;
       if(Array.isArray(data.shield.exceptions)){
         sh.exceptions=[...new Set(data.shield.exceptions.map(normDomainClient).filter(Boolean))].sort()
       }
       Object.assign(shieldState,sh);
       send('shield-set',sh);
       updateShieldButton()
     }
     if(typeof data.lunaOutfit==='string'&&Object.hasOwn(LUNA_OUTFITS,data.lunaOutfit)){
       applyLunaOutfit(data.lunaOutfit)
     }
     const p=data.preferences;
     if(p&&typeof p==='object'){
       if(['moon','ice','iris','rose'].includes(p.tone)){tone=p.tone;save('tone',tone)}
       if(['normal','large','close'].includes(p.zoom)){zoom=p.zoom;save('zoom',zoom)}
       if(typeof p.fpsMode==='string'){setFpsMode(p.fpsMode,true)}
       if(typeof p.discardMins==='number'&&[0,5,10,30].includes(p.discardMins)){discardMins=p.discardMins;save('discardMins',discardMins);send('config-discard',discardMins)}
       if(typeof p.sleepMins==='number'&&[0,1,5,15].includes(p.sleepMins)){sleepMins=p.sleepMins;save('sleepMins',sleepMins)}
       if(Array.isArray(p.sleepExceptions)){sleepExceptions=[...new Set(p.sleepExceptions.map(normDomainClient).filter(Boolean))].sort();save('sleepExceptions',sleepExceptions)}
       send('config-sleep',sleepMins,sleepExceptions);
       if(['shrink','scroll'].includes(p.tabMode)){tabMode=p.tabMode;save('tabMode',tabMode);applyTabMode()}
       if(typeof p.engine==='string'&&Object.hasOwn(engines,p.engine)){engine=p.engine;save('engine',engine);engineState()}
       if(typeof p.onlyHTTPS==='boolean'&&protection!=='2'){onlyHTTPS=p.onlyHTTPS;save('onlyHTTPS',onlyHTTPS);send(onlyHTTPS?'https-on':'https-off')}
       if(typeof p.effects==='boolean'){effects=p.effects;save('effects',effects)}
       if(['slow','normal','fast'].includes(p.speed)){speed=p.speed;save('speed',speed)}
       if(typeof p.hairOn==='boolean'){hairOn=p.hairOn;save('hairOn',hairOn)}
       if(typeof p.blink==='boolean'){blink=p.blink;save('blink',blink)}
       if(typeof p.shower==='boolean'){shower=p.shower;save('shower',shower)}
       if(['0.55','1','1.35'].includes(String(p.wind))){power=String(p.wind);save('wind',power)}
       if(typeof p.showClock==='boolean'){showClock=p.showClock;save('clock',showClock);clock()}
       if(['tr','tl','br','bl'].includes(p.corner)){corner=p.corner;save('corner',corner)}
       if(['small','normal','large'].includes(p.searchSize)){searchSize=p.searchSize;save('searchSize',searchSize)}
       const sm=p.startupMode??p.restoreMode;
       if(['restore_and_new_tab','restore_session','new_tab'].includes(sm)){
         startupMode=sm;save('startupMode',startupMode);
         restoreOn=startupMode!=='new_tab';save('restoreOn',restoreOn);
         lastSaved='';if(restoreOn)snapshot();else save('lastSession',null)
       }
       appearance();applyHome();updateMotion();render();
       if(['it','en','ru'].includes(p.language)&&p.language!==language)changeLanguage(p.language)
     }
     if(modal.open&&$('section0'))settings(0);
     notify(t3('Configurazione importata con successo','Configuration imported successfully','Настройки успешно импортированы'))
   }catch{
     notify(t3('File di configurazione JSON non valido','Invalid JSON configuration file','Некорректный JSON-файл настроек'))
   }
 };
 inp.click()
}
let transferTimer,transferScope=-1,transferBatch=[];
function requestTransfers(){
 clearTimeout(transferTimer);
 if(!modal.open||!$('fileList'))return;
 send('downloads',transferScope,0,0)
}
function downloads(){
 hideFloat();
 transferBatch=[];transferScope=temporary(current)?current.id:0;
 const list=el('div');list.id='fileList';
 const info=el('p',tr(transferScope?'Только для этой вкладки':'За этот сеанс браузера'),'fine');
 const error=el('p','','fileError');error.id='fileError';error.hidden=true;
 const anchor=(!$('downloads').hidden?$('downloads'):$('settings')).getBoundingClientRect();
 const popW=Math.min(352,Math.max(240,window.innerWidth-24));
 const x=Math.max(12,Math.min(Math.round(anchor.right-popW),window.innerWidth-popW-12));
 const y=Math.max(56,Math.min(Math.round(anchor.bottom+8),window.innerHeight-200));
 modal.style.setProperty('--site-x',x+'px');
 modal.style.setProperty('--site-y',y+'px');
 dialog(tr('Загрузки'),[info,error,list],false,null,'site');
 list.append(el('p',tr('Чтение…'),'emptyFiles'));requestTransfers()
}
$('downloads').onclick=downloads;
if($('extensionsBtn'))$('extensionsBtn').onclick=extensionsPanel;
function bytes(v){
 const k=Math.min(3,Math.floor(Math.log2(Math.max(1,v))/10));
 return (v/1024**k).toLocaleString(locale(),{maximumFractionDigits:1})+' '+(language==='ru'?['Б','КБ','МБ','ГБ']:['B','KB','MB','GB'])[k]
}
function paintFiles(){
 const list=$('fileList');if(!list||!modal.open)return;
 const records=transferBatch.sort((a,b)=>b[0]-a[0]);transferBatch=[];
 const seen=new Set();
 list.querySelector('.emptyFiles')?.remove();
 if(!records.length)list.append(el('p',tr('Загрузок пока нет'),'emptyFiles'));
 for(const [id,state,got,total,view,name] of records){
    const key='file-'+id;seen.add(key);
    let row=$(key);
    if(!row){
       row=el('article','','fileRow');row.id=key;
       row.append(el('strong'),el('small'),el('progress'),el('div','','fileActions'));
       list.append(row)
    }
    const [title,detail,bar,buttons]=row.children;
    title.textContent=name;title.title=name;
    const percent=total>0?Math.min(100,Math.floor(100*got/total)):0;
    detail.textContent=state===1?tr('Готово')+' · '+bytes(got):state===2?tr('Остановлено'):bytes(got)+(total>0?' / '+bytes(total)+' · '+percent+'%':'');
    bar.hidden=state!==0;bar.max=100;if(total>0)bar.value=percent;else bar.removeAttribute('value');
    if(row.dataset.state!==String(state)+view){
      row.dataset.state=String(state)+view;buttons.replaceChildren();
      function action(label,code){
         buttons.append(button(label,()=>{ $('fileError').hidden=true;send('downloads',transferScope,code,id);if(code===3)requestTransfers() },'action'))
      }
      if(state===0)action(tr('Отменить'),3);
      if(state===1){if(view)action(tr('Открыть'),1);action(tr('В папке'),2)}
    }
 }
 for(const r of list.querySelectorAll('article'))if(!seen.has(r.id))r.remove();
 clearTimeout(transferTimer);
 if(records.some(r=>r[1]===0)&&!winOccluded&&!document.hidden&&winFocused)transferTimer=setTimeout(requestTransfers,500)
}

function menu(){
 const rows=[
  item('plus',tr('Новая обычная вкладка'),()=>{modal.close();goHome(true)},'Ctrl+T'),
  item('mask',tr('Режим инкогнито'),()=>key('private'),'Ctrl+Shift+N'),
  item('command',tr('Быстрые команды'),()=>commands(false),'Ctrl+K'),
  item('folder',tr('Наборы вкладок'),tabSets,sessions.length||''),
  item('book',tr('Читать позже'),readLater,readQueue.length||''),
  item('bookmark',tr('Закладки'),favorites,'Ctrl+Shift+O'),
  item('recent',tr('История'),historyPanel,'Ctrl+H'),
  item('download',tr('Загрузки'),downloads,'Ctrl+J'),
  item('puzzle',t3('Estensioni','Extensions','Расширения'),extensionsPanel),
  item('layers',t3('Importa da altri browser','Import from other browsers','Импорт из браузеров'),()=>importPanel(false,menu)),
  item('shield',local('Разрешения сайтов','Site permissions'),devicePanel),item('note',tr('Заметки'),notes),item('tune',tr('Настроить'),()=>settings(0)),
  item('shield',tr('Приватность'),()=>settings(4)),item('spark',tr('Обновления'),showUpdates,appVersion)
 ];
 if(!isHome(current))rows.splice(2,0,item('layers',tr('Управление вкладкой'),()=>tabTools(current)));
 if(closed.length)rows.splice(isHome(current)?2:3,0,item('reopen',tr('Вернуть вкладку'),reopen,'Ctrl+Shift+T'));

 dialog(tr('Меню'),rows,true)
}
function requestHTTPS(url){
 const a=[el('p',tr('Включён режим «Только HTTPS». KASE остановил переход на HTTP-страницу.'))];
 if(url)a.push(button(tr('Попробовать HTTPS'),()=>navigate(url.replace(/^http:/,'https:')),'action primary'));
 a.push(button(tr('Настройки приватности'),()=>settings(4)));
 openPanel(tr('Переход остановлен'),...a)
}
function privacy(){settings(4)}
function toggleMute(t){
 if(t.url&&t.audioSupported!==false)send('mute',t.id,t.muted?0:1);
}
function pin(t){
 if(isHome(t)||!tabs.includes(t))return;
 t.pinned=!t.pinned;tabs=tabs.filter(v=>v!==t);
 const first=tabs.findIndex(v=>!v.pinned);tabs.splice(first<0?tabs.length:first,0,t);
 send('pin',t.id,t.pinned?1:0);
 modal.close();renderTabs()
}
function duplicate(t){
 if(isHome(t))return;
 if(!add(!!t.privateTab,!!t.updates,!!t.compat))return;
 if(t.url)navigate(t.url)
}
function closeSeveral(group){
 const stable=group.filter(t=>!t.pinned);
 if(!stable.length)return;
 const count=stable.length;
 openPanel(tr('Закрыть вкладки?'),el('p',tr('Закроется вкладок — ')+count+tr('. Закреплённые останутся открытыми.')),
 button(tr('Закрыть (')+count+')',()=>{modal.close();for(const t of stable.filter(t=>t!==current))closeTab(t);if(stable.includes(current))closeTab(current)},'action primary'),button(tr('Отмена'),()=>modal.close()))
}
function tabTools(t){
 if(isHome(t))return;
 const controls=el('div','','zoomBar'),z=button(t.zoom+'%',()=>send('zoom',t.id,100),'');
 z.id='zoomValue';z.dataset.tab=t.id;z.title=tr('Сбросить масштаб');
 const minus=button('',()=>send('zoom',t.id,Math.max(50,Math.round((t.zoom-10)/10)*10)),''),plus=button('',()=>send('zoom',t.id,Math.min(200,Math.round((t.zoom+10)/10)*10)),'');
 plus.title=tr('Увеличить');minus.title=tr('Уменьшить');minus.append(icon('minus'));plus.append(icon('plus'));
 controls.append(el('span',tr('Масштаб')),minus,z,plus);
 const rows=[el('p',t.title,'cut')];
 if(t.url)rows.push(controls);
 if(!isHome(t)&&tabs.includes(t))rows.push(item('pin',t.pinned?tr('Открепить'):tr('Закрепить'),()=>pin(t)));
 rows.push(item('copy',tr('Дублировать'),()=>duplicate(t)));
 if(t.url){
   if(t.audioSupported!==false)rows.push(item(t.muted?'sound':'mute',t.muted?tr('Включить звук'):tr('Выключить звук'),()=>{toggleMute(t);modal.close()},t===current?'Ctrl+M':''));
   if(!temporary(t))rows.push(item('book',isQueued(t)?tr('Убрать из списка чтения'):tr('Читать позже'),()=>{toggleReading(t);modal.close()}));
   if(!t.discarded)rows.push(item('pause',t3('Scarica dalla memoria','Unload tab','Выгрузить из памяти'),()=>{modal.close();send('discard',t.id)}))
 }
 const right=tabs.slice(tabs.indexOf(t)+1).filter(u=>!u.pinned),other=tabs.filter(u=>u!==t&&!u.pinned);
 if(right.length)rows.push(item('next',tr('Закрыть справа'),()=>closeSeveral(right),String(right.length)));
 if(other.length)rows.push(item('layers',tr('Закрыть остальные'),()=>closeSeveral(other),String(other.length)));
 rows.push(item('x',tr('Закрыть вкладку'),()=>{modal.close();closeTab(t)},t===current?'Ctrl+W':''));
 dialog(tr('Вкладка'),rows)
}
function isQueued(t){return readQueue.some(v=>v.url===t.url)}
function toggleReading(t){
 if(!safeURL(t.url)||temporary(t))return;
 if(isQueued(t))readQueue=readQueue.filter(v=>v.url!==t.url);
 else readQueue.unshift({title:t.title,url:t.url,done:false});
 save('readList',readQueue)
}
function readLater(){
 const rows=[],list=el('div','','list'),field=el('input');field.type='text';field.placeholder=tr('Найти статью или сайт');
 if(current.url&&!temporary(current))rows.push(item('book',isQueued(current)?tr('Убрать текущую страницу'):tr('Добавить текущую страницу'),()=>{toggleReading(current);readLater()}));
 rows.push(field,list);
 function refresh(){
    list.replaceChildren();const q=field.value.trim().toLowerCase();
    const found=readQueue.filter(v=>(v.title+' '+v.url).toLowerCase().includes(q));
    for(const done of [false,true]){
       const entries=found.filter(v=>v.done===done);if(!entries.length)continue;
       list.append(el('h3',done?tr('Прочитано'):tr('В очереди')));
       for(const entry of entries){
          const line=row(entry.title,()=>navigate(entry.url),()=>{readQueue.splice(readQueue.indexOf(entry),1);save('readList',readQueue);readLater()},hostname(entry.url),'book');line.firstChild.onauxclick=e=>{if(e.button===1&&add(!!current.privateTab))navigate(entry.url)};
          const mark=button('',()=>{entry.done=!entry.done;save('readList',readQueue);refresh()},'readFlag');
          mark.title=done?tr('Вернуть в очередь'):tr('Отметить прочитанным');mark.append(icon(done?'check':'square'));line.prepend(mark);list.append(line)
       }
    }
    if(!found.length)list.append(el('p',q?tr('Совпадений нет.'):tr('Открой сайт и нажми Ctrl+Shift+B, чтобы сохранить ссылку для чтения.')))
 }
 field.oninput=refresh;refresh();dialog(tr('Читать позже'),rows,true)
}
function eligible(){return tabs.filter(v=>safeURL(v.url)&&!temporary(v)&&!v.issue)}
function tabSets(){
 const count=eligible().length;
 const rows=[el('p',tr('Сохрани открытые страницы под одним названием. Временные вкладки и вкладки в режиме инкогнито в набор не попадут.'))];
 const create=item('plus',tr('Сохранить открытые страницы'),saveTabs,String(count));
 create.disabled=!count;rows.push(create);
 if(sessions.length)rows.push(el('h3',tr('На устройстве')));
 sessions.forEach((g,i)=>rows.push(row(g.name,()=>viewSet(g),()=>{openPanel(tr('Удалить набор?'),el('p',g.name,'cut'),button(tr('Удалить'),()=>{sessions.splice(i,1);save('tabSets',sessions);tabSets()},'action primary'),button(tr('Отмена'),tabSets))},tr('Страниц в наборе — ')+g.entries.length,'folder')));
 dialog(tr('Наборы вкладок'),rows,true)
}
function saveTabs(){
 const entries=eligible().map(t=>({title:t.title,url:t.url}));
 if(!entries.length){tabSets();return}
 const form=el('form'),n=el('input');n.type='text';n.placeholder=tr('Название набора');n.maxLength=50;n.required=true;
 form.append(n,el('p',tr('Сохранится адресов — ')+entries.length+tr('. При открытии страницы загрузятся заново.')),el('button',tr('Сохранить'),'action primary'));
 form.onsubmit=e=>{e.preventDefault();if(!n.value.trim())return;sessions.unshift({name:n.value.trim(),entries});save('tabSets',sessions);tabSets()};
 dialog(tr('Новый набор'),[form],false,tabSets);n.focus()
}
function viewSet(g){
 const canOpen=tabs.length+g.entries.length<=100;
 const blocked=onlyHTTPS&&g.entries.some(e=>e.url.startsWith('http:'));
 const all=button(tr('Открыть все (')+g.entries.length+')',()=>{
    for(const v of g.entries)if(add(!!current.privateTab))navigate(v.url)
 },'action primary');all.disabled=!canOpen||blocked;
 const nodes=[el('p',g.name,'cut'),all];
 if(all.disabled)nodes.push(el('p',blocked?tr('В наборе есть HTTP-страницы. Остальные можно открыть по одной.'):tr('Не хватает свободных вкладок. Можно открыть страницы по одной.')));
 for(const v of g.entries)nodes.push(row(v.title,()=>{if(add(!!current.privateTab))navigate(v.url)},null,hostname(v.url)));
 dialog(tr('Набор вкладок'),nodes,true,tabSets)
}
function commands(tabsOnly=false){
 const onlyTabs=tabsOnly===true;
 const f=el('input'),list=el('div','','list');f.type='text';f.placeholder=onlyTabs?t3('Cerca tra le schede aperte…','Search open tabs…','Поиск по открытым вкладкам…'):t3('Cerca schede, preferiti, cronologia o comandi…','Search tabs, bookmarks, history or commands…','Поиск вкладок, закладок, истории и команд…');
 const choices=[];
 if(onlyTabs){
  tabs.forEach((t,i)=>choices.push(['globe',t.title||hostname(t.url),()=>{modal.close();current=t;showTab()},i<8?'Ctrl+'+(i+1):t3('Scheda','Tab','Вкладка'),t.url]));
 }else{
  choices.push(
  ['plus',current.privateTab?tr('Ещё одна вкладка инкогнито'):tr('Новая вкладка'),()=>{modal.close();key('new')},'Ctrl+T'],
  ['tune',t3('Impostazioni','Settings','Настройки'),()=>settings(0),''],
  ['shield','KASE Shield',shieldPanel,''],
  ['download',tr('Загрузки'),downloads,'Ctrl+J'],
  ['mask',tr('Режим инкогнито'),()=>{modal.close();key('private')},'Ctrl+Shift+N'],
  ['spark',t3('Cambia outfit Luna: Default','Switch Luna outfit: Default','Образ Луны: Default'),()=>{applyLunaOutfit('default');modal.close();notify('Outfit: Default')},'Outfit'],
  ['spark',t3('Cambia outfit Luna: Lace','Switch Luna outfit: Lace','Образ Луны: Lace'),()=>{applyLunaOutfit('lace');modal.close();notify('Outfit: Lace')},'Outfit'],
  ['spark',t3('Cambia outfit Luna: Choker','Switch Luna outfit: Choker','Образ Луны: Choker'),()=>{applyLunaOutfit('choker');modal.close();notify('Outfit: Choker')},'Outfit'],
  ['spark',t3('Cambia outfit Luna: Techwear','Switch Luna outfit: Techwear','Образ Луны: Techwear'),()=>{applyLunaOutfit('techwear');modal.close();notify('Outfit: Techwear')},'Outfit'],
  ['layers',tr('Все вкладки'),()=>commands(true),'Ctrl+Shift+A'],
  ['folder',tr('Наборы вкладок'),tabSets],['book',tr('Читать позже'),readLater,'Ctrl+Shift+B'],
  ['bookmark',tr('Закладки'),favorites,'Ctrl+Shift+O'],['recent',tr('История'),historyPanel,'Ctrl+H'],
  ['spark',tr('Обновления'),showUpdates,appVersion],['lock',tr('Приватность'),()=>settings(4)],['note',tr('Заметки'),notes],
  ['search',tr('Короткие команды поиска'),searchTips]
  );
  if(closed.length)choices.unshift(['reopen',tr('Вернуть вкладку'),()=>{modal.close();reopen()},'Ctrl+Shift+T']);
  if(!isHome(current)&&tabs.includes(current))choices.unshift(['copy',tr('Дублировать вкладку'),()=>{modal.close();duplicate(current)}]);
  if(!isHome(current)&&tabs.includes(current))choices.unshift(['pin',current.pinned?tr('Открепить вкладку'):tr('Закрепить вкладку'),()=>pin(current)]);
  if(current.url)choices.unshift(['mute',current.muted?tr('Включить звук'):tr('Выключить звук'),()=>{toggleMute(current);modal.close()},'Ctrl+M']);
  tabs.forEach((t,i)=>choices.push(['globe',t.title||hostname(t.url),()=>{modal.close();current=t;showTab()},i<8?'Ctrl+'+(i+1):t3('Scheda','Tab','Вкладка'),t.url]));
  const seenUrls=new Set();
  for(const m of marks.slice(0,80)){
    if(!m?.url||seenUrls.has(m.url))continue;
    seenUrls.add(m.url);
    choices.push(['bookmark',m.title||hostname(m.url),()=>{modal.close();if(add(!!current.privateTab))navigate(m.url)},t3('Preferito','Bookmark','Закладка'),m.url])
  }
  for(const v of visits.slice(0,80)){
    if(!v?.url||seenUrls.has(v.url))continue;
    seenUrls.add(v.url);
    choices.push(['recent',v.title||hostname(v.url),()=>{modal.close();if(add(!!current.privateTab))navigate(v.url)},t3('Cronologia','History','История'),v.url])
  }
 }
 let selected=0;
 function mark(){
   const buttons=[...list.children].filter(n=>n.tagName==='BUTTON');
   buttons.forEach((b,i)=>b.classList.toggle('highlight',i===selected));buttons[selected]?.scrollIntoView({block:'nearest'})
 }
 function refresh(){
   const q=f.value.toLowerCase().trim();selected=0;list.replaceChildren();
   let count=0;
   for(const [k,name,fn,tip='',url='']of choices){
     if(!q||(name+' '+tip+' '+url).toLowerCase().includes(q)){
       const b=item(k,'',fn,tip);b.children[0].after(el('span',name));list.append(b);
       if(++count>=40)break
     }
   }
   if(!list.children.length)list.append(el('p',tr('Совпадений нет.')));mark()
 }
 f.oninput=refresh;f.onkeydown=e=>{
   const buttons=[...list.children].filter(n=>n.tagName==='BUTTON');
   if(e.key==='Enter'){e.preventDefault();buttons[selected]?.click();return}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=buttons.length;if(n){selected=(selected+n+(e.key==='ArrowDown'?1:-1))%n;mark()}}
 };
 dialog(onlyTabs?t3('Schede','Tabs','Вкладки')+' · Ctrl+Shift+A':t3('Comandi rapidi','Command Palette','Команды')+' · Ctrl+K',[f,list],false,null,'palette');refresh();f.focus()
}
function searchTips(){
 const rows=[el('p',tr('Введи короткую команду и запрос в адресную строку или на главной. Поиск откроется на выбранном сайте.'))];
 for(const [code,name]of [['!yt','YouTube'],['!w',tr('Википедия')],['!g','Google'],['!ya',tr('Яндекс')],['!ddg','DuckDuckGo']]){
    rows.push(item('search',name,()=>{modal.close();$('address').focus();$('address').value=code+' ';$('address').setSelectionRange(code.length+1,code.length+1)},code))
 }
 dialog(tr('Поиск по сайтам'),rows,false,commands)
}

function isYouTube(url){
 const host=hostname(url);
 return host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtu.be'
}
function connectionDialog(t){
 if(t.issue?.crashed){
    openPanel(tr('Вкладка остановилась'),el('p',tr('Процесс страницы завершился. Можно заново открыть ')+hostname(t.url)+tr('. Несохранённые данные формы могут потеряться.')),
      button(tr('Открыть заново'),()=>navigate(t.url),'action primary'),button(tr('На главную'),home));
    return
 }
 const yt=isYouTube(t.url),reason=t.issue?.reason;
 const items=[];
 if(t.issue){
    const why=reason>=1&&reason<=5?tr('Ошибка сертификата. Страница не открыта.'):reason===13?tr('Не удалось определить адрес сервера.'):reason===7?tr('Сервер не ответил вовремя.'):reason===11?tr('Сетевое соединение прервано.'):reason===18?tr('Прокси-сервер запросил авторизацию.'):tr('Соединение прервалось до получения страницы.');
    items.push(el('p',hostname(t.url)+' · WebView2 '+reason),el('p',why));
 }
 if(yt){
   items.push(el('p',t.compat?tr('В этой вкладке используется отдельный профиль. Можно сравнить результат в обычной вкладке или в другом браузере.'):tr('В отдельной вкладке KASE попробует загрузить YouTube через HTTPS по TCP, без файлов cookie основного профиля. Проверка сертификатов останется включённой.')));
   const target=t.url;
   if(!(reason>=1&&reason<=5)){
     items.push(button(t.compat?tr('Открыть в обычной вкладке'):tr('Повторить через TCP'),()=>{
        const other=!t.compat;if(add(!!t.privateTab,false,other)){navigate(target)}
     },'action primary'));
   }
   items.push(button(tr('Главная YouTube в браузере Windows'),()=>send('youtube-default')));
 }
 items.push(button(t.issue?tr('Повторить загрузку'):tr('Обновить страницу'),()=>navigate(t.url)));
 if(t.issue)items.push(button(tr('Показать исходную ошибку'),()=>modal.close()));
 openPanel(t.issue?tr('Сайт не открылся'):tr('Подключение к YouTube'),...items)
}
$('netHelp').onclick=()=>connectionDialog(current);
function reopen(){
 const item=closed[0];if(!item)return;
 if(onlyHTTPS&&item.url.startsWith('http:')){requestHTTPS(item.url);return}
 if(add(!!current.privateTab)){closed.shift();navigate(item.url)}
}
function key(cmd){
 if(clearing)return;
 if(modal.open&&$('privateNote')&&cmd!=='close'&&cmd!=='focus')return;
 if(/^[1-9]$/.test(cmd)){const t=cmd==='9'?tabs.at(-1):tabs[Number(cmd)-1];if(t){current=t;showTab()}return}
 switch(cmd){
 case 'private':if(add(true))$('address').focus();break;
 case 'commands':commands();break;
 case 'mute':if(current.url)toggleMute(current);break;
 case 'reading':readLater();break;
 case 'regular':case 'new':goHome(true);break;
 case 'close':if(modal.open){if(!box.inert)dismissPanel()}else if(!isHome(current))closeTab(current);break;
 case 'focus':if(modal.open){keepAddressFocus=true;modal.close()}$('address').focus();$('address').select();break;
 case 'favorite':toggleMark();break;
 case 'list':favorites();break;
 case 'history':historyPanel();break;
 case 'downloads':downloads();break;
 case 'switch':commands(true);break;
 case 'reopen':reopen();break;
 case 'cycle':case 'prev':if(!tabs.length){goHome(false);break}if(isHome(current)){current=cmd==='cycle'?tabs[0]:tabs.at(-1);showTab();break}current=tabs[(tabs.indexOf(current)+(cmd==='cycle'?1:-1)+tabs.length)%tabs.length];showTab();break;
 case 'home':goHome(false);break;
 case 'copy-url':if(current&&!current.updates&&safeURL(current.url)){const cleanCopy=stripTrackingParamsClient(current.url);if(_wryIpc)send('copy-text',cleanCopy);else navigator.clipboard?.writeText(cleanCopy).catch(()=>{});notify(t3('Link copiato','Link copied','Ссылка скопирована'))}break;
 case 'reload':if(current.issue||current.lazy){navigate(current.url);break}if(current.url)send(cmd,current.id);break;
 case 'back':if(!isHome(current)&&current.url&&current.back)send('back',current.id);break;
 case 'next':case 'stop':if(!isHome(current)&&current.url)send(cmd,current.id);break;
 }
}

function handleKaseMessage(msg){
 if(!msg||typeof msg!=='object')return;
 const op=msg.op;
 if(op==='note-text'){noteReply('note-text\t'+String(msg.text||''));return}
 if(op==='note-saved'){noteReply('note-saved');return}
 if(op==='note-error'){noteReply('note-error');return}
 if(op==='script-error'){notify(tr('Не удалось применить ограничение скриптов'));return}
 if(op==='sound-error'){notify(local('Открой параметры Windows → Система → Звук → Ввод','Open Windows Settings → System → Sound → Input'));return}
 if(op==='reset-ok'&&String(msg.req)===String(deviceRequest)){
   const r=pendingApply;pendingApply=null;
   if(r&&modal.open&&$('applyMedia')?.disabled&&current.id===r.id&&current.url===r.url&&!temporary(current)&&protection!=='2'&&!blockScripts){
     modal.close();send('panel-close');send('reload',r.id)
   }
   return
 }
 if(op==='reset-error'&&String(msg.req)===String(deviceRequest)){pendingApply=null;notify(local('Не удалось применить разрешения','Unable to apply permissions'));return}
 if(op==='default-status'){
   if(typeof msg.isDefaultBrowser==='boolean')isDefaultBrowser=msg.isDefaultBrowser;
   defaultResult(msg.state);return
 }
 if(op==='autostart-state'){
   login=!!msg.enabled;
   const c=$('loginToggle');
   if(c){c.checked=login;c.disabled=!bridge}
   if(msg.ok===false)notify(tr('Не удалось настроить автозапуск'));
   return
 }
 if(op==='open-external-url'){
   const u=String(msg.url||'').trim();
   if(u&&add(false))navigate(u);
   return
 }
 if(op==='tab-preview-ready'){const seq=+msg.seq||0;if(!modal.open||!current?.url||isCertIssue(current.issue)){clearTabBackdrop();send('panel-reveal',seq);return}const img=$('tabBackdrop');if(!img){send('panel-reveal',seq);return}let done=false;const reveal=()=>{if(done)return;done=true;if(!modal.open||!current?.url||isCertIssue(current.issue)){clearTabBackdrop();return}img.hidden=false;requestAnimationFrame(()=>send('panel-reveal',seq))};img.onload=reveal;img.onerror=()=>{if(done)return;done=true;img.hidden=true;requestAnimationFrame(()=>send('panel-reveal',seq))};img.src='tab-preview?t='+(seq||Date.now());return}
 if(op==='import-browsers'){
   detectedBrowsers=Array.isArray(msg.browsers)?msg.browsers:[];
   if(modal.open&&$('importList')){
     const checks=[...box.querySelectorAll('.set input[type=checkbox]')];
     paintDetectedBrowsers(checks[0],checks[1],checks[2],checks[3])
   }
   return
 }
 if(op==='import-result'){mergeImportedData(msg);return}
 if(op==='export-result'){
   notify(msg.ok?t3('Preferiti esportati in Download (KASE-Preferiti.html)','Bookmarks exported to Downloads (KASE-Preferiti.html)','Закладки сохранены в Загрузки (KASE-Preferiti.html)'):t3('Esportazione non riuscita','Export failed','Ошибка экспорта'));
   return
 }
 if(op==='app-version'){
   syncVersion(msg.version);
   if(typeof msg.hasCustomBg==='boolean'&&msg.hasCustomBg!==hasCustomBg)applyCustomBg(msg.hasCustomBg);
   if(typeof msg.autostart==='boolean'){
     login=msg.autostart;
     const c=$('loginToggle');if(c){c.checked=login;c.disabled=!bridge}
   }
   if(typeof msg.isDefaultBrowser==='boolean')isDefaultBrowser=msg.isDefaultBrowser;
   if(typeof msg.defaultState==='string'){lastDefaultState=msg.defaultState;defaultResult(msg.defaultState)}
   if(msg.config&&typeof msg.config==='object'){
     if(typeof msg.config.fps==='string')setFpsMode(msg.config.fps,false);
     if(typeof msg.config.discardMins==='number'&&[0,5,10,30].includes(msg.config.discardMins)){
       discardMins=msg.config.discardMins;
       save('discardMins',discardMins);
       const sel=$('memoryMode');if(sel)sel.value=String(discardMins)
     }
     if(typeof msg.config.sleepMins==='number'&&[0,1,5,15].includes(msg.config.sleepMins)){
       sleepMins=msg.config.sleepMins;
       save('sleepMins',sleepMins);
       const sel=$('sleepMode');if(sel)sel.value=String(sleepMins)
     }
     if(Array.isArray(msg.config.sleepExceptions)){
       sleepExceptions=msg.config.sleepExceptions;
       save('sleepExceptions',sleepExceptions)
     }
   }
   if(msg.shield&&typeof msg.shield==='object'){
     shieldState=Object.assign(shieldState,msg.shield);
     updateShieldButton()
   }
   return
 }
 if(op==='shield-sync'){
   if(msg.shield&&typeof msg.shield==='object'){
     shieldState=Object.assign(shieldState,msg.shield);
     updateShieldButton()
   }
   return
 }
 if(op==='shield-stats'){
   const tid=+msg.id||0;
   if(tid)tabShieldCounts.set(tid,+msg.count||0);
   if(typeof msg.total==='number')shieldState.totalBlocked=msg.total;
   updateShieldButton();
   return
 }
 if(op==='config-sync'){
   if(typeof msg.fps==='string'&&msg.fps!==fpsMode)setFpsMode(msg.fps,false);
   if(typeof msg.discardMins==='number'&&[0,5,10,30].includes(msg.discardMins)){
     discardMins=msg.discardMins;
     save('discardMins',discardMins);
     const sel=$('memoryMode');if(sel)sel.value=String(discardMins)
   }
   if(typeof msg.sleepMins==='number'&&[0,1,5,15].includes(msg.sleepMins)){
     sleepMins=msg.sleepMins;
     save('sleepMins',sleepMins);
     const sel=$('sleepMode');if(sel)sel.value=String(sleepMins)
   }
   if(Array.isArray(msg.sleepExceptions)){
     sleepExceptions=msg.sleepExceptions;
     save('sleepExceptions',sleepExceptions)
   }
   return
 }
 if(op==='tab-discarded'){
   const dt=tabs.find(t=>t.id===+msg.id);
   if(!dt)return;
   tabShieldCounts.delete(dt.id);privateShieldExceptions.delete(dt.id);
   dt.discarded=true;dt.lazy=true;dt.loading=false;dt.restoring=false;dt.back=false;dt.next=false;dt.media=0;dt.mediaOrigin='';dt.issue=null;dt.zoom=100;dt.muted=false;
   deviceState();
   if(dt===current){
     const alt=tabs.find(t=>t!==dt&&!t.url&&!t.updates)||tabs.find(t=>t!==dt&&!t.discarded);
     if(alt){current=alt;showTab()}
     else{goHome(false)}
   }else{
     renderTabs()
   }
   return
 }
 if(op==='custom-bg-state'){
   if(!msg.ok){notify(tr('Не удалось обработать изображение'));return}
   applyCustomBg(!!msg.has);
   notify(msg.has?tr('Изображение новой вкладки обновлено'):tr('Восстановлено стандартное изображение'));
   return
 }
 if(op==='update-info'){handleUpdateInfo(msg);return}
 if(op==='ext-list'){
   installedExts=Array.isArray(msg.items)?msg.items:[];
   if(modal.open&&$('extList'))paintInstalledExts();
   if(msg.restartedHint)notify(t3('Riavvia KASE per completare la disattivazione/rimozione','Restart KASE to apply disable/remove','Перезапустите KASE для применения изменений'));
   return
 }
 if(op==='window-active'){refreshDefault();return}
 if(op==='window-occluded'){winOccluded=!!msg.occluded;document.documentElement.dataset.winActive=(!winOccluded&&winFocused)?'1':'0';updateMotion();clock();if(!winOccluded&&winFocused&&modal.open&&$('fileList'))requestTransfers();return}
 if(op==='window-focused'){winFocused=!!msg.focused;document.documentElement.dataset.winActive=(!winOccluded&&winFocused)?'1':'0';updateMotion();clock();if(!winOccluded&&winFocused&&modal.open&&$('fileList'))requestTransfers();return}
 if(op==='ask'){prompts.set(String(msg.seq),{tab:+msg.tab,kind:+msg.kind,origin:msg.origin});showPrompt();return}
 if(op==='overlay-perm-answer'){answerOverlayPerm(msg.seq,!!msg.allow,!!msg.keep);return}
 if(op==='overlay-suggest-close'){closeHints();$('address').blur();return}
 if(op==='overlay-suggest-action'){
   clearTimeout(blurTimer);
   const reqSeq=+msg.seq||0;
   const srcList=(!reqSeq||reqSeq===lastSuggestSeq)?(suggestItems.length?suggestItems:lastSuggestItems):null;
   const it=srcList?.[+msg.index];
   if(!it)return;
   if(msg.action==='forget'){forget(it.title);if($('address'))suggest($('address'))}
   else{it.url?navigate(it.url):submitText(it.title)}
   return
 }
 if(op==='answered'){if(prompts.delete(String(msg.seq)))showPrompt();return}
 if(op==='grant'){const t=tabs.find(t=>t.id===+msg.id);if(t){t.media=+msg.media;t.mediaOrigin=msg.origin||'';deviceState()}return}
 if(op==='transfer-batch'){
   if(!modal.open||!$('fileList')||+msg.scope!==transferScope)return;
   transferBatch=Array.isArray(msg.items)?msg.items:[];paintFiles();return
 }
 if(op==='download-badge'){
   const active=+msg.active||0,total=+msg.total||0;
   const dlBtn=$('downloads');
   if(dlBtn){dlBtn.hidden=total===0&&active===0;dlBtn.classList.toggle('active-dl',active>0)}
   return
 }
 if(op==='transfer-dirty'){requestTransfers();return}
 if(op==='transfer-end'){if(modal.open&&$('fileList'))paintFiles();return}
 if(op==='file-error'){if($('fileError')){const err=$('fileError');err.hidden=false;err.textContent=tr('Не удалось открыть файл. Проверь, что он не перемещён.')}return}
 if(op==='download-blocked'){notify(tr('Загрузка заблокирована настройками защиты'));return}
 if(op==='login'){const c=$('loginToggle');if(msg.state==='error')notify(tr('Не удалось настроить автозапуск'));else login=msg.state==='1';if(c){c.checked=login;c.disabled=msg.state==='error'}return}
 if(op==='key'){key(msg.key);return}
 if(op==='cleared'){
   if(!clearing)return;
   if(msg.status!=='ok'){
     clearing=false;preservedBeforeClear=null;
     for(const t of tabs){
       if(t.id===lastNormal)lastNormal=id+1;
       Object.assign(t,{media:0,mediaOrigin:'',id:++id,loading:false,restoring:false,lazy:!!t.url,back:false,next:false,issue:null,zoom:100,muted:false})
     }
     showTab();openPanel(tr('Очистка не завершена'),el('p',tr('WebView2 не подтвердил удаление данных. История KASE и список вкладок сохранены. Повтори попытку после перезапуска.')));return
   }
   if(preservedBeforeClear){
     try{for(const [k,v] of Object.entries(preservedBeforeClear))if(v!==null)localStorage.setItem(k,v)}catch{}
     preservedBeforeClear=null;
   }
   tabShieldCounts.clear();privateShieldExceptions.clear();
   rules=[];save('devices',[]);clearing=false;tabs=[];closed=[];visits=[];searches=[];save('searches',[]);save('visits',visits);lastSaved='';save('lastSession',null);goHome(false);
   openPanel(tr('Данные сайтов'),el('p',tr('Данные удалены.')));return
 }
 if(clearing)return;
 if(op==='error'){const t=tabs.find(t=>t.id===+msg.id);if(!t)return;t.loading=false;if(t!==current||modal.open||document.activeElement===$('address')){renderTabs();return}render();openPanel(tr('Не удалось открыть сайт'),el('p',tr('Проверь адрес и подключение к интернету.')),button(tr('На главную'),home));return}
 if(op==='maintenance-error'){openPanel(tr('Не удалось открыть список приложений'),el('p',tr('Выбери KASE в списке установленных приложений. Для обновления используй проверенный установщик.')));return}
 if(op==='external-error'){openPanel(tr('Не удалось открыть YouTube'),el('p',tr('Проверь, выбран ли браузер по умолчанию в Windows.')));return}
 if(op==='popup'){const u=toURL(msg.url||'',false),owner=tabs.find(t=>t.id===+msg.id);if(protection!=='2'&&owner===current&&owner&&u&&!modal.open&&add(!!owner.privateTab,false,!!owner.compat)){navigate(u)}return}
 const tab=tabs.find(t=>t.id===+msg.id);if(!tab)return;
 if(op==='controls'){
   tab.zoom=Number(msg.zoom)||100;tab.muted=Number(msg.muted)===1;tab.audioSupported=Number(msg.muted)!==-1;
   if(tab===current){$('scale').hidden=tab.zoom===100;$('scale').textContent=tab.zoom+'%'}
   const status=$('zoomValue');if(status&&Number(status.dataset.tab)===tab.id)status.textContent=tab.zoom+'%';
   renderTabs();return
 }
 if(op==='blocked'){tab.loading=false;tab.restoring=false;render();if(tab===current&&!modal.open)requestHTTPS(msg.url||'');return}
 if(op==='crashed'){
   if(!tab.url)return;
   tabShieldCounts.delete(tab.id);privateShieldExceptions.delete(tab.id);
   if(tab.id===lastNormal)lastNormal=id+1;
   tab.id=++id;
   Object.assign(tab,{issue:{crashed:true},loading:false,restoring:false,back:false,next:false,muted:false,zoom:100});
   if(tab===current){render();if(!modal.open&&document.activeElement!==$('address'))connectionDialog(tab)}else renderTabs();
   return
 }
 if(op==='network'){
   if(safeURL(msg.url))tab.url=msg.url;
   const r=Number(msg.reason);
   const certError=!!msg.certError||(r>=1&&r<=5);
   tab.restoring=false;tab.issue={reason:r,certError};tab.loading=false;tab.title=hostname(tab.url);
   if(typeof msg.back==='boolean')tab.back=msg.back;
   if(typeof msg.next==='boolean')tab.next=msg.next;
   if(tab===current){
     if(certError)send('activate',0);
     render(document.activeElement!==$('address'));
     if(!certError&&!modal.open&&document.activeElement!==$('address'))connectionDialog(tab)
   }else renderTabs();
   return
 }
 if(op==='state'){
   if(tab.issue?.crashed)return;
   const url=String(msg.url||''),title=String(msg.title||''),back=!!msg.back,next=!!msg.next,busy=!!msg.busy,event=Number(msg.event);
   const before=tab.url;
   const extPage=isExtURL(url);
   if(!url||(url!==tab.checkedURL&&!safeURL(url)&&!extPage))return;
   tab.checkedURL=url;
   if(busy||event===1)tab.issue=null;
   tab.url=url;tab.title=title||(extPage?t3('Estensione','Extension','Расширение'):hostname(url));
   const finished=event===1;
   const route=event===2&&before!==tab.url&&!busy;
   if(logOn&&!extPage&&!temporary(tab)&&!tab.issue&&!tab.restoring){
     if(finished||route){
       visits=[{url:tab.url,title:tab.title,at:Date.now()},...visits.filter((v,i)=>i!==0||v.url!==tab.url||Date.now()-v.at>3000)].slice(0,500);
       save('visits',visits);refreshHistory?.()
     }else if(!tab.loading&&!busy&&title&&event===0){
       const item=visits.find(v=>v.url===url);
       if(item&&item.title!==title){item.title=title;save('visits',visits);refreshHistory?.()}
     }
   }
   if(finished||event===-1)tab.restoring=false;
   tab.back=back;tab.next=next;tab.loading=busy;if(tab===current)render();else renderTabs()
 }
}
window.addEventListener('kase-msg',e=>handleKaseMessage(e.detail));

$('urlForm').onsubmit=e=>{e.preventDefault();submitText($('address').value)};
$('searchForm').onsubmit=e=>{e.preventDefault();submitText($('search').value)};

$('logo').onclick=logoHome;
$('back').onclick=()=>key('back');$('next').onclick=()=>key('next');$('reload').onclick=()=>key(current.loading?'stop':'reload');
$('addTab').onclick=()=>key('new');$('motion').onclick=()=>changeMotion(!(motion&&(hairOn||blink||shower)));
$('custom').onclick=()=>settings(2);if($('homeSettings'))$('homeSettings').onclick=()=>settings(0);if($('homeUpdateBadge'))$('homeUpdateBadge').onclick=showUpdates;$('settings').onclick=menu;$('privacy').onclick=shieldPanel;$('favorites').onclick=favorites;$('star').onclick=toggleMark;
$('notes').onclick=notes;$('recents').onclick=historyPanel;$('clock').onclick=()=>calendar();$('switch').onclick=()=>commands(true);
for(const k of ['min','max'])$(k).onclick=()=>send(k);
$('exit').onclick=()=>{
 const hasIncognito=tabs.some(t=>temporary(t)&&t.url);
 if(!hasIncognito){snapshotNow();send('exit');return}
 openPanel(tr('Закрыть окно'),el('p',t3('Ci sono schede in incognito aperte: chiudendo KASE verranno eliminate senza ripristino.','Incognito tabs are open: closing KASE will discard them without restore.','Открыты вкладки инкогнито: при закрытии KASE они будут удалены без восстановления.')),button(t3('Chiudi KASE','Close KASE','Закрыть KASE'),()=>{snapshotNow();send('exit')},'action primary'),button(tr('Отмена'),()=>modal.close()))
};
let dragCleanup=null;
$('drag').onmousedown=e=>{
 if(owner===$('address')){closeHints();$('address').blur()}
 if(e.button!==0)return;
 if(dragCleanup){dragCleanup();dragCleanup=null}
 if(e.detail>=2){e.preventDefault();send('max');return}
 const sx=e.clientX,sy=e.clientY,ac=new AbortController(),opts={signal:ac.signal};
 const stop=()=>{ac.abort();if(dragCleanup===stop)dragCleanup=null};
 dragCleanup=stop;
 window.addEventListener('pointermove',ev=>{
   if(Math.hypot(ev.clientX-sx,ev.clientY-sy)>=4){stop();send('drag')}
 },opts);
 window.addEventListener('pointerup',stop,opts);
 window.addEventListener('pointercancel',stop,opts);
 window.addEventListener('blur',stop,opts)
};
for(const k of ['min','max','exit'])$(k).addEventListener('mousedown',()=>{if(owner===$('address')){closeHints();$('address').blur()}});
$('tabs').onwheel=e=>{if(e.deltaY){e.preventDefault();$('tabs').scrollLeft+=e.deltaY}};
$('versionTab').onclick=showUpdates;
$('manageApp').onclick=()=>openPanel(tr('Открыть настройки Windows?'),
 el('p',tr('Выбери KASE в списке установленных приложений. Для обновления используй проверенный установщик.')),
 button(tr('Открыть список приложений'),()=>{modal.close();send('maintenance')},'action primary'),
 button(tr('Отмена'),()=>modal.close()));
$('playBlink').onclick=()=>window.releasePreview?.(true);
if($('openImporter'))$('openImporter').onclick=()=>importPanel(false,null);
if($('checkUpdate'))$('checkUpdate').onclick=()=>{
 autoUpdateSilent=false;
 $('checkUpdate').disabled=true;
 if($('installUpdate'))$('installUpdate').hidden=true;
 if($('updateStatus'))$('updateStatus').textContent=t3('Controllo aggiornamenti in corso…','Checking for updates…','Проверка обновлений…');
 send('update-check')
};
if($('installUpdate'))$('installUpdate').onclick=()=>{
 if(!pendingUpdate?.url)return;
 snapshotNow();
 $('installUpdate').disabled=true;
 if($('updateStatus'))$('updateStatus').textContent=t3('Download e verifica integrità in corso… KASE si riavvierà al termine.','Downloading and verifying integrity… KASE will restart when ready.','Загрузка и проверка… KASE перезапустится автоматически.');
 send('update-install',pendingUpdate.url,pendingUpdate.sha256)
};
$('autoBlink').onchange=e=>changeBlink(e.target.checked);
$('leaveRelease').onclick=()=>{
 const old=current;goHome(false);if(!isHome(old)&&!old.pinned)closeTab(old)
};
$('hiddenMode').onclick=privacy;$('palette').onclick=commands;$('later').onclick=readLater;
if($('tabLayout'))$('tabLayout').onclick=()=>{
 tabMode=tabMode==='shrink'?'scroll':'shrink';
 save('tabMode',tabMode);applyTabMode();
 notify(tabMode==='shrink'?t3('Schede adattive','Adaptive tabs','Адаптивные вкладки'):t3('Schede scorrevoli','Scrollable tabs','Прокручиваемые вкладки'))
};
$('scale').onclick=()=>tabTools(current);$('addTab').oncontextmenu=e=>{e.preventDefault();key('private')};
if(protection!=='2'&&read('onlyHTTPS',null)!==onlyHTTPS)save('onlyHTTPS',onlyHTTPS);
send(onlyHTTPS?'https-on':'https-off');
send('protect-'+protection);
if(blockScripts)send('scripts-block');
send('memory-'+savingMode);send('tray-'+language);
document.addEventListener('visibilitychange',()=>{clock();updateMotion()});
window.addEventListener('blur',()=>{if(!current?.url&&!current?.updates){winFocused=false;document.documentElement.dataset.winActive='0';updateMotion();clock()}});
window.addEventListener('focus',()=>{winFocused=true;document.documentElement.dataset.winActive=(!winOccluded&&winFocused)?'1':'0';updateMotion();clock()});
appearance();applyLunaOutfit(lunaOutfit);if(read('hasCustomBg',false))applyCustomBg(true);resume();engineState();renderQuick();
if(cleanupFailure)notify(tr('Не удалось очистить сохранённую сессию'));
send('ready');
requestAnimationFrame(()=>{
 const root=document.documentElement;
 if(effects&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   root.classList.add('kase-enter');
   const mult=speed==='fast'?0.72:speed==='slow'?1.4:1;
   const centerEl=$('center');
   let done=false;
   let timer=0;
   const finish=()=>{
     if(done)return;
     done=true;
     clearTimeout(timer);
     root.classList.remove('kase-enter');
     if(centerEl)centerEl.removeEventListener('animationend',onEnd)
   };
   const onEnd=e=>{if(e.target===centerEl)finish()};
   if(centerEl)centerEl.addEventListener('animationend',onEnd);
   timer=setTimeout(finish,Math.ceil(450*mult))
 }
 requestAnimationFrame(()=>send('ui-ready'))
});
if(bridge){
 setTimeout(()=>{autoUpdateSilent=true;send('update-check')},6000)
}

