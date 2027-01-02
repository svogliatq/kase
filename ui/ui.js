'use strict';
const $=s=>document.getElementById(s);
// Translate only interface strings. URLs, search terms and user content stay untouched.
// UI dictionaries loaded from i18n.js
// Reverse lookup so Italian static HTML in index.html maps back to canonical keys.
const itToKey=new Map();
for(const [k,v] of Object.entries(I18N_IT))if(!itToKey.has(v))itToKey.set(v,k);
const sysLang=(navigator.language||'en').toLowerCase();
const autoLang=sysLang.startsWith('it')?'it':sysLang.startsWith('ru')?'ru':'en';
const rawLang=read('language',autoLang);
let language=['it','en','ru'].includes(rawLang)?rawLang:autoLang;
const tr=key=>{
 if(language==='it'&&Object.hasOwn(I18N_IT,key))return I18N_IT[key];
 if(language==='ru'&&Object.hasOwn(I18N_RU,key))return I18N_RU[key];
 if(language==='en'&&Object.hasOwn(I18N_EN,key))return I18N_EN[key];
 return key;
};
const locale=()=>language==='it'?'it-IT':language==='en'?'en-GB':'ru-RU';
// Take a single snapshot of the static shell before tabs or user data are inserted.
const bindings=[];
function bindLabel(node,attr,value){
 const raw=value.trim();
 const key=Object.hasOwn(I18N_IT,raw)?raw:itToKey.get(raw);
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
 for(const tab of tabs)if(!tab.url)tab.title=tr(tab.updates?'Updates':tab.downloadsPage?'Downloads':tab.privateTab?'Incognito':'New tab');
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
 restore:'M4 7h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM4 7l3-4h10l3 4M12 11v6m-3-3 3-3 3 3',
 spin:'M4 12a8 8 0 1 1 8 8',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',square:'M5 5h14v14H5Z',x:'M5 5l14 14M19 5 5 19',
 back:'M20 12H4m7-7-7 7 7 7',next:'M4 12h16m-7-7 7 7-7 7',reload:'M20 5v6h-6M20 11a8 8 0 1 0-1 5',
 home:'M3.5 10 12 3l8.5 7v10H15v-7H9v7H3.5Z',star:'M12 2.5 15 9l7 .8-5.2 4.8 1.4 7L12 18l-6.2 3.6 1.4-7L2 9.8 9 9Z',
 shield:'M12 2 3.5 5v6c0 5 4 9 8.5 11 4.5-2 8.5-6 8.5-11V5ZM8.5 11.6l2.5 2.5 4.7-5',
 bookmark:'M6 3.5h12v17L12 17l-6 3.5Z',menu:'M3 5.5h18M3 12h18M3 18.5h18',
 globe:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0m0 0h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
 search:'M3 10.5a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0M16 16l5 5',go:'M4 12h16m-7-7 7 7-7 7',
 tune:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m7 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0',
 sliders:'M4 8h4m4.4 0H20M4 16h9.6M18 16h2M10.2 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 1 0 0-4.4Zm5.6 8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 1 0 0-4.4Z',
 gear:'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Zm7.4-2.1 1.6-1.1-1.6-2.8-1.9.3a6.9 6.9 0 0 0-1.1-1.1l.3-1.9L13.9 5l-1.1 1.6a6.9 6.9 0 0 0-1.6 0L10.1 5 7.3 6.5l.3 1.9a6.9 6.9 0 0 0-1.1 1.1l-1.9-.3L3 12l1.6 1.1a6.9 6.9 0 0 0 0 1.6L3 15.8l1.6 2.8 1.9-.3c.3.4.7.8 1.1 1.1l-.3 1.9 2.8 1.5 1.1-1.6a6.9 6.9 0 0 0 1.6 0l1.1 1.6 2.8-1.5-.3-1.9c.4-.3.8-.7 1.1-1.1l1.9.3 1.6-2.8-1.6-1.1a6.9 6.9 0 0 0 0-1.6Z',
 pause:'M9 5v14M15 5v14',play:'M7 4v16l12-8Z',lock:'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3',unlock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 7.6-1.6',edit:'M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z',alert:'M12 2 1 21h22zM12 9v4m0 4v.1',tabNeutral:'M6 3.5h8.5L18 7v13.5H6Z'
};
const logos={
 youtube:'M23.4 6.4a3 3 0 0 0-2.1-2.1C19.5 3.8 12 3.8 12 3.8s-7.5 0-9.3.5A3 3 0 0 0 .6 6.4C.1 8.2.1 12 .1 12s0 3.8.5 5.6a3 3 0 0 0 2.1 2.1c1.8.5 9.3.5 9.3.5s7.5 0 9.3-.5a3 3 0 0 0 2.1-2.1c.5-1.8.5-5.6.5-5.6s0-3.8-.5-5.6ZM9.7 8.4l6.3 3.6-6.3 3.6Z',
 telegram:'M12 0a12 12 0 1 0 0 24 12 12 0 1 0 0-24ZM5 11.5l12.4-5c1-.4 1.4.2 1.2 1.1l-2 10.1c-.2 1-1 1.2-1.8.6l-4.1-3.1c-.6-.4-.4-.9.1-1.4l5-4.7q.4-.5-.3-.2l-6.4 4.2c-.6.4-1 .4-1.6.2L5 12.5q-1.3-.5 0-1Z',
 vk:'M0 5h4c.5 5.6 3 9.6 5.5 10V5h3.8v5.9c2.4-.2 5-3 5.8-5.9h4c-.5 3.4-3 6.1-5.1 7.3 2.1.9 5.1 3.3 6 7.3h-4.3c-1-2.8-3.4-5-6.4-5.2v5.2h-.5C5.7 19.6.4 14.7 0 5Z',
 github:'M12 .5a11.8 11.8 0 0 0-3.8 23c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.7.4-1.2.8-1.5-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.3-3.2-.1-.3-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11 11 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.9.1 3.2.8.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.8 1.1.8 2.2v3.1c0 .3.2.7.8.6A11.8 11.8 0 0 0 12 .5Z',
 reddit:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm5.6 10.7c.1.3.1.6.1.9 0 2.5-2.9 4.5-6.4 4.5s-6.4-2-6.4-4.5c0-.3 0-.6.1-.9a1.4 1.4 0 1 1 1.9-2 7.8 7.8 0 0 1 4-1.2l.8-3.5a.4.4 0 0 1 .5-.3l2.6.6a1.1 1.1 0 1 1-.2.8l-2.1-.5-.6 3c1.6.1 3 .5 4 1.2a1.4 1.4 0 1 1 1.7 2.1ZM9.3 13a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2Zm5.4 0a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2Zm-5.1 2.2c.6.6 1.5.9 2.4.9s1.8-.3 2.4-.9a.4.4 0 1 0-.6-.6c-.4.4-1.1.6-1.8.6s-1.4-.2-1.8-.6a.4.4 0 1 0-.6.6Z',
 wikipedia:'M2.2 5.2h4.2v1.2h-1l2.7 7.7 1.8-4.4-1.2-3.3h-1V5.2h4.1v1.2h-1l1.2 3.3 1.4-3.3h-1.1V5.2h4v1.2h-1.1l-1.9 4.5 1.8 4.6 2.8-7.9h-1.1V5.2h4v1.2h-1.2l-4.2 12.1h-1.3l-2.2-5.7-2.4 5.7H7.6L3.4 6.4H2.2V5.2Z'
};
function icon(key){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 p.setAttribute('d',art[key]||logos[key]||art.spark);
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
try{localStorage.removeItem('blockScripts');localStorage.removeItem('kase_js_guard_v1')}catch{}
const SESSION_BACKUP_KEY='kase_last_session_backup';
const RESTORE_ONCE_KEY='kase_restore_once';
const CLOSED_TABS_KEY='kase_closed_tabs';
let volatileHistory=read('volatileHistory',false);
function save(k,d){
 if(volatileHistory&&(k==='visits'||k==='searches'||k==='lastSession'||k===SESSION_BACKUP_KEY||k===RESTORE_ONCE_KEY||k===CLOSED_TABS_KEY||k==='domainZooms'))return;
 try{localStorage.setItem(k,JSON.stringify(d))}catch{notify(tr('Could not save changes'))}}
const _wryIpc=window.ipc;
const bridge=_wryIpc||window.chrome?.webview;
function send(...args){
 if(!_wryIpc){bridge?.postMessage(args.join('\t'));return}
 const cmd=args[0];
 let payload={cmd};
 if(cmd==='go'||cmd==='private'||cmd==='compat')payload={cmd,id:+args[1],url:String(args[2]||''),bg:!!args[3]};
 else if(cmd==='back'||cmd==='next')payload={cmd,id:+args[1],fromMouse:!!args[2]};
 else if(cmd==='activate'||cmd==='show'||cmd==='close'||cmd==='reload'||cmd==='stop')payload={cmd,id:+args[1]};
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
 else if(cmd==='import-run')payload={cmd,browser:String(args[1]||''),bookmarks:!!args[2],history:!!args[3],tabs:!!args[4],extensions:Array.isArray(args[5])?args[5]:[]};
 else if(cmd==='ext-toggle')payload={cmd,id:String(args[1]||''),enabled:!!args[2]};
 else if(cmd==='ext-remove')payload={cmd,id:String(args[1]||'')};
 else if(cmd==='export-bookmarks')payload={cmd,items:args[1]||[]};
 else if(cmd==='update-check')payload={cmd,source:String(args[1]||'')};
 else if(cmd==='update-install')payload={cmd,url:String(args[1]||''),sha256:String(args[2]||'')};
 else if(cmd==='update-restart')payload={cmd};
 else if(cmd==='overlay-toast')payload={cmd,text:String(args[1]||'')};
 else if(cmd==='overlay-perm')payload={cmd,seq:+args[1],origin:String(args[2]||''),kind:+args[3],label:String(args[4]||''),private:!!args[5],once:String(args[6]||''),allow:String(args[7]||''),block:String(args[8]||'')};
 else if(cmd==='overlay-hide')payload={cmd,kind:String(args[1]||'all')};
 else if(cmd==='overlay-tone')payload={cmd,tone:String(args[1]||'moon'),accent:String(args[2]||'')};
 else if(cmd==='overlay-motion')payload={cmd,on:!!args[1]};
 else if(cmd==='custom-bg-set')payload={cmd,data:String(args[1]||'')};
 else if(cmd==='custom-bg-reset')payload={cmd};
 else if(cmd==='autostart-set')payload={cmd,enabled:!!args[1]};
 else if(cmd==='set-default-browser')payload={cmd};
 else if(cmd==='config-fps')payload={cmd,fps:String(args[1]||'30')};
 else if(cmd==='config-discard')payload={cmd,mins:+args[1]};
 else if(cmd==='config-sleep')payload={cmd,mins:args[1],exceptions:args[2]};
 else if(cmd==='config-oled')payload={cmd,enabled:!!args[1]};
 else if(cmd==='session-save')payload=Object.assign({cmd},args[1]||{});
 else if(cmd==='volatile-history')payload={cmd,enabled:!!args[1]};
 else if(cmd==='shield-set')payload=Object.assign({cmd},args[1]||{});
 else if(cmd==='shield-toggle-site')payload={cmd,host:String(args[1]||''),reload:args[2]!==false};
 else if(cmd==='discard')payload={cmd,id:+args[1]};
 else if(cmd==='pin')payload={cmd,id:+args[1],pinned:+args[2]};
 else if(cmd==='overlay-suggest')payload={cmd,left:+args[1],top:+args[2],width:+args[3],title:String(args[4]||''),items:Array.isArray(args[5])?args[5]:[],pick:+args[6],seq:+args[7]};
 else if(cmd==='overlay-suggest-pick')payload={cmd,pick:+args[1]};
 else if(cmd==='copy-text')payload={cmd,text:String(args[1]||'')};
 else if(cmd==='clipboard-read')payload={cmd,req:String(args[1]||'')};
 else if(cmd==='get_settings')payload={cmd:'get_settings'};
 else if(cmd==='update_settings')payload=Object.assign({cmd:'update_settings'},args[1]&&typeof args[1]==='object'?args[1]:{});
 else if(cmd==='pick_download_folder')payload={cmd:'pick_download_folder'};
 else if(cmd==='open_download_in_folder')payload={cmd:'open_download_in_folder',id:+args[1],scope:+args[2]||0};
 else if(cmd==='retry_download')payload={cmd:'retry_download',id:+args[1],scope:+args[2]||0};
 else if(cmd==='get_downloads_history')payload={cmd:'get_downloads_history'};
 else if(cmd==='remove_download_history_item')payload={cmd:'remove_download_history_item',id:+args[1]};
 else if(cmd==='clear_downloads_history')payload={cmd:'clear_downloads_history'};
 else if(cmd==='open_download_history_item')payload={cmd:'open_download_history_item',id:+args[1],mode:+args[2]||2};
 else if(cmd==='retry_download_history_item')payload={cmd:'retry_download_history_item',id:+args[1]};
 else if(cmd==='get_site_info')payload={cmd:'get_site_info',tabId:+args[1]||0};
 else if(cmd==='set_site_permission')payload={cmd:'set_site_permission',origin:String(args[1]||''),permission:String(args[2]||''),state:String(args[3]||'ask')};
 else if(cmd==='reset_site_permissions')payload={cmd:'reset_site_permissions',origin:String(args[1]||'')};
 else if(cmd==='clear_site_data')payload={cmd:'clear_site_data',origin:String(args[1]||''),host:String(args[2]||'')};
 else if(cmd==='allow_cert_host')payload={cmd:'allow_cert_host',id:+args[1]||0,host:String(args[2]||''),url:String(args[3]||'')};
 try{_wryIpc.postMessage(JSON.stringify(payload))}catch{}
}
const engines={Google:'https://www.google.com/search?q=',DuckDuckGo:'https://duckduckgo.com/?q=',Startpage:'https://www.startpage.com/sp/search?query=',Qwant:'https://www.qwant.com/?q=',Bing:'https://www.bing.com/search?q=',Yandex:'https://ya.ru/search/?text='};
const ENGINE_LOGOS={
 Google:[{d:'M12 2.2A9.8 9.8 0 1 0 21.64 10.25H12v3.6h5.6A5.9 5.9 0 1 1 16.38 8.05l2.9-2.61A9.8 9.8 0 0 0 12 2.2Z'}],
 DuckDuckGo:[
  {d:'M9.5 3.1c.9 0 1.6.5 2 1.2 1-.2 2.1 0 3 .7 1.3 1 2 2.5 2 4.2 0 .5-.1 1-.2 1.4 1.6.1 3.7.5 4.8 1.2.7.4.9 1.1.7 1.7-.3.8-1.4 1.2-3 1.2-1.1 0-2.3-.2-3.3-.4-.4.9-.9 1.6-1.4 2.3H7.4c-1.8-1.2-3-3.4-3-6 0-3.3 2-5.9 4.5-6.7-.2-.5.1-.8.6-.8ZM12.5 7.5a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 1 0 0-2.5Z',rule:'evenodd'},
  {d:'M7.3 17.8l3.7 1.8 3.7-1.8v3.6L11 19.6l-3.7 1.8Z'}
 ],
 Startpage:[{d:'M17.8 6.9A6.9 6.9 0 0 0 12 4C8.4 4 5.7 6.1 5.7 9c0 2.7 2 4 5.3 4.7l1.8.4c1.9.4 2.7 1 2.7 2 0 1.2-1.2 2.1-3.1 2.1-1.9 0-3.4-.7-4.5-1.9l-2.3 2.2A9.2 9.2 0 0 0 12.3 21c4 0 6.8-2.2 6.8-5.3 0-2.7-1.9-4.1-5.4-4.9l-1.8-.4c-1.8-.4-2.6-.9-2.6-1.8 0-1.1 1.1-1.9 2.8-1.9 1.5 0 2.7.5 3.6 1.5l2.1-1.3Z'}],
 Qwant:[
  {d:'M11.2 3a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 1 0 0-16.4ZM11.2 6.6a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 1 0 0-9.2Z',rule:'evenodd'},
  {d:'M14.7 14.4l6.5 4.9-2.2 2.2-5.4-5.4Z'}
 ],
 Bing:[
  {d:'M5.2 2.6l4.2 1.5v11.9l-4.2 2.9V2.6Z'},
  {d:'M10.8 8.3l8 2.8v4.6L9.4 21.3l-4.2-2.4 9.5-5.3-3.9-1.7V8.3Z'}
 ],
 Yandex:[{d:'M4.8 3h3.9L12 10.5 15.3 3h3.9l-5.4 11.2V21h-3.6v-6.8L4.8 3Z'}]
};
function engineLogo(key){
 const paths=ENGINE_LOGOS[key];
 if(!paths){const fb=icon('search');fb.classList.add('engLogo');return fb}
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');
 svg.setAttribute('width','16');
 svg.setAttribute('height','16');
 svg.setAttribute('aria-hidden','true');
 svg.classList.add('engLogo');
 for(const item of paths){
  const p=document.createElementNS(svg.namespaceURI,'path');
  p.setAttribute('d',item.d);
  p.setAttribute('fill','currentColor');
  p.setAttribute('stroke','none');
  if(item.rule)p.setAttribute('fill-rule',item.rule);
  svg.append(p)
 }
 return svg
}
const defaults=[
  ['YouTube','https://www.youtube.com/','youtube'],
  ['GitHub','https://github.com/','github'],
  ['Reddit','https://www.reddit.com/','reddit'],
  ['Wikipedia','https://www.wikipedia.org/','wikipedia']
];
const DEFAULT_HOME={
  homePos:'left',
  bgMode:'avatar',
  activeAvatar:'nova',
  oledBlack:true,
  bgGradient:{style:'solid',c1:'#000000',c2:'#000000',preset:'obsidian'},
  novaOutfit:'default',
  zoom:'normal',
  corner:'tr',
  searchSize:'normal',
  zone:'local',
  showClock:true,
  clockFont:'sans',
  showHomeSearch:true,
  homeScale:100,
  homeScaleAuto:false,
  engine:'Google'
};
const KASE_AVATARS={
  nova:{id:'nova',label:'Nova',src:'avatars/nova.webp',anim:'avatars/nova_anim.webp',w:864,h:1152}
};
const HOME_CHARACTER_CONFIG={
  defaultVisible:true,
  eyesMode:'kase-vector', // 'kase-vector' | 'image'
  activeAvatar:'nova',
  portraitSrc:'avatars/nova.webp',
  portraitAnimSrc:'avatars/nova_anim.webp',
  updatesEyes:{src:'avatars/nova.webp',scale:2,offsetX:-1090,offsetY:-390}
};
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
  const bad=new Set(['fbclid','gclid','dclid','gbraid','wbraid','msclkid','yclid','mc_cid','mc_eid','igshid','twclid','ttclid','li_fat_id','epik','mkt_tok','vero_id','_hsenc','_hsmi','oly_enc_id','oly_anon_id','ref_src','ref_url','spm']);
  const h=u.hostname.toLowerCase().replace(/\.+$/,'');
  const stripSi=h==='youtube.com'||h.endsWith('.youtube.com')||h==='youtu.be'||h==='open.spotify.com';
  let changed=false;
  for(const k of [...u.searchParams.keys()]){
   const kl=k.toLowerCase();
   if(kl.startsWith('utm_')||bad.has(kl)||(kl==='si'&&stripSi)){u.searchParams.delete(k);changed=true}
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
 btn.dataset.count=(!disabled&&count>0)?(count>999?'999+':String(count)):'0';
 btn.title=disabled
  ?t3('KASE Shield disattivato','KASE Shield off','KASE Shield отключён')
  :t3('KASE Shield · '+count+' bloccati su questa pagina','KASE Shield · '+count+' blocked on this page','KASE Shield · заблокировано: '+count);
 const livePage=$('shieldPageCount'),liveTot=$('shieldTotalCount');
 if(livePage)livePage.textContent=String(count);
 if(liveTot)liveTot.textContent=String(shieldState.totalBlocked||0)
}
let quick=read('quick',defaults.slice()),marks=read('marks',[]),engine=read('engine','Google'),motion=fpsMode!=='off'&&read('motion',!matchMedia('(prefers-reduced-motion: reduce)').matches),showClock=read('clock',true),showHomeSearch=read('showHomeSearch',true)!==false;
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
$('showIntro').checked=read('showIntro',false)===true;
function setIntro(show){
 const on=!!show;
 $('showIntro').checked=on;
 const si=$('introSettingToggle');
 if(si)si.checked=on;
 save('showIntro',on)
}
$('showIntro').onchange=e=>setIntro(e.target.checked);
if(!$('showIntro').checked||matchMedia('(prefers-reduced-motion: reduce)').matches)skipIntro();
else{
 intro.addEventListener('animationend',e=>{if(e.target===intro)skipIntro()});
 for(const type of ['pointerdown','keydown'])document.addEventListener(type,skipIntro,{capture:true,once:true});
 introTimer=setTimeout(skipIntro,1550)
}
const HEX_RE=/^#[0-9a-fA-F]{6}$/;
const TONE_PALETTES={
  moon:{accent:'#f6f7fb',glow:'184,190,224'},
  ice:{accent:'#b4dcff',glow:'73,157,255'},
  iris:{accent:'#dcbeff',glow:'155,102,255'},
  rose:{accent:'#ffbacd',glow:'241,83,133'}
};
const BG_PRESETS=[
  {id:'obsidian',label:'Obsidian',style:'gradient',c1:'#16161d',c2:'#050507'},
  {id:'graphite',label:'Graphite',style:'gradient',c1:'#232329',c2:'#0a0a0d'},
  {id:'midnight',label:'Midnight',style:'gradient',c1:'#111a2c',c2:'#05070c'},
  {id:'plum',label:'Plum',style:'gradient',c1:'#221329',c2:'#07040a'},
  {id:'pine',label:'Pine',style:'gradient',c1:'#10211c',c2:'#040907'}
];
function validCustomBgPreset(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const style=raw.style==='solid'?'solid':'gradient';
 const c1=(typeof raw.c1==='string'&&HEX_RE.test(raw.c1))?raw.c1.toLowerCase():null;
 const c2=(typeof raw.c2==='string'&&HEX_RE.test(raw.c2))?raw.c2.toLowerCase():'#050507';
 if(!c1)return null;
 return {style,c1,c2}
}
function parseHexRgb(hex){
 if(typeof hex!=='string'||!HEX_RE.test(hex))return null;
 const n=parseInt(hex.slice(1),16);
 return {r:(n>>16)&255,g:(n>>8)&255,b:n&255}
}
function rgbToHsv(r,g,b){
 r/=255;g/=255;b/=255;
 const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
 let h=0,s=max===0?0:d/max,v=max;
 if(d>0){
   if(max===r)h=((g-b)/d+(g<b?6:0))/6;
   else if(max===g)h=((b-r)/d+2)/6;
   else h=((r-g)/d+4)/6;
 }
 return {h:Math.round(h*360)%360,s,v}
}
function hsvToHex(h,s,v){
 h=((Number(h)||0)%360+360)%360;
 s=Math.max(0,Math.min(1,Number(s)||0));
 v=Math.max(0,Math.min(1,Number(v)||0));
 const c=v*s,x=c*(1-Math.abs((h/60)%2-1)),m=v-c;
 let r=0,g=0,b=0;
 if(h<60){r=c;g=x}else if(h<120){r=x;g=c}else if(h<180){g=c;b=x}
 else if(h<240){g=x;b=c}else if(h<300){r=x;b=c}else{r=c;b=x}
 const toH=n=>Math.max(0,Math.min(255,Math.round((n+m)*255))).toString(16).padStart(2,'0');
 return '#'+toH(r)+toH(g)+toH(b)
}
const _graphemeSeg=typeof Intl?.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
function sliceGraphemes(str,max=2){
 const s=String(str||'').trim();
 if(!s)return '';
 if(_graphemeSeg)return [..._graphemeSeg.segment(s)].slice(0,max).map(x=>x.segment).join('');
 return [...s].slice(0,max).join('')
}
function hexLum(hex){
 const rgb=parseHexRgb(hex);if(!rgb)return 0;
 const lin=c=>{const s=c/255;return s<=0.03928?s/12.92:Math.pow((s+0.055)/1.055,2.4)};
 return 0.2126*lin(rgb.r)+0.7152*lin(rgb.g)+0.0722*lin(rgb.b)
}
function isLightHomeBg(cfg){
 if(!cfg||typeof cfg!=='object')return false;
 const c1=(typeof cfg.c1==='string'&&HEX_RE.test(cfg.c1))?cfg.c1:'#16161d';
 const c2=(typeof cfg.c2==='string'&&HEX_RE.test(cfg.c2))?cfg.c2:'#050507';
 const lum=cfg.style==='solid'?hexLum(c1):(hexLum(c1)+hexLum(c2))/2;
 return lum>0.45
}
function contrastInk(hex){
 const rgb=parseHexRgb(hex);if(!rgb)return '#08080b';
 const lin=c=>{const s=c/255;return s<=0.03928?s/12.92:Math.pow((s+0.055)/1.055,2.4)};
 const lum=0.2126*lin(rgb.r)+0.7152*lin(rgb.g)+0.0722*lin(rgb.b);
 return lum>0.36?'#08080b':'#f8f8fb'
}
function hoverShade(hex){
 const rgb=parseHexRgb(hex);if(!rgb)return '#dcdce4';
 const ink=contrastInk(hex);
 const adj=c=>ink==='#08080b'?c*0.88:c+(255-c)*0.18;
 const toH=v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0');
 return '#'+toH(adj(rgb.r))+toH(adj(rgb.g))+toH(adj(rgb.b))
}
function buildHomeBgValue(cfg){
 const style=cfg&&cfg.style==='solid'?'solid':'gradient';
 const c1=(cfg&&typeof cfg.c1==='string'&&HEX_RE.test(cfg.c1))?cfg.c1.toLowerCase():'#16161d';
 const c2=(cfg&&typeof cfg.c2==='string'&&HEX_RE.test(cfg.c2))?cfg.c2.toLowerCase():'#050507';
 return style==='solid'?c1:`linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`
}
function validBgGradient(raw){
 const def={...DEFAULT_HOME.bgGradient};
 if(!raw||typeof raw!=='object')return def;
 const style=raw.style==='solid'?'solid':'gradient';
 const c1=(typeof raw.c1==='string'&&HEX_RE.test(raw.c1))?raw.c1.toLowerCase():def.c1;
 const c2=(typeof raw.c2==='string'&&HEX_RE.test(raw.c2))?raw.c2.toLowerCase():def.c2;
 const preset=raw.preset==='saved'?'saved':(typeof raw.preset==='string'&&BG_PRESETS.some(p=>p.id===raw.preset)?raw.preset:'custom');
 return {style,c1,c2,preset}
}
function validQuickIcon(ic){
 if(!ic||typeof ic!=='object')return null;
 if(ic.type==='image'&&typeof ic.data==='string'&&/^data:image\/(webp|png);base64,[A-Za-z0-9+/=]+$/.test(ic.data)&&ic.data.length<=44000){
   return {type:'image',data:ic.data}
 }
 if(ic.type==='text'&&typeof ic.value==='string'){
   const v=sliceGraphemes(ic.value,2);
   return v?{type:'text',value:v}:null
 }
 return null
}
function normalizeHostKey(raw){
 const s=String(raw||'').trim().toLowerCase().replace(/\.+$/,'');
 return s.startsWith('www.')&&s.slice(4).includes('.')?s.slice(4):s
}
const liveFavicons=new Map();
const TWO_PART_TLDS=new Set(['co.uk','org.uk','ac.uk','gov.uk','com.au','net.au','org.au','co.jp','ne.jp','or.jp','com.br','com.mx','co.kr','com.tw','com.hk','com.sg','com.tr','com.ar','co.nz','co.za','co.in','com.cn','com.ua','com.pl','co.il']);
function rootDomainOf(rawHost){
 const h=normalizeHostKey(rawHost);
 if(!h||h==='localhost'||/^\d+(?:\.\d+){3}$/.test(h)||h.includes(':'))return h;
 const parts=h.split('.').filter(Boolean);
 if(parts.length<=2)return h;
 const last2=parts.slice(-2).join('.');
 if(TWO_PART_TLDS.has(last2)&&parts.length>=3)return parts.slice(-3).join('.');
 return last2
}
const CDN_FAVICON_ALIASES=[
 ['githubusercontent.com','github.com'],
 ['githubassets.com','github.com'],
 ['googleusercontent.com','google.com'],
 ['ggpht.com','google.com'],
 ['gstatic.com','google.com'],
 ['twimg.com','x.com'],
 ['ytimg.com','youtube.com'],
 ['googlevideo.com','youtube.com'],
 ['redd.it','reddit.com'],
 ['redditmedia.com','reddit.com'],
 ['redditstatic.com','reddit.com'],
 ['fbcdn.net','facebook.com'],
 ['cdninstagram.com','instagram.com'],
 ['discordapp.com','discord.com'],
 ['discordapp.net','discord.com'],
 ['wikimedia.org','wikipedia.org'],
 ['media-amazon.com','amazon.com'],
 ['ssl-images-amazon.com','amazon.com'],
 ['sstatic.net','stackoverflow.com'],
 ['mzstatic.com','apple.com'],
 ['nflxext.com','netflix.com'],
 ['scdn.co','spotify.com'],
 ['twitchcdn.net','twitch.tv'],
 ['steamstatic.com','steampowered.com']
];
function cdnFaviconAlias(rawHost){
 const h=normalizeHostKey(rawHost);
 if(!h)return '';
 for(const [sfx,target] of CDN_FAVICON_ALIASES){
   if(h===sfx||h.endsWith('.'+sfx))return target
 }
 return ''
}
function effectiveBrandHost(rawHost){
 const h=normalizeHostKey(rawHost);
 return cdnFaviconAlias(h)||h
}
function neutralTabIcon(){
 const svg=icon('tabNeutral');
 svg.classList.add('tabNeutral');
 return svg
}
function faviconCandidateChain(rawHost,privTab=false,tabFav='',tabFavHost=''){
 const out=[];
 const push=u=>{if(u&&!out.includes(u))out.push(u)};
 const host=normalizeHostKey(rawHost);
 const savedHost=normalizeHostKey(tabFavHost);
 const sameOriginFav=!!tabFav&&(!savedHost||!host||savedHost===host||effectiveBrandHost(savedHost)===effectiveBrandHost(host));
 // Se la favicon della scheda appartiene già all'host corrente (o stesso brand/CDN), usala subito per prima.
 if(sameOriginFav)push(tabFav);
 if(!privTab){
   const pushHost=h=>{
     if(!h)return;
     const live=liveFavicons.get(h);
     if(live)push(live);
     push('favicon?host='+encodeURIComponent(h))
   };
   if(host){
     const alias=cdnFaviconAlias(host);
     if(alias&&alias!==host)pushHost(alias);
     pushHost(host);
     if(savedHost&&savedHost!==host&&savedHost!==alias)pushHost(savedHost);
     const root=rootDomainOf(host);
     if(root&&root!==host&&root!==alias&&root!==savedHost)pushHost(root)
   }else if(savedHost){
     pushHost(savedHost)
   }
 }
 // Sticky favicon: se il nuovo host/redirect/CDN non ha alcuna icona, mantieni l'ultima favicon valida della scheda.
 if(tabFav&&!sameOriginFav)push(tabFav);
 return out
}
const darkFaviconCache=new Map();
let _favProbeCanvas=null,_favProbeCtx=null;
function boostDarkFavicon(img){
 if(!img||img.tagName!=='IMG'||!img.complete||!img.naturalWidth)return;
 const key=img.currentSrc||img.src||'';
 if(!key){img.classList.remove('kase-favicon-dark-boost');return}
 if(darkFaviconCache.has(key)){
   img.classList.toggle('kase-favicon-dark-boost',darkFaviconCache.get(key));
   return
 }
 try{
   if(!_favProbeCanvas){
     _favProbeCanvas=document.createElement('canvas');
     _favProbeCanvas.width=16;_favProbeCanvas.height=16;
     _favProbeCtx=_favProbeCanvas.getContext('2d',{willReadFrequently:true})
   }
   if(!_favProbeCtx)return;
   _favProbeCtx.clearRect(0,0,16,16);
   _favProbeCtx.drawImage(img,0,0,16,16);
   const data=_favProbeCtx.getImageData(0,0,16,16).data;
   let count=0,lumSum=0,chromaSum=0;
   for(let i=0;i<data.length;i+=4){
     const a=data[i+3];
     if(a<40)continue;
     const r=data[i],g=data[i+1],b=data[i+2];
     lumSum+=0.2126*r+0.7152*g+0.0722*b;
     chromaSum+=Math.max(r,g,b)-Math.min(r,g,b);
     count++
   }
   const isDarkMono=count>=4&&(lumSum/count)<60&&(chromaSum/count)<28;
   if(darkFaviconCache.size>400)darkFaviconCache.clear();
   darkFaviconCache.set(key,isDarkMono);
   img.classList.toggle('kase-favicon-dark-boost',isDarkMono)
 }catch{
   img.classList.remove('kase-favicon-dark-boost')
 }
}
function loadFaviconChain(img,candidates,onAllFail,onLoaded){
 let idx=0;
 const next=()=>{
   if(idx>=candidates.length){onAllFail?.();return}
   img.classList.remove('kase-favicon-dark-boost');
   img.src=candidates[idx++]
 };
 img.onload=()=>{
   const w=img.naturalWidth||0,h=img.naturalHeight||0;
   if(w<8||h<8){next();return}
   boostDarkFavicon(img);
   onLoaded?.()
 };
 img.onerror=next;
 next()
}
let activeSettingsSection=0;
let tone=read('tone','moon'),zoom=read('zoom','normal'),power=read('wind','1');
let colorMode=read('colorMode',false)===true;
let monoFavicons=read('monoFavicons',false)===true;
let customAccent=(()=>{const v=read('customAccent','');return typeof v==='string'&&HEX_RE.test(v)?v.toLowerCase():''})();
let ambientTint=read('ambientTint',false)===true;
let oledBlack=read('oledBlack',DEFAULT_HOME.oledBlack)===true;
let bgMode=(()=>{
 const raw=read('bgMode',null);
 if(raw==='luna')return 'avatar';
 if(['avatar','custom','color'].includes(raw))return raw;
 return read('hasCustomBg',false)===true?'custom':DEFAULT_HOME.bgMode
})();
let activeAvatar=(()=>{
 const raw=read('activeAvatar',DEFAULT_HOME.activeAvatar);
 return Object.hasOwn(KASE_AVATARS,raw)?raw:'nova'
})();
HOME_CHARACTER_CONFIG.activeAvatar=activeAvatar;
let bgGradient=validBgGradient(read('bgGradient',null));
let customBgPreset=validCustomBgPreset(read('customBgPreset',null));
if(bgGradient.preset==='saved'&&!customBgPreset)bgGradient.preset='custom';
let homePos=(()=>{const v=read('homePos',null);return v==='bottom'?'right':(['right','left','center'].includes(v)?v:DEFAULT_HOME.homePos)})();
if(!read('v071_nova_init',false)){
 bgMode='avatar';activeAvatar='nova';homePos='left';oledBlack=true;
 HOME_CHARACTER_CONFIG.activeAvatar='nova';
 save('bgMode',bgMode);save('activeAvatar',activeAvatar);save('homePos',homePos);save('oledBlack',oledBlack);
 save('v071_nova_init',true);
}
function validHomeScale(v){
 if(v===null||v===undefined||v===''||typeof v==='boolean')return 100;
 const n=Number(v);
 return Number.isFinite(n)?Math.max(60,Math.min(140,Math.round(n/5)*5)):100
}
let homeScale=validHomeScale(read('homeScale',100));
let homeScaleAuto=read('homeScaleAuto',false)===true;
function validCustomBgDim(v){
 if(v===null||v===undefined||v===''||typeof v==='boolean')return 35;
 const n=Number(v);
 return Number.isFinite(n)?Math.max(0,Math.min(85,Math.round(n/5)*5)):35
}
let customBgDim=validCustomBgDim(read('customBgDim',35));
function applyCustomBgDim(){
 document.documentElement.style.setProperty('--custom-bg-dim',(customBgDim/100).toFixed(2))
}
applyCustomBgDim();
function effectiveHomeScale(){
 if(homeScaleAuto){
   const sw=(window.screen&&window.screen.width)||innerWidth||1920;
   const sh=(window.screen&&window.screen.height)||innerHeight||1080;
   const iw=innerWidth||sw,ih=innerHeight||sh;
   if((sw>=2400&&sh>=1350)||(iw>=2200&&ih>=1220))return 1.0;
   return Math.max(0.72,Math.min(1.0,Math.min(iw/2560,ih/1440)))
 }
 return homeScale/100
}
function applyHomeScale(){
 document.documentElement.style.setProperty('--home-scale',effectiveHomeScale().toFixed(3))
}
const MAX_QUICK=10;
const HOME_FONTS=[
  {id:'sans',label:'Sans'},
  {id:'air',label:'Air'},
  {id:'geo',label:'Geo'},
  {id:'soft',label:'Soft'},
  {id:'serif',label:'Serif'},
  {id:'italic',label:'Italic'},
  {id:'mono',label:'Mono'},
  {id:'fluid',label:'Fluid'}
];
const HOME_FONT_IDS=HOME_FONTS.map(f=>f.id);
function fontPickerGrid(activeId,onPick){
 const grid=el('div','','fontGrid');
 grid.setAttribute('role','group');
 for(const f of HOME_FONTS){
   const fb=button(f.label,()=>{
     onPick(f.id);
     for(const n of grid.children){
       const act=n===fb;
       n.classList.toggle('active',act);
       n.setAttribute('aria-pressed',String(act))
     }
   },activeId===f.id?'active':'');
   fb.dataset.fontPreview=f.id;
   fb.setAttribute('aria-pressed',String(activeId===f.id));
   grid.append(fb)
 }
 return grid
}
function validHomeText(raw){
 const d={enabled:false,text:'',orient:'horizontal',font:'serif',size:42,opacity:45,x:18,y:50,locked:false};
 if(!raw||typeof raw!=='object')return d;
 const lines=String(raw.text??'').replace(/\r\n?/g,'\n').split('\n').slice(0,6).join('\n').slice(0,450);
 const n=(v,lo,hi,fb)=>{if(v===null||v===undefined||v===''||typeof v==='boolean')return fb;const num=Number(v);return Number.isFinite(num)?Math.max(lo,Math.min(hi,num)):fb};
 return {
   enabled:raw.enabled===true,
   text:lines,
   orient:raw.orient==='vertical'?'vertical':'horizontal',
   font:HOME_FONT_IDS.includes(raw.font)?raw.font:'serif',
   size:Math.round(n(raw.size,16,96,42)),
   opacity:Math.round(n(raw.opacity,10,100,45)),
   x:Math.round(n(raw.x,4,96,18)*100)/100,
   y:Math.round(n(raw.y,6,94,50)*100)/100,
   locked:raw.locked===true
 }
}
let homeText=validHomeText(read('homeText',null));
function saveHomeText(){save('homeText',homeText);applyHomeText()}
function applyHomeText(){
 const root=document.documentElement;
 const visible=!!(homeText.enabled&&homeText.text.trim().length>0);
 root.dataset.homeText=visible?'1':'0';
 root.dataset.htOrient=homeText.orient;
 root.dataset.htFont=homeText.font;
 root.dataset.htLocked=homeText.locked?'1':'0';
 root.style.setProperty('--ht-size',homeText.size+'px');
 root.style.setProperty('--ht-opacity',(homeText.opacity/100).toFixed(2));
 root.style.setProperty('--ht-x',homeText.x.toFixed(2)+'%');
 root.style.setProperty('--ht-y',homeText.y.toFixed(2)+'%');
 const elHt=$('homeText');
 if(elHt){
   elHt.textContent=homeText.text;
   elHt.hidden=!visible
 }
}
function bindHomeTextDrag(){
 const elHt=$('homeText');
 if(!elHt||elHt.dataset.dragBound==='1')return;
 elHt.dataset.dragBound='1';
 elHt.addEventListener('pointerdown',e=>{
   if(e.button!==0||homeText.locked||!homeText.enabled)return;
   const mainEl=document.querySelector('main');
   if(!mainEl)return;
   const rect=mainEl.getBoundingClientRect();
   if(rect.width<50||rect.height<50)return;
   e.preventDefault();e.stopPropagation();
   elHt.classList.add('dragging');
   try{elHt.setPointerCapture(e.pointerId)}catch{}
   const move=ev=>{
     const px=((ev.clientX-rect.left)/rect.width)*100;
     const py=((ev.clientY-rect.top)/rect.height)*100;
     homeText.x=Math.round(Math.max(4,Math.min(96,px))*100)/100;
     homeText.y=Math.round(Math.max(6,Math.min(94,py))*100)/100;
     document.documentElement.style.setProperty('--ht-x',homeText.x.toFixed(2)+'%');
     document.documentElement.style.setProperty('--ht-y',homeText.y.toFixed(2)+'%')
   };
   const end=()=>{
     elHt.classList.remove('dragging');
     elHt.removeEventListener('pointermove',move);
     elHt.removeEventListener('pointerup',end);
     elHt.removeEventListener('pointercancel',end);
     saveHomeText()
   };
   elHt.addEventListener('pointermove',move);
   elHt.addEventListener('pointerup',end);
   elHt.addEventListener('pointercancel',end)
 });
 elHt.addEventListener('dblclick',e=>{
   if(homeText.locked||!homeText.enabled)return;
   e.preventDefault();e.stopPropagation();
   const r=elHt.getBoundingClientRect();
   openHomeTextEditor(r.left+r.width/2,r.bottom+10)
 })
}
let htEditorEl=null,homeMenuEl=null;
function closeHomeMenu(){if(homeMenuEl){homeMenuEl.hidden=true;homeMenuEl.replaceChildren()}}
function closeHomeTextEditor(){if(htEditorEl){htEditorEl.hidden=true;htEditorEl.replaceChildren()}}
function openHomeTextEditor(anchorX=null,anchorY=null){
 closeAddrMenu();closeHomeMenu();hideFloat();
 if(modal.open){dismissPanel()}
 if(!htEditorEl){
   htEditorEl=el('div','','');htEditorEl.id='homeTextEditor';htEditorEl.setAttribute('role','dialog');
   htEditorEl.setAttribute('aria-label',t3('Testo fluttuante','Floating text','Плавающий текст'));
   htEditorEl.hidden=true;document.body.append(htEditorEl)
 }
 const head=el('div','','htEdHead');
 head.append(el('strong',t3('Testo fluttuante','Floating text','Плавающий текст')));
 const hBtns=el('div','','htEdHeadBtns');
 const closeBtn=button('',closeHomeTextEditor,'miniIconBtn');closeBtn.title=t3('Chiudi','Close','Закрыть');closeBtn.append(icon('x'));
 hBtns.append(closeBtn);head.append(hBtns);

 const area=el('textarea','','homeTextArea');
 area.maxLength=450;area.rows=5;
 area.placeholder=t3('Scrivi quello che vuoi…','Write anything…','Напишите что угодно…');
 area.value=homeText.text;
 area.oninput=()=>{
   const cleaned=area.value.replace(/\r\n?/g,'\n').split('\n').slice(0,6).join('\n').slice(0,450);
   if(area.value!==cleaned)area.value=cleaned;
   homeText.text=cleaned;
   homeText.enabled=cleaned.trim().length>0;
   saveHomeText();syncHtToggle()
 };

 const pills=el('div','','htEdPills');
 const oBar=el('div','','segBar two');
 for(const [k,lbl] of [['horizontal',t3('Orizz.','Horiz.','Гориз.')],['vertical',t3('Vert.','Vert.','Верт.')]]){
   const ob=button(lbl,()=>{homeText.orient=k;saveHomeText();for(const n of oBar.children)n.classList.toggle('active',n===ob)},homeText.orient===k?'active':'');
   oBar.append(ob)
 }
 const fGrid=fontPickerGrid(homeText.font,k=>{homeText.font=k;saveHomeText()});
 pills.append(oBar,fGrid);

 const sliders=el('div','','htEdSliders');
 const sRow=el('div','','htSliderRow'),sBadge=el('span',homeText.size+'px','htSliderBadge');
 const sInp=el('input');sInp.type='range';sInp.min='16';sInp.max='96';sInp.step='1';sInp.value=String(homeText.size);
 sInp.oninput=()=>{homeText.size=+sInp.value;sBadge.textContent=homeText.size+'px';saveHomeText()};
 sRow.append(el('span',t3('Dimensione','Size','Размер')),sBadge,sInp);
 const oRow=el('div','','htSliderRow'),oBadge=el('span',homeText.opacity+'%','htSliderBadge');
 const oInp=el('input');oInp.type='range';oInp.min='10';oInp.max='100';oInp.step='1';oInp.value=String(homeText.opacity);
 oInp.oninput=()=>{homeText.opacity=+oInp.value;oBadge.textContent=homeText.opacity+'%';saveHomeText()};
 oRow.append(el('span',t3('Opacità','Opacity','Прозрачность')),oBadge,oInp);
 sliders.append(sRow,oRow);

 const foot=el('div','','htEdFoot');
 const lockBtn=button('',()=>{
   homeText.locked=!homeText.locked;saveHomeText();paintLock()
 },'miniPill');
 const paintLock=()=>{
   lockBtn.classList.toggle('active',homeText.locked);
   lockBtn.replaceChildren(icon(homeText.locked?'lock':'unlock'),el('span',homeText.locked?t3('Bloccato','Locked','Заблок.'):t3('Blocca','Lock','Блок.')))
 };
 paintLock();
 const resetPos=button('',()=>{
   homeText.x=18;homeText.y=50;saveHomeText();syncResetPos()
 },'miniIconBtn');
 resetPos.title=t3('Ripristina posizione','Reset position','Сбросить позицию');
 resetPos.setAttribute('aria-label',resetPos.title);
 resetPos.append(icon('reopen'));
 const syncResetPos=()=>{resetPos.hidden=(homeText.x===18&&homeText.y===50)};
 syncResetPos();
 foot.append(lockBtn,resetPos);

 htEditorEl.replaceChildren(head,area,pills,sliders,foot);
 htEditorEl.hidden=false;
 const ew=htEditorEl.offsetWidth||320,eh=htEditorEl.offsetHeight||300;
 let left=Math.round((innerWidth-ew)/2),top=Math.round((innerHeight-eh)/2);
 if(Number.isFinite(anchorX)&&Number.isFinite(anchorY)&&anchorX!==null&&anchorY!==null){
   left=Math.round(anchorX-ew/2);
   top=Math.round(anchorY);
   if(top+eh>innerHeight-12){
     const above=Math.round(anchorY-eh-16);
     if(above>=12)top=above
   }
 }
 htEditorEl.style.left=Math.max(12,Math.min(innerWidth-ew-12,left))+'px';
 htEditorEl.style.top=Math.max(12,Math.min(innerHeight-eh-12,top))+'px';
 area.focus({preventScroll:true})
}
function syncHtToggle(){
 const t=$('homeTextToggle');
 if(t)t.checked=!!homeText.enabled
}
function openHomeMenu(x,y){
 closeAddrMenu();closeHomeTextEditor();hideFloat();
 if(!homeMenuEl){
   homeMenuEl=el('div','','');homeMenuEl.id='homeMenu';homeMenuEl.setAttribute('role','menu');homeMenuEl.hidden=true;
   document.body.append(homeMenuEl)
 }
 const active=!!(homeText.enabled&&homeText.text.trim().length>0);
 const lbl=active
   ?t3('Modifica testo','Edit text','Изменить текст')
   :t3('Aggiungi testo','Add text','Добавить текст');
 const b=button('',()=>{closeHomeMenu();openHomeTextEditor(x,y+8)});
 b.setAttribute('role','menuitem');
 b.append(el('span',lbl),icon('edit'));
 homeMenuEl.replaceChildren(b);
 homeMenuEl.hidden=false;
 const mw=homeMenuEl.offsetWidth||180,mh=homeMenuEl.offsetHeight||44;
 const fx=Math.max(8,Math.min(innerWidth-mw-8,x));
 const fy=Math.max(8,Math.min(innerHeight-mh-8,y));
 homeMenuEl.style.left=fx+'px';
 homeMenuEl.style.top=fy+'px';
 homeMenuEl.style.setProperty('--menu-ox',(fx<x-8?'right ':'left ')+(fy<y-8?'bottom':'top'))
}
let logOn=read('logOn',true),visits=volatileHistory?[]:read('visits',[]),closed=[],clearing=false;
const HOME_TAB={id:0,homeTab:true,url:'',title:'KASE',privateTab:false,updates:false,compat:false,pinned:true,muted:false,zoom:100,back:false,next:false,loading:false,draft:''};
const isHome=t=>t===HOME_TAB;
let tabs=[],id=0,current=HOME_TAB,timer;
let startSession=read('lastSession',null);
let cleanupFailure=false;
if(volatileHistory){
 // Load the prior test build's session once. Do not keep a persisted copy.
 try{for(const key of ['lastSession','visits','searches',SESSION_BACKUP_KEY,RESTORE_ONCE_KEY,CLOSED_TABS_KEY,'domainZooms'])localStorage.removeItem(key)}
 catch{cleanupFailure=true}
}
let onlyHTTPS=read('onlyHTTPS',true),hints=read('hints',true),undo=read('undo',true);
let readQueue=read('readList',[]),sessions=read('tabSets',[]);
const temporary=t=>!!(t.privateTab||t.compat);
const wikiHomeURL=()=>language==='it'?'https://it.wikipedia.org':language==='en'?'https://en.wikipedia.org':'https://ru.wikipedia.org';
const wikiURL=()=>language==='it'?'https://it.wikipedia.org/wiki/Special:Search?search=':language==='en'?'https://en.wikipedia.org/wiki/Special:Search?search=':'https://ru.wikipedia.org/wiki/Special:Search?search=';
const SEARCH_BANGS={
 '!yt':{name:'YouTube',domain:'youtube.com',home:'https://www.youtube.com',search:'https://www.youtube.com/results?search_query='},
 '!gh':{name:'GitHub',domain:'github.com',home:'https://github.com',search:'https://github.com/search?q='},
 '!w':{name:'Wikipedia',domain:'wikipedia.org',home:wikiHomeURL,search:wikiURL},
 '!r':{name:'Reddit',domain:'reddit.com',home:'https://www.reddit.com',search:'https://www.reddit.com/search/?q='},
 '!g':{name:'Google',domain:'google.com',home:'https://www.google.com',search:engines.Google},
 '!ya':{name:'Yandex',domain:'ya.ru',home:'https://ya.ru',search:engines.Yandex},
 '!ddg':{name:'DuckDuckGo',domain:'duckduckgo.com',home:'https://duckduckgo.com',search:engines.DuckDuckGo},
 '!mdn':{name:'MDN',domain:'developer.mozilla.org',home:'https://developer.mozilla.org',search:'https://developer.mozilla.org/it/search?q='},
 '!tr':{name:'Translate',domain:'translate.google.com',home:'https://translate.google.com',search:'https://translate.google.com/?sl=auto&tl=it&text='},
 '!maps':{name:'Maps',domain:'maps.google.com',home:'https://www.google.com/maps',search:'https://www.google.com/maps/search/'}
};
function parseSearchBang(input){
 const value=String(input||'').trim();
 const m=/^(![a-z]+)(?:\s+(.*))?$/i.exec(value);
 if(!m)return null;
 const key=m[1].toLowerCase();
 if(!Object.hasOwn(SEARCH_BANGS,key))return null;
 const def=SEARCH_BANGS[key];
 const query=(m[2]||'').trim();
 const rawBase=String(query?(typeof def.search==='function'?def.search():def.search):(typeof def.home==='function'?def.home():def.home));
 if(!/^https?:\/\//i.test(rawBase))return null;
 const url=query?rawBase+encodeURIComponent(query.toWellFormed()):rawBase;
 if(url.length>8000)return null;
 return {key,name:def.name,domain:def.domain,query,url,isHome:!query}
}
const modal=$('panel'),box=$('body');
let quickUndoTimer=0;
function clearQuickUndoToast(){
 clearTimeout(quickUndoTimer);quickUndoTimer=0;
 const t=$('toast');
 if(t&&t.classList.contains('has-action')){t.classList.remove('has-action');t.replaceChildren();t.hidden=true}
}
function showQuickUndoToast(entry,origIndex){
 clearTimeout(timer);clearTimeout(quickUndoTimer);
 const t=$('toast');
 if(!t)return;
 const label=el('span',t3('Rimosso «'+entry[0]+'»','Removed “'+entry[0]+'”','Удалено «'+entry[0]+'»'));
 const undoBtn=button(t3('Annulla','Undo','Отменить'),()=>{
   clearQuickUndoToast();
   if(!quick.some(q=>q[1]===entry[1])){
     if(quick.length>=MAX_QUICK)quick.push(entry);
     else quick.splice(Math.max(0,Math.min(origIndex,quick.length)),0,entry);
     save('quick',quick);
     renderQuick()
   }
 },'toastUndo');
 t.classList.add('has-action');
 t.replaceChildren(label,undoBtn);
 t.hidden=false;
 quickUndoTimer=setTimeout(clearQuickUndoToast,4500)
}
function removeQuickAt(index,onAfter=null){
 if(index<0||index>=quick.length)return;
 const [removed]=quick.splice(index,1);
 save('quick',quick);
 renderQuick();
 if(onAfter)onAfter();
 else if(modal.open)modal.close();
 if(removed)showQuickUndoToast(removed,index)
}
function notify(msg){if(_wryIpc){send('overlay-toast',String(msg||''));return}clearQuickUndoToast();clearTimeout(timer);$('toast').hidden=false;$('toast').textContent=msg;timer=setTimeout(()=>$('toast').hidden=true,2400)}
function toURL(input,search=true){
 const value=input.trim();
 if(!value||value.length>8000||/[\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(value))return '';
 const bang=search?parseSearchBang(value):null;
 if(bang)return bang.url;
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
function add(privateTab=false,updates=false,compat=false,downloadsPage=false){
 if(tabs.length>=100){notify(t3('Limite di 100 schede raggiunto','All 100 tabs are open','Открыто 100 вкладок'));return false}
 current={id:++id,url:'',privateTab,updates,downloadsPage:!!downloadsPage,compat,pinned:false,muted:false,zoom:100,title:updates?tr('Updates'):downloadsPage?tr('Downloads'):privateTab?tr('Incognito'):tr('New tab')};tabs.push(current);showTab();return true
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
 if(undo&&safeURL(t.url)&&!temporary(t)){closed=[{url:t.url,title:(t.title||'').slice(0,256)},...closed].slice(0,20);saveClosedTabs()}
 else if(!t.url&&t.returnUrl&&undo&&safeURL(t.returnUrl)&&!temporary(t)){closed=[{url:t.returnUrl,title:(t.returnTitle||hostname(t.returnUrl)).slice(0,256)},...closed].slice(0,20);saveClosedTabs()}
 closeEffect(t);tabShieldCounts.delete(t.id);privateShieldExceptions.delete(t.id);send('close',t.id);tabs.splice(i,1);deviceState();
 if(!tabs.length){const prevSaved=lastSaved;goHome(false);clearTimeout(snapTimer);snapTimer=0;if(!volatileHistory&&restoreOn&&prevSaved){lastSaved=prevSaved;try{localStorage.setItem('lastSession',prevSaved)}catch{}}return}
 snapshotNow();
 if(current===t){current=tabs[Math.min(i,tabs.length-1)];showTab()}else renderTabs()
}
const sessionCertAllowed=new Set();
function isCertIssue(issue){
 return !!(issue&&(issue.certError||issue.errType==='cert'||(issue.reason>=1&&issue.reason<=5)))
}
function isPageIssue(issue){
 return !!(issue&&!issue.crashed)
}
function networkReasonText(reason){
 const map={
   0:t3('Il sito ha inviato una risposta non valida o incompleta (ERR_INVALID_RESPONSE).','The site sent an invalid or incomplete response (ERR_INVALID_RESPONSE).','Сайт отправил некорректный ответ (ERR_INVALID_RESPONSE).'),
   6:t3('Errore imprevisto durante il caricamento della pagina.','Unexpected error while loading the page.','Неожиданная ошибка при загрузке страницы.'),
   7:t3('La richiesta è scaduta (timeout). Verifica la connessione e riprova.','The request timed out. Check your connection and try again.','Превышено время ожидания ответа.'),
   8:t3('Il sito ha inviato una risposta HTTP non valida (ERR_INVALID_RESPONSE).','The site sent an invalid HTTP response (ERR_INVALID_RESPONSE).','Сайт отправил недопустимый HTTP-ответ (ERR_INVALID_RESPONSE).'),
   10:t3('La connessione è stata reimpostata dal server.','The connection was reset by the server.','Соединение было сброшено сервером.'),
   11:t3('Impossibile connettersi al server.','Unable to connect to the server.','Не удалось подключиться к серверу.'),
   12:t3('Server non raggiungibile. Verifica la connessione internet.','Server unreachable. Check your internet connection.','Сервер недоступен. Проверьте подключение.'),
   13:t3('Impossibile risolvere l’indirizzo DNS del sito.','Could not resolve the site DNS address.','Не удалось найти DNS-адрес сайта.'),
   15:t3('Indirizzo del sito non trovato (DNS).','Site address not found (DNS).','Адрес сайта не найден (DNS).'),
   16:t3('Il sito non ha restituito una risposta valida (ERR_INVALID_RESPONSE).','The site did not return a valid response (ERR_INVALID_RESPONSE).','Сайт не вернул корректный ответ (ERR_INVALID_RESPONSE).')
 };
 return map[reason]||t3('Impossibile raggiungere la pagina richiesta. Verifica la connessione o riprova.','Unable to reach the requested page. Check your connection or try again.','Не удалось открыть страницу. Проверьте подключение и повторите попытку.')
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
 const activeErr=!current.updates&&!current.downloadsPage&&!!current.url&&isPageIssue(current.issue);
 mainEl.classList.toggle('tls-bg',activeErr);
 page.hidden=!activeErr;
 if(!activeErr){page.replaceChildren();return}
 const isCert=isCertIssue(current.issue);
 const host=hostname(current.url)||current.url;
 const reason=Number(current.issue?.reason)||0;
 const card=el('div','','tlsCard');
 const head=el('div','','tlsHead');
 const ic=el('div','','tlsIcon');ic.append(icon('alert'));
 head.append(ic,el('h2',isCert
   ?t3('Connessione non sicura','Connection not secure','Небезопасное соединение')
   :t3('Impossibile caricare la pagina','Unable to load page','Не удалось загрузить страницу')));
 const dom=el('div',host,'tlsDomain');
 const desc=el('p',isCert?tlsReasonText(reason||5):networkReasonText(reason));
 const acts=el('div','','tlsActions');
 if(isCert){
   if(current.back){
     acts.append(
       button(t3('Indietro','Go back','Назад'),()=>key('back'),'action primary'),
       button(t3('Torna alla Home','Back to Home','На главную'),()=>goHome(false),'action')
     )
   }else{
     acts.append(button(t3('Torna alla Home','Back to Home','На главную'),()=>goHome(false),'action primary'))
   }
 }else{
   acts.append(
     button(t3('Riprova','Retry','Повторить'),()=>{const u=current.url;if(u)navigate(u)},'action primary'),
     button(t3('Torna alla Home','Back to Home','На главную'),()=>goHome(false),'action')
   )
 }
 const det=el('details','','tlsDetails');
 const errCodeLabel=isCert
   ?(t3('Codice errore TLS/SSL: ','TLS/SSL error code: ','Код ошибки TLS/SSL: ')+'WEB_ERROR_'+(reason||5))
   :(t3('Codice errore: ','Error code: ','Код ошибки: ')+(reason===8||reason===0||reason===16?'ERR_INVALID_RESPONSE':'WEB_ERROR_'+reason));
 det.append(
   el('summary',t3('Avanzate','Advanced','Дополнительно')),
   el('p',t3('Indirizzo: ','URL: ','Адрес: ')+current.url),
   el('p',errCodeLabel)
 );
 if(isCert){
   const proceedBtn=button(
     t3(`Procedi su ${host} (non sicuro)`,`Proceed to ${host} (unsafe)`,`Перейти на ${host} (небезопасно)`),
     ()=>{
       const targetUrl=current.url;
       const targetHost=String(current.issue?.host||hostname(targetUrl)||host).trim().toLowerCase();
       if(!targetUrl||!targetHost)return;
       sessionCertAllowed.add(normalizeHostKey(targetHost));
       current.issue=null;
       current.certBypassed=true;
       current.loading=true;
       send('allow_cert_host',current.id,targetHost,targetUrl);
       render(true)
     },
     'tlsProceed'
   );
   proceedBtn.id='tlsProceedBtn';
   det.append(
     el('p',t3('Il certificato di questo sito non è verificabile. Procedi solo se conosci e ti fidi dell’host: l’eccezione vale solo per questa sessione.','This site certificate could not be verified. Proceed only if you trust this host: the exception applies only to this session.','Сертификат этого сайта не удалось проверить. Продолжайте только если доверяете узлу: исключение действует только в этой сессии.')),
     proceedBtn
   )
 }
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
    send(current.compat?'compat':current.privateTab?'private':'go',current.id,current.url);
    if(current.pinned)send('pin',current.id,1);
    render(true);return
 }
 const hideForErr=isPageIssue(current.issue);
 send('activate',(!hideForErr&&current.url)?current.id:0);render(true);
 if(!hideForErr&&current.url&&!temporary(current))applySavedZoomForTab(current);
}
function focusAddressBar(){
 if(modal.open){keepAddressFocus=true;modal.close()}
 const addr=$('address');
 if(!addr)return;
 addr.focus({preventScroll:true});
 if(addr.value)addr.select();
 requestAnimationFrame(()=>{
   if(modal.open)return;
   const elAddr=$('address');
   if(elAddr&&document.activeElement!==elAddr){elAddr.focus({preventScroll:true});if(elAddr.value)elAddr.select()}
 });
 setTimeout(()=>{
   if(modal.open)return;
   const elAddr=$('address');
   if(elAddr&&document.activeElement!==elAddr){elAddr.focus({preventScroll:true});if(elAddr.value)elAddr.select()}
 },35)
}
function goHome(focusAddress=false){
 current=HOME_TAB;
 showTab();
 if(focusAddress)focusAddressBar()
}
function home(){goHome(false)}
function logoHome(){goHome(false)}
function renderUpdatesSystemBar(){
 const bar=$('updatesSystemBar');
 if(!bar)return;
 const shieldLbl=shieldState.level===0?t3('Disattivato','Off','Выкл'):shieldState.level===2?t3('Aggressivo','Aggressive','Агрессивный'):t3('Standard','Standard','Стандарт');
 const themeLbl=oledBlack?'OLED #000000':(colorMode?t3('Colore','Color','Цвет'):t3('Bianco e Nero','B&W','Ч/Б'));
 const pills=[
   [t3('Versione','Version','Версия'),appVersion+' · Single-file'],
   [t3('Motore','Engine','Движок'),'Rust + WebView2'],
   ['KASE Shield',shieldLbl],
   [t3('Stile','Style','Стиль'),themeLbl]
 ];
 bar.replaceChildren(...pills.map(([k,v])=>{
   const d=el('div','','sysPill');
   const dot=document.createElement('i');
   d.append(dot,document.createTextNode(k+': '),el('strong',v));
   return d
 }))
}
let updatesBlinkTimer=0,updatesBlinkSeq=0;
function shouldUseUpdatesNovaAnim(){
 const reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
 const active=motion&&fpsMode!=='off';
 return !!(active&&!reduced&&!document.hidden&&!$('updatesPage')?.hidden)
}
function renderKaseUpdateEyes(play=false){
 const img=$('updatesNovaPreview');
 const lockImg=$('updatesNovaEyesLock');
 const blinkImg=$('updatesNovaBlink');
 if(!img)return;
 const animSrc=novaOutfitSrc(true);
 const staticSrc=novaOutfitSrc(false);
 const useAnim=shouldUseUpdatesNovaAnim();
 const targetSrc=useAnim?animSrc:staticSrc;
 img.onerror=()=>{if(img.getAttribute('src')!==staticSrc)img.src=staticSrc};
 if(img.getAttribute('src')!==targetSrc){
   img.src=targetSrc
 }
 if(lockImg){
   if(lockImg.getAttribute('src')!==staticSrc)lockImg.src=staticSrc;
   lockImg.hidden=!useAnim
 }
 if(!useAnim){
   clearTimeout(updatesBlinkTimer);updatesBlinkTimer=0;
   if(blinkImg){blinkImg.hidden=true;blinkImg.removeAttribute('src')}
   return
 }
 if(play&&blinkImg){
   clearTimeout(updatesBlinkTimer);
   const seq=++updatesBlinkSeq;
   blinkImg.onerror=()=>{blinkImg.hidden=true};
   blinkImg.src='avatars/nova_blink_eyes.webp?t='+seq;
   blinkImg.hidden=false;
   updatesBlinkTimer=setTimeout(()=>{
     updatesBlinkTimer=0;
     if(seq===updatesBlinkSeq)blinkImg.hidden=true
   },520)
 }
}
window.releasePreview=renderKaseUpdateEyes;

let downloadsHistoryItems=[],downloadsHistoryQuery='',downloadsHistoryLoaded=false;
function downloadFileTypeMeta(filename){
 const ext=(String(filename||'').split('.').pop()||'').toLowerCase();
 if(['exe','msi','bat','cmd','ps1','dll'].includes(ext))return {icon:'command',tag:ext.slice(0,3)||'EXE'};
 if(['zip','rar','7z','tar','gz','xz','bz2'].includes(ext))return {icon:'folder',tag:ext.slice(0,3)||'ZIP'};
 if(['png','jpg','jpeg','webp','gif','bmp','svg','ico','avif'].includes(ext))return {icon:'spark',tag:'IMG'};
 if(['pdf','doc','docx','txt','md','rtf','csv','xls','xlsx','ppt','pptx'].includes(ext))return {icon:'note',tag:ext==='pdf'?'PDF':'DOC'};
 if(['mp4','mkv','webm','mov','avi','mp3','wav','ogg','flac'].includes(ext))return {icon:'play',tag:ext.slice(0,3)};
 return {icon:'download',tag:ext&&ext.length<=4?ext:'FILE'}
}
function formatDlDateHeading(tsMs){
 const d=new Date(Number(tsMs)||Date.now());
 const today=new Date();
 const yest=new Date();yest.setDate(today.getDate()-1);
 if(d.toDateString()===today.toDateString())return tr('Today');
 if(d.toDateString()===yest.toDateString())return tr('Yesterday');
 try{return new Intl.DateTimeFormat(locale(),{day:'numeric',month:'long',year:'numeric'}).format(d)}
 catch{return d.toLocaleDateString()}
}
function renderDownloadsHistoryList(){
 const list=$('dlHistList');
 const clearBtn=$('dlHistClearBtn');
 if(!list)return;
 if(clearBtn)clearBtn.disabled=!downloadsHistoryItems.length;
 const q=downloadsHistoryQuery.trim().toLowerCase();
 const filtered=downloadsHistoryItems.filter(it=>{
   if(!q)return true;
   return (String(it.filename||'')+' '+String(it.url||'')+' '+String(it.interrupt_reason||'')).toLowerCase().includes(q)
 });
 list.replaceChildren();
 if(!filtered.length){
   list.append(el('div',q?tr('No matches.'):t3('Nessun download nella cronologia.','No downloads in history yet.','История загрузок пуста.'),'dlHistEmpty'));
   return
 }
 const groups=new Map();
 for(const it of filtered){
   const dKey=new Date(Number(it.timestamp_ms)||Date.now()).toDateString();
   if(!groups.has(dKey))groups.set(dKey,{label:formatDlDateHeading(it.timestamp_ms),items:[]});
   groups.get(dKey).items.push(it)
 }
 for(const grp of groups.values()){
   const sec=el('div','','dlDateGroup');
   sec.append(el('h3',grp.label,'dlDateHead'));
   for(const it of grp.items){
     const card=el('article','','dlHistCard');
     card.dataset.histId=String(it.id);
     const meta=downloadFileTypeMeta(it.filename);
     const icWrap=el('div','','dlTypeIcon'+(it.state===2?' is-warn':''));
     icWrap.append(icon(meta.icon),el('b',meta.tag));
     const info=el('div','','dlHistInfo');
     const canClickOpen=it.state===1&&!!it.exists&&!!it.can_open;
     const nameNode=canClickOpen
       ?button(it.filename,()=>send('open_download_history_item',it.id,1),'dlHistName')
       :el('span',it.filename,'dlHistName'+(it.state===2||!it.exists?' is-muted':''));
     nameNode.title=it.filename;
     const dom=it.url?hostname(it.url):'';
     let subText='';
     let warnMeta=false;
     if(it.state===1){
       const parts=[];
       if(Number(it.total_bytes)>0)parts.push(bytes(Number(it.total_bytes)));
       if(dom)parts.push(dom);
       if(!it.exists)parts.push(t3('File spostato o eliminato','File moved or deleted','Файл перемещён или удалён'));
       subText=parts.join(' · ')||tr('Complete')
     }else{
       const r=String(it.interrupt_reason||'').trim();
       const isCancel=r.toLowerCase()==='annullato';
       warnMeta=!isCancel;
       const stLbl=isCancel
         ?t3('Operazione annullata','Cancelled','Отменено')
         :(tr('Stopped')+(r?' · '+r:''));
       subText=dom?(stLbl+' · '+dom):stLbl
     }
     info.append(nameNode,el('div',subText,'dlHistMeta'+(warnMeta?' is-warn':'')));
     const acts=el('div','','dlHistActions');
     if(it.url&&/^https?:\/\//i.test(it.url)){
       const cp=button('',()=>{
         if(_wryIpc)send('copy-text',it.url);
         else navigator.clipboard?.writeText(it.url).catch(()=>{});
         notify(t3('Link copiato','Link copied','Ссылка скопирована'))
       },'dlHistBtn');
       cp.title=t3('Copia link','Copy link','Копировать ссылку');
       cp.setAttribute('aria-label',cp.title);
       cp.append(icon('copy'));
       acts.append(cp)
     }
     if(it.state===1&&it.exists){
       const fld=button('',()=>send('open_download_history_item',it.id,2),'dlHistBtn');
       fld.title=t3('Mostra nella cartella','Show in folder','Показать в папке');
       fld.setAttribute('aria-label',fld.title);
       fld.append(icon('folder'),el('span',t3('Mostra nella cartella','Show in folder','В папке')));
       acts.append(fld)
     }else if(it.state===2&&it.can_retry){
       const retryLbl=it.is_sec_block
         ?t3('Scarica comunque','Download anyway','Скачать всё равно')
         :t3('Riprova','Retry','Повторить');
       const rt=button('',()=>send('retry_download_history_item',it.id),'dlHistBtn dlHistRetry');
       rt.title=retryLbl;
       rt.append(icon('download'),el('span',retryLbl));
       acts.append(rt)
     }
     const rm=button('',()=>send('remove_download_history_item',it.id),'dlHistBtn');
     rm.title=t3('Rimuovi dalla lista','Remove from list','Удалить из списка');
     rm.setAttribute('aria-label',rm.title);
     rm.append(icon('x'));
     acts.append(rm);
     card.append(icWrap,info,acts);
     sec.append(card)
   }
   list.append(sec)
 }
}
function ensureDownloadsPageScaffold(){
 const page=$('downloadsPage');
 if(!page||page.dataset.ready==='1')return;
 page.dataset.ready='1';
 const wrap=el('div','','dlPageWrap');
 const top=el('div','','dlPageTop');
 const topActs=el('div','','dlPageTopActions');
 const clearBtn=button(t3('Svuota cronologia','Clear history','Очистить историю'),()=>{
   if(!downloadsHistoryItems.length)return;
   send('clear_downloads_history');
   notify(t3('Cronologia download svuotata','Download history cleared','История загрузок очищена'))
 },'action');
 clearBtn.id='dlHistClearBtn';
 const homeBtn=button(t3('Torna alla home','Back to home','На главную'),()=>goHome(false),'action');
 homeBtn.prepend(icon('home'));
 topActs.append(clearBtn,homeBtn);
 top.append(el('h2',tr('Downloads')),topActs);
 const sWrap=el('div','','dlSearchWrap');
 const sInp=el('input');
 sInp.id='dlHistSearch';sInp.type='search';
 sInp.placeholder=t3('Cerca nella cronologia dei download','Search download history','Поиск по истории загрузок');
 sInp.setAttribute('aria-label',sInp.placeholder);
 sInp.oninput=()=>{downloadsHistoryQuery=sInp.value;renderDownloadsHistoryList()};
 sWrap.append(icon('search'),sInp);
 const list=el('div');list.id='dlHistList';
 wrap.append(top,sWrap,list);
 page.replaceChildren(wrap)
}
function showDownloadsPage(){
 if(modal.open)dismissPanel();
 hideFloat();
 const found=tabs.find(t=>t.downloadsPage&&t.privateTab===current.privateTab);
 if(found){current=found;showTab()}
 else if(!add(!!current.privateTab,false,false,true))return;
 ensureDownloadsPageScaffold();
 if($('dlHistSearch'))$('dlHistSearch').value=downloadsHistoryQuery;
 renderDownloadsHistoryList();
 send('get_downloads_history');
 $('downloadsPage').scrollTop=0;
 $('downloadsPage').focus({preventScroll:true})
}
function showUpdates(){
 const found=tabs.find(t=>t.updates&&t.privateTab===current.privateTab);
 if(found){current=found;showTab()}
 else if(!add(!!current.privateTab,true))return;
 renderUpdatesSystemBar();
 renderKaseUpdateEyes(false);
 $('updatesPage').scrollTop=0;
 $('updatesPage').focus({preventScroll:true})
}
function displayURL(){return current.updates?'kase://updates':current.downloadsPage?'kase://downloads':current.url}
function changeBlink(on){
 blink=on;save('blink',on);$('autoBlink').checked=on;
 if(on&&!motion)changeMotion(true);else updateMotion()
}
function navigate(value){
 if(/^kase:\/\/updates\/?$/i.test(value.trim())){showUpdates();return}
 if(/^kase:\/\/downloads\/?$/i.test(value.trim())){showDownloadsPage();return}
 const url=toURL(value);
 if(!url){hideFloat();if(value.trim())openPanel(tr('Check the address'),el('p',tr('Enter an HTTP or HTTPS address or a search query.')));return}
 if(onlyHTTPS&&url.startsWith('http:')&&!/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(url)){hideFloat();requestHTTPS(url);return}
 if(!bridge){hideFloat();if(temporary(current))openPanel(tr('KASE required'),el('p',tr('Run KASE.exe to open an incognito tab.')));else location.assign(url);return}
 // Se siamo sulla K (Home fissa), apre sempre in una nuova scheda normale lasciando pulita la Home.
 if(isHome(current)){
   HOME_TAB.draft='';
   if($('search')){$('search').value='';syncSearchBang()}
   if(!add(false))return
 }
 // Invia subito l'IPC di navigazione a Rust (ms 0) prima di chiudere overlay/renderizzare.
 const wasLazyPinned=!!(current.lazy&&current.pinned);
 current.discarded=false;current.restoring=false;current.lazy=false;current.returnUrl='';current.returnTitle='';current.draft='';current.updates=false;current.downloadsPage=false;current.url=url;current.issue=null;current.title=hostname(url);current.loading=true;
 send(current.compat?'compat':current.privateTab?'private':'go',current.id,url);
 if(wasLazyPinned)send('pin',current.id,1);
 if(modal.open)modal.close();
 hideFloat();
 $('address').blur();$('search').blur();
 render(true);
 snapshotNow()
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
   const host=t.url?normalizeHostKey(hostname(t.url)):'';
   const savedFavHost=normalizeHostKey(t.faviconHost||'');
   const aliasHost=host?cdnFaviconAlias(host):'';
   const rootHost=host?rootDomainOf(host):'';
   const privTab=temporary(t);
   const cachedFav=privTab?'':(liveFavicons.get(host)||(aliasHost?liveFavicons.get(aliasHost):'')||(savedFavHost?liveFavicons.get(savedFavHost):'')||(rootHost&&rootHost!==host?liveFavicons.get(rootHost):'')||'');
   const favKey=(t.favRev||0)+':'+savedFavHost+':'+(t.favicon?('m:'+t.favicon.length+':'+t.favicon.slice(-16)):(cachedFav?('c:'+cachedFav.length):''));
   const isUnloaded=!!(t.discarded||t.lazy);
   const isSuspended=!!t.suspended;
   const key=JSON.stringify([language,t.title,host,t.pinned,t.privateTab,t.compat,t.updates,!!t.downloadsPage,t.loading,!!t.issue,t.muted,!!t.playingAudio,!!t.url,!!t.discarded,isUnloaded,isSuspended,favKey]);
   const cached=tabNodes.get(t);
   if(cached?.key===key){
      cached.tab.classList.toggle('active',current===t);
      cached.tab.classList.toggle('discarded',!!t.discarded);
      cached.tab.classList.toggle('is-unloaded',isUnloaded);
      cached.tab.classList.toggle('is-suspended',isSuspended);
      if(strip.children[index]!==cached.tab){strip.insertBefore(cached.tab,strip.children[index]||null)}
      continue
   }
   if(tabMove&&cached?.tab.classList.contains('moving')){
      cached.tab.classList.toggle('active',current===t);
      continue
   }
   const hasAudio=!!(t.playingAudio||t.muted);
   const tab=el('div','','tab'+(current===t?' active':''));tab.classList.toggle('pinned',!!t.pinned);tab.classList.toggle('secret',privTab);tab.classList.toggle('discarded',!!t.discarded);tab.classList.toggle('is-unloaded',isUnloaded);tab.classList.toggle('is-suspended',isSuspended);tab.classList.toggle('hasAudio',hasAudio);tab.classList.toggle('isMuted',!!t.muted);
   const baseTitle=t.privateTab?(t.url?tr('Incognito · ')+t.title:t.title):t.compat?tr('Separate connection · ')+t.title:t.title;
   tab.title=(t.discarded||isSuspended)?baseTitle+' · '+t3('In pausa (scaricata)','Unloaded (sleeping)','Выгружена из памяти'):baseTitle;
   if(!cached&&effects&&strip.childElementCount)tab.classList.add('arrive');
   let img;
   const isExt=isExtURL(t.url);
   const fallbackIcon=()=>t.privateTab?icon('mask'):t.compat?icon('layers'):(host||savedFavHost)?neutralTabIcon():t.pinned?icon('pin'):icon('spark');
   const canUseFav=(host||savedFavHost)&&!isExt&&!t.updates&&!t.downloadsPage&&!t.loading&&!t.issue;
   const favChain=canUseFav?faviconCandidateChain(host,privTab,t.favicon||'',savedFavHost):[];
   if(canUseFav&&favChain.length){
      img=document.createElement('img');img.className='fav';img.alt='';img.decoding='async';
      loadFaviconChain(img,favChain,()=>img.replaceWith(fallbackIcon()))
   }else if(t.downloadsPage){
      img=icon('download')
   }else if(t.updates||!t.url){
      img=icon('spark')
   }else if(t.loading){
      img=icon('spin');img.classList.add('spin')
   }else if(t.issue){
      img=icon('alert')
   }else if(t.privateTab){
      img=icon('mask')
   }else if(isExt){
      img=icon('puzzle')
   }else if(t.compat){
      img=icon('layers')
   }else if(host||savedFavHost){
      img=neutralTabIcon()
   }else if(t.pinned){
      img=icon('pin')
   }else{
      img=icon('spark')
   }
   const x=button('',e=>{e.stopPropagation();closeTab(t)},'tabClose');x.title=tr('Close tab');x.onpointerdown=e=>e.stopPropagation();x.append(icon('x'));
   tab.append(img,el('span',(t.compat?'[TCP] ':'')+t.title));
   if(hasAudio){
      const audioBtn=button('',e=>{e.stopPropagation();toggleMute(t)},'tabAudio'+(t.muted?' muted':''));
      audioBtn.title=t.muted?t3('Riattiva audio','Unmute tab','Включить звук'):t3('Disattiva audio','Mute tab','Выключить звук');
      audioBtn.setAttribute('aria-label',audioBtn.title);
      audioBtn.onpointerdown=e=>e.stopPropagation();
      audioBtn.append(icon(t.muted?'mute':'sound'));
      tab.append(audioBtn)
   }
   tab.append(x);
   tab.oncontextmenu=e=>{e.preventDefault();tabTools(t)};
   tab.onclick=()=>{current=t;showTab()};tab.onmousedown=e=>{if(e.button===1)e.preventDefault()};tab.onauxclick=e=>{if(e.button===1){e.preventDefault();if(!t.pinned)closeTab(t);else notify(t3('Scheda fissata: sbloccala prima di chiuderla','Pinned tab: unpin before closing','Вкладка закреплена: сначала открепите'))}};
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
// Extensible outfit registry for Nova (ready for future Nova outfits without refactoring UI/storage).
const NOVA_OUTFITS={
 default:{id:'default',label:'Default',src:'avatars/nova.webp',anim:'avatars/nova_anim.webp'}
};
let novaOutfit=read('novaOutfit','default');
if(!Object.hasOwn(NOVA_OUTFITS,novaOutfit))novaOutfit='default';
function novaOutfitEntry(){return NOVA_OUTFITS[novaOutfit]||NOVA_OUTFITS.default}
function novaOutfitSrc(animated=false){
 const e=novaOutfitEntry();
 return (animated&&e.anim)?e.anim:e.src
}
function shouldUseNovaAnim(){
 if(bgMode!=='avatar'||homePos==='center'||(bgMode==='custom'&&hasCustomBg))return false;
 const active=motion&&fpsMode!=='off';
 const reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
 const homeVisible=!current?.url&&!current?.updates&&!current?.downloadsPage&&!modal.open&&!winOccluded&&!document.hidden;
 return !!(active&&!reduced&&homeVisible&&(hairOn||blink))
}
function syncNovaPortraitSrc(){
 const artEl=$('art');
 if(!artEl||bgMode!=='avatar'||homePos==='center'||(bgMode==='custom'&&hasCustomBg))return;
 const nextSrc=novaOutfitSrc(shouldUseNovaAnim());
 const staticSrc=novaOutfitSrc(false);
 document.documentElement.style.setProperty('--nova-outfit-url',`url("${staticSrc}")`);
 artEl.onerror=()=>{if(artEl.getAttribute('src')!==staticSrc)artEl.src=staticSrc};
 if(artEl.getAttribute('src')!==nextSrc)artEl.src=nextSrc
}
function applyNovaOutfit(key){
 novaOutfit=Object.hasOwn(NOVA_OUTFITS,key)?key:'default';
 save('novaOutfit',novaOutfit);
 if(bgMode==='avatar'&&homePos!=='center')syncNovaPortraitSrc();
 const grid=$('novaOutfitGrid');
 if(grid){
   for(const b of grid.querySelectorAll('.outfitCard')){
     const act=b.dataset.outfit===novaOutfit;
     b.classList.toggle('active',act);
     b.setAttribute('aria-pressed',String(act));
     b.disabled=false
   }
 }
}
function applyCustomBg(has){
 hasCustomBg=!!has;
 save('hasCustomBg',hasCustomBg);
 const root=document.documentElement;
 const showCustom=bgMode==='custom'&&hasCustomBg;
 root.classList.toggle('has-custom-bg',showCustom);
 const url=hasCustomBg?'custom-bg?t='+Date.now():novaOutfitSrc(false);
 const artEl=$('art');
 if(artEl){
   if(showCustom){
     artEl.onerror=()=>{if(hasCustomBg)applyCustomBg(false)};
     artEl.src=url;
     root.dataset.customSrc='1'
   }else if(bgMode==='avatar'&&homePos!=='center'){
     root.dataset.customSrc='0';
     syncNovaPortraitSrc()
   }else{
     root.dataset.customSrc='0';
     artEl.onerror=null;
     if(artEl.hasAttribute('src'))artEl.removeAttribute('src')
   }
 }
 if(hasCustomBg)root.style.setProperty('--custom-bg-url',`url("${url}")`);
 else root.style.removeProperty('--custom-bg-url');
 const resetBtn=$('customBgReset');
 if(resetBtn){resetBtn.disabled=!hasCustomBg;resetBtn.hidden=!hasCustomBg}
 const dimRow=$('customBgDimRow');
 if(dimRow)dimRow.hidden=!hasCustomBg||bgMode!=='custom';
 updateMotion()
}
async function processCustomBgFile(file){
 if(!file||!/^image\/(png|jpeg|webp)$/i.test(file.type||'')){
   notify(tr('Could not process image'));return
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
   const ctx=c.getContext('2d');
   ctx.imageSmoothingEnabled=true;
   ctx.imageSmoothingQuality='high';
   ctx.fillStyle='#020204';
   ctx.fillRect(0,0,w,h);
   // Preserve full color in the saved WebP; CSS grayscale(1) handles Bianco e Nero vs Modalità Colore instantly.
   ctx.drawImage(bmp,0,0,w,h);
   bmp.close();bmp=null;
   let dataUrl='';
   for(const q of [0.90,0.82,0.70,0.58]){
     dataUrl=c.toDataURL('image/webp',q);
     if(dataUrl.length<=2_750_000)break
   }
   if(seq!==customBgSeq)return;
   if(!dataUrl.startsWith('data:image/webp;base64,')||dataUrl.length>2_750_000){
     notify(tr('Could not process image'));return
   }
   send('custom-bg-set',dataUrl)
 }catch{
   if(bmp)try{bmp.close()}catch{}
   notify(tr('Could not process image'))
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
 if(m==='off')return t3('Nessuna','Off','Выкл');
 if(m==='15')return t3('Leggero (15)','Light (15)','Лёгкий (15)');
 if(m==='24')return t3('Leggero (24)','Light (24)','Лёгкий (24)');
 if(m==='30')return t3('Fluido (30)','Smooth (30)','Плавно (30)');
 if(m==='60')return t3('Fluido (60)','Smooth (60)','Плавно (60)');
 if(m==='120')return t3('Ultra (120)','Ultra (120)','Ультра (120)');
 if(m==='max')return t3('Massima','Max','Макс');
 return m
}
function fpsNoteText(mode){
 const m=String(mode||'30').toLowerCase();
 if(m==='off')return t3('Nessuna: disattiva i movimenti sulla pagina iniziale.','Off: disables motion on the start page.','Выкл: отключает движения на главной.');
 if(m==='15'||m==='24')return t3('Leggero: riduce gli effetti per consumare meno.','Light: reduces effects to save power.','Лёгкий: снижает нагрузку.');
 if(m==='30'||m==='60')return t3('Fluido: movimenti scorrevoli per l’uso quotidiano.','Smooth: balanced motion for everyday use.','Плавно: комфортно на каждый день.');
 return t3('Massima: fluidità elevata per schermi ad alto refresh.','Max: high smoothness for fast displays.','Макс: для экранов с высокой частотой.')
}
let settingsAnimRefresh=null;
function syncFpsControls(){
 const idx=Math.max(0,FPS_STEPS.indexOf(fpsMode));
 for(const inp of document.querySelectorAll('.fpsRange'))inp.value=String(idx);
 for(const b of document.querySelectorAll('.fpsBadge'))b.textContent=fpsLabel(fpsMode);
 const noteEl=$('fpsModeNote');if(noteEl)noteEl.textContent=fpsNoteText(fpsMode);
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
 if(settingsAnimRefresh)settingsAnimRefresh();
 applyHome();
 updateMotion();
 if(!$('updatesPage')?.hidden)renderKaseUpdateEyes(false);
 if(syncRust)send('config-fps',fpsMode)
}
function fpsControl(){
 const wrap=el('div','','fpsRow');
 const lbl=el('span',t3('Fluidità movimenti Home','Home motion smoothness','Плавность главной'));
 const badge=el('span',fpsLabel(fpsMode),'fpsBadge');
 const rWrap=el('div','','fpsRangeWrap');
 const range=el('input','','fpsRange');
 range.type='range';range.min='0';range.max=String(FPS_STEPS.length-1);range.step='1';
 range.value=String(Math.max(0,FPS_STEPS.indexOf(fpsMode)));
 range.setAttribute('aria-label',lbl.textContent);
 range.oninput=()=>{const m=FPS_STEPS[+range.value]||'30';setFpsMode(m,true)};
 rWrap.append(range);
 const ticks=el('div','','fpsTicks');
 for(const step of FPS_STEPS)ticks.append(el('span',step==='off'?t3('No','Off','Выкл'):step==='max'?t3('Max','Max','Макс'):step));
 const fNote=el('p',fpsNoteText(fpsMode),'microNote');fNote.id='fpsModeNote';
 wrap.append(lbl,badge,rWrap,ticks,fNote);
 return wrap
}
function selectCharacterPreset(presetId){
 if(presetId==='minimal'){
   bgMode='color';homePos='center';oledBlack=true;
   bgGradient={...DEFAULT_HOME.bgGradient};
   save('bgMode',bgMode);save('homePos',homePos);save('oledBlack',oledBlack);save('bgGradient',bgGradient);
   send('config-oled',true);
 }else if(Object.hasOwn(KASE_AVATARS,presetId)){
   bgMode='avatar';activeAvatar=presetId;
   HOME_CHARACTER_CONFIG.activeAvatar=activeAvatar;
   save('bgMode',bgMode);save('activeAvatar',activeAvatar);
   if(homePos==='center'){homePos='left';save('homePos','left')}
 }else{
   return false
 }
 window.sceneCharacter?.(bgMode==='avatar'?activeAvatar:'none');
 motionState='';
 applyHome();
 appearance();
 if(!$('updatesPage')?.hidden){renderUpdatesSystemBar();renderKaseUpdateEyes(false)}
 return true
}
window.selectCharacterPreset=selectCharacterPreset;
window.setKaseAvatar=(id)=>selectCharacterPreset(id);

function updateMotion(){
 if(!current)return;
 const active=motion&&fpsMode!=='off';
 const isColorBg=bgMode==='color';
 const isCustomActive=bgMode==='custom'&&hasCustomBg;
 const isCenter=homePos==='center';
 const isAvatar=bgMode==='avatar'&&!isCustomActive&&!isCenter;
 const isChar=isAvatar;
 const charId=isAvatar?activeAvatar:'none';
 const key=[active,fpsMode,hairOn,blink,shower,power,!!current?.url,!!current?.updates,!!current?.downloadsPage,modal.open,winOccluded,winFocused,document.hidden,bgMode,activeAvatar,novaOutfit,hasCustomBg,homePos].join('|');
 if(motionState===key)return;
 motionState=key;
 window.sceneCharacter?.(charId);
 if(isAvatar)syncNovaPortraitSrc();
 if($('showerToggle'))$('showerToggle').checked=shower&&active;
 const showHome=!isColorBg&&!current?.url&&!current?.updates&&!current?.downloadsPage&&!modal.open&&!winOccluded&&!document.hidden;
 const homePaused=isColorBg||!showHome||!active;
 document.documentElement.classList.toggle('scene-paused',homePaused);
 window.starfall?.(!homePaused&&shower,fpsMode);
 const moving=!isColorBg&&active&&((isChar&&(hairOn||blink))||shower);
 $('motion').replaceChildren(icon(moving?'pause':'play'));
 $('motion').title=moving?tr('Pause home page animations'):tr('Play home page animations');
 if(isColorBg){window.scene?.(false,false,Number(power),false,fpsMode);return}
 window.scene?.(!homePaused&&hairOn&&isChar,showHome,Number(power),!homePaused&&blink&&isChar,fpsMode)
}
function setGlyph(id,key){
 const target=$(id);
 if(target.dataset.glyph===key)return;
 target.dataset.glyph=key;target.replaceChildren(icon(key))
}
function render(force=false){
 document.body.classList.toggle('hasPage',!!current.url);
 $('status').tabIndex=current.url?0:-1;
 $('status').setAttribute('aria-label',current.url?tr('Website address'):tr('Home'));
 const updates=!!current.updates;
 const dlPage=!!current.downloadsPage;
 if(force)clock();
 const onHome=isHome(current);
 $('logo').classList.toggle('active',onHome);
 $('logo').setAttribute('aria-current',onHome?'page':'false');
 const activeTls=!updates&&!dlPage&&!!current.url&&isPageIssue(current.issue);
 document.querySelector('main').hidden=updates||dlPage||(!!current.url&&!activeTls);deviceState();if(prompts.size)showPrompt();
 $('updatesPage').hidden=!updates;
 if($('downloadsPage'))$('downloadsPage').hidden=!dlPage;
 if(dlPage){ensureDownloadsPageScaffold();renderDownloadsHistoryList();if(!downloadsHistoryLoaded&&bridge){downloadsHistoryLoaded=true;send('get_downloads_history')}}
 renderTlsError();
 $('autoBlink').checked=blink&&motion;
 if(updates&&force)renderKaseUpdateEyes(false);
 else if(!updates)renderKaseUpdateEyes(false);
 renderTabs();
 if(force||document.activeElement!==$('address'))$('address').value=displayURL();
 const curExt=isExtURL(current.url);
 const certBad=isCertIssue(current.issue);
 const curHostNorm=current.url?normalizeHostKey(hostname(current.url)):'';
 const certBypassed=!certBad&&!current.issue&&!!current.url&&(!!current.certBypassed||(!!curHostNorm&&sessionCertAllowed.has(curHostNorm)));
 const insecureHttp=!certBad&&!certBypassed&&!current.issue&&!current.loading&&!!current.url&&current.url.startsWith('http:')&&!/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(current.url);
 setGlyph('status',current.issue?'alert':certBypassed?'unlock':current.loading||!current.url?'globe':curExt?'puzzle':current.url.startsWith('https:')?'sliders':'alert');
 $('status').classList.toggle('insecure',certBad||certBypassed||insecureHttp);
 $('urlForm').classList.toggle('insecure',certBad||certBypassed||insecureHttp);
 const chip=$('certChip');
 if(chip){
   chip.hidden=!(certBad||certBypassed||insecureHttp);
   chip.textContent=certBad?t3('Certificato non sicuro','Insecure certificate','Небезопасный сертификат'):t3('Non sicuro','Not secure','Не защищено');
   chip.title=certBad?t3('Errore certificato TLS/SSL · Clicca per dettagli','TLS/SSL certificate error · Click for details','Ошибка сертификата TLS/SSL'):certBypassed?t3('Certificato non attendibile approvato per questa sessione','Untrusted certificate allowed for this session','Ненадёжный сертификат разрешён на эту сессию'):t3('Connessione HTTP non cifrata','Unencrypted HTTP connection','Незашифрованное соединение HTTP');
 }
 $('status').title=certBad?t3('Errore certificato TLS/SSL','TLS/SSL certificate error','Ошибка сертификата TLS/SSL'):certBypassed?t3('Non sicuro · Certificato approvato per questa sessione','Not secure · Certificate allowed for this session','Не защищено · Сертификат разрешён на эту сессию'):current.issue?tr('Connection error'):current.loading?tr('Connecting…'):current.updates?tr('Updates'):current.downloadsPage?tr('Downloads'):!current.url?tr('Home'):curExt?t3('Estensione','Extension','Расширение'):current.url.startsWith('https:')?'HTTPS':'HTTP';
 $('hiddenMode').hidden=!current.privateTab;
 $('address').placeholder=current.privateTab?tr('Incognito'):tr('Search or enter an address');
 $('search').placeholder=current.privateTab?tr('Search or enter an address in incognito'):tr('Search or enter a website');
 $('scale').hidden=!current.url||!current.zoom||current.zoom===100;
 $('scale').textContent=(current.zoom||100)+'%';
 $('privacy').classList.toggle('active',temporary(current));
 updateShieldButton();
 $('netHelp').hidden=!isYouTube(current.url);
 $('back').disabled=!current.back;$('next').disabled=!current.next;
 $('reload').disabled=!current.url;setGlyph('reload',current.loading?'x':'reload');$('reload').title=current.loading?tr('Stop'):tr('Reload');
 $('star').classList.toggle('saved',marks.some(m=>m.url===current.url));$('star').disabled=!safeURL(current.url);
 $('star').title=$('star').classList.contains('saved')?tr('Remove bookmark'):tr('Bookmark this page (Ctrl+D)');
 updateMotion()
}
$('status').setAttribute('role','button');
$('status').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('status').click()}};
let backendSettings={downloadDir:'',defaultDownloadDir:'',askWhereToSave:false,autoUpdate:true,secureDns:false,oledBlack:true,sitePermissions:[],sitePermissionsLoaded:false};
const siteInfoCache=new Map();
let openSitePopoverCtx=null;
function syncBackendPermissionsList(list){
 if(!Array.isArray(list))return;
 const clean=list.filter(r=>r&&typeof r.origin==='string'&&r.origin).map(r=>({
   origin:r.origin,
   mic:r.mic==='allow'||r.mic==='deny'?r.mic:'ask',
   camera:r.camera==='allow'||r.camera==='deny'?r.camera:'ask'
 }));
 backendSettings.sitePermissions=clean;
 backendSettings.sitePermissionsLoaded=true;
 const nextRules=[];
 for(const item of clean){
   if(item.mic==='allow'||item.mic==='deny')nextRules.push({origin:item.origin,kind:1,allow:item.mic==='allow'});
   if(item.camera==='allow'||item.camera==='deny')nextRules.push({origin:item.origin,kind:2,allow:item.camera==='allow'});
 }
 rules=nextRules;
 save('devices',rules);
 renderSavedPermissionsCard()
}
function getEffectiveSavedPermissions(){
 if(backendSettings.sitePermissionsLoaded)return backendSettings.sitePermissions;
 const map=new Map();
 for(const r of rules){
   const cur=map.get(r.origin)||{origin:r.origin,mic:'ask',camera:'ask'};
   if(r.kind===1)cur.mic=r.allow?'allow':'deny';
   if(r.kind===2)cur.camera=r.allow?'allow':'deny';
   map.set(r.origin,cur)
 }
 return [...map.values()]
}
function syncDownloadSettingsUi(){
 const pathEl=$('dlFolderPath');
 if(pathEl)pathEl.textContent=backendSettings.downloadDir||backendSettings.defaultDownloadDir||t3('Cartella Download predefinita','Default Downloads folder','Папка загрузок по умолчанию');
 const resetBtn=$('dlResetFolderBtn');
 if(resetBtn)resetBtn.hidden=!backendSettings.downloadDir;
 const askEl=$('askWhereToSaveToggle');
 if(askEl)askEl.checked=!!backendSettings.askWhereToSave;
 const auEl=$('autoUpdateToggle');
 if(auEl)auEl.checked=backendSettings.autoUpdate!==false;
 const dnsEl=$('secureDnsToggle');
 if(dnsEl)dnsEl.checked=!!backendSettings.secureDns
}
function renderSavedPermissionsCard(){
 const card=$('savedPermsCard');
 if(!card)return;
 card.replaceChildren(el('strong',t3('Autorizzazioni salvate per dominio','Saved permissions by domain','Сохранённые разрешения по доменам')));
 const list=getEffectiveSavedPermissions();
 if(!list.length){
   card.append(el('p',tr('No saved decisions'),'fine'));
   return
 }
 for(const entry of list){
   const row=el('div','','permOriginRow');
   const head=el('div','','permOriginHead');
   head.append(
     el('span',entry.origin),
     button(t3('Reimposta','Reset','Сбросить'),()=>{
       send('reset_site_permissions',entry.origin);
       rules=rules.filter(r=>r.origin!==entry.origin);
       save('devices',rules);
       backendSettings.sitePermissions=backendSettings.sitePermissions.filter(x=>x.origin!==entry.origin);
       renderSavedPermissionsCard()
     })
   );
   const controls=el('div','','permOriginControls');
   const micRow=check(deviceName(1),entry.mic==='allow',on=>{
     const st=on?'allow':'deny';
     entry.mic=st;
     send('set_site_permission',entry.origin,'microphone',st)
   });
   const camRow=check(deviceName(2),entry.camera==='allow',on=>{
     const st=on?'allow':'deny';
     entry.camera=st;
     send('set_site_permission',entry.origin,'camera',st)
   });
   controls.append(micRow,camRow);
   row.append(head,controls);
   card.append(row)
 }
}
function localPermissionState(origin,kind){
 const entry=backendSettings.sitePermissions.find(x=>x.origin===origin);
 if(entry)return kind===1?entry.mic:entry.camera;
 const r=rules.find(x=>x.origin===origin&&x.kind===kind);
 return r?(r.allow?'allow':'deny'):'ask'
}
function renderSitePopoverContent(info){
 if(!info||!openSitePopoverCtx)return;
 const origin=info.origin||openSitePopoverCtx.origin;
 const host=info.host||openSitePopoverCtx.host;
 const certBad=!!info.certBad;
 const isHttps=!!info.isHttps&&!certBad;
 const shieldOff=shieldState.level===0;
 const shieldExcluded=typeof info.shieldExcluded==='boolean'?info.shieldExcluded:isShieldExcluded(host);
 const shieldActive=typeof info.shieldActive==='boolean'?info.shieldActive:(!shieldOff&&!shieldExcluded);
 const micState=info.mic||localPermissionState(origin,1);
 const camState=info.camera||localPermissionState(origin,2);

 const connRow=el('div','',isHttps?'siteConnRow':'siteConnRow insecure');
 const connInfo=el('div','','siteConnInfo');
 connInfo.append(
   icon(isHttps?'lock':'alert'),
   el('span',isHttps
     ?t3('La connessione è sicura','Connection is secure','Соединение защищено')
     :certBad
       ?t3('Certificato non sicuro','Insecure certificate','Небезопасный сертификат')
       :t3('Connessione non sicura','Connection is not secure','Небезопасное соединение'))
 );
 connRow.append(
   connInfo,
   el('span',certBad?'TLS':isHttps?'HTTPS':'HTTP',isHttps?'sitePill':'sitePill insecure')
 );
 const parts=[connRow];
 if(/(^|\.)xn--/.test(host))parts.push(el('p',tr('This international domain uses Punycode. Check its spelling.'),'fine'));
 if(certBad){
   parts.push(el('p',tlsReasonText(Number(current.issue?.reason)||5),'fine'))
 }else if(!isHttps){
   parts.push(el('p',tr('Unencrypted HTTP. Do not enter personal information.'),'fine'))
 }
 if(isHttps&&!temporary(current)){
   const permCard=el('div','','siteCard');
   const micToggle=check(deviceName(1),micState==='allow',on=>{
     const nextState=on?'allow':'deny';
     const cur=siteInfoCache.get(origin)||{...info};
     cur.mic=nextState;siteInfoCache.set(origin,cur);
     send('set_site_permission',origin,'microphone',nextState)
   });
   const camToggle=check(deviceName(2),camState==='allow',on=>{
     const nextState=on?'allow':'deny';
     const cur=siteInfoCache.get(origin)||{...info};
     cur.camera=nextState;siteInfoCache.set(origin,cur);
     send('set_site_permission',origin,'camera',nextState)
   });
   const resetBtn=button(t3('Reimposta autorizzazioni','Reset permissions','Сбросить разрешения'),()=>{
     send('reset_site_permissions',origin);
     const cur=siteInfoCache.get(origin)||{...info};
     cur.mic='ask';cur.camera='ask';siteInfoCache.set(origin,cur);
     renderSitePopoverContent(cur)
   },'sitePillBtn');
   permCard.append(micToggle,camToggle,resetBtn);
   parts.push(permCard)
 }
 if(host){
   const shieldCard=el('div','','siteCard');
   const shSwitch=check(
     t3('Shield attivo su questo sito','Shield active on this site','Shield активен на сайте'),
     shieldActive,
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
   shieldCard.append(shSwitch);
   parts.push(shieldCard)
 }
 const dataCard=el('div','','siteDataRow');
 dataCard.append(
   el('strong',t3('Cookie e dati del sito','Cookies and site data','Cookie и данные сайта')),
   button(t3('Cancella cookie e dati di questo sito','Clear cookies and data for this site','Удалить cookie и данные сайта'),()=>{
     send('clear_site_data',origin,host)
   },'sitePillBtn')
 );
 parts.push(dataCard);
 const footBtn=button('',()=>devicePanel(),'siteFootBtn');
 footBtn.append(icon('gear'),el('span',t3('Impostazioni sito','Site settings','Настройки сайта')));
 parts.push(footBtn);
 box.replaceChildren(...parts)
}
function openSitePopover(anchorEl){
 if(!safeURL(current.url))return;
 const u=new URL(current.url);
 const origin=u.origin;
 const host=normDomainClient(u.hostname)||u.hostname;
 const certBad=isCertIssue(current.issue);
 const isHttps=u.protocol==='https:'&&!certBad;
 openSitePopoverCtx={origin,host,tabId:current.id,anchorEl};
 const cached=siteInfoCache.get(origin);
 const initial=cached?{...cached,origin,host,isHttps,certBad}:{
   origin,
   host,
   isHttps,
   certBad,
   shieldExcluded:isShieldExcluded(host),
   shieldActive:shieldState.level>0&&!isShieldExcluded(host),
   mic:localPermissionState(origin,1),
   camera:localPermissionState(origin,2)
 };
 const ref=(anchorEl||$('status')).getBoundingClientRect();
 const popW=Math.min(360,Math.max(240,window.innerWidth-24));
 const x=Math.max(12,Math.min(Math.round(ref.left),window.innerWidth-popW-12));
 const y=Math.max(56,Math.min(Math.round(ref.bottom+8),window.innerHeight-220));
 modal.style.setProperty('--site-x',x+'px');
 modal.style.setProperty('--site-y',y+'px');
 dialog(host,[],false,null,'site');
 renderSitePopoverContent(initial);
 send('get_site_info',current.id)
}
$('status').onclick=()=>openSitePopover($('status'));
if($('certChip'))$('certChip').onclick=()=>openSitePopover($('certChip'));
function toggleMark(confirmed=false){
 if(!safeURL(current.url))return;
 const i=marks.findIndex(m=>m.url===current.url);
 if(i<0&&temporary(current)&&confirmed!==true){
    openPanel(tr('Save bookmark?'),el('p',tr('This incognito address will be saved in your regular bookmarks on this computer.')),button(tr('Save'),()=>{modal.close();toggleMark(true)},'action primary'));return
 }
 if(i>=0)marks.splice(i,1);else marks.unshift({url:current.url,title:current.title});
 save('marks',marks);render()
}
function openInBackground(url,privateTab=!!current?.privateTab){
 const safe=safeURL(url);
 if(!safe)return false;
 if(onlyHTTPS&&safe.startsWith('http:')&&!/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(safe)){requestHTTPS(safe);return false}
 if(tabs.length>=100){notify(t3('Limite di 100 schede raggiunto','All 100 tabs are open','Открыто 100 вкладок'));return false}
 if(!bridge){openPanel(tr('KASE required'),el('p',tr('Run KASE.exe to open an incognito tab.')));return false}
 const parentFav=(current&&!temporary(current)&&current.url)?(current.favicon||liveFavicons.get(normalizeHostKey(hostname(current.url)))||''):'';
 const parentFavHost=(current&&!temporary(current)&&current.url)?normalizeHostKey(current.faviconHost||effectiveBrandHost(hostname(current.url))):'';
 const tab={id:++id,url:safe,title:hostname(safe),pinned:false,privateTab:!!privateTab,updates:false,compat:false,lazy:false,muted:false,zoom:100,loading:true,playingAudio:false,favicon:(!privateTab&&parentFav)?parentFav:'',faviconHost:(!privateTab&&parentFav)?parentFavHost:'',faviconInherited:!!(!privateTab&&parentFav)};
 tabs.push(tab);
 send(tab.privateTab?'private':'go',tab.id,safe,true);
 renderTabs();
 snapshotNow();
 return true
}
let quickDrag=null,quickSuppressClick=false,quickSuppressTimer=0,quickSettleFinish=null;
function quickAnimationsOn(){
 return fpsMode!=='off'&&effects&&!matchMedia('(prefers-reduced-motion: reduce)').matches
}
function swapDomNodes(a,b){
 if(!a||!b||a===b||a.parentNode!==b.parentNode)return;
 const parent=a.parentNode;
 const aNext=a.nextSibling===b?a:a.nextSibling;
 parent.insertBefore(a,b);
 parent.insertBefore(b,aNext)
}
function clearQuickTileAnim(node){
 if(!node)return;
 node.classList.remove('quick-drag','quick-preview','quick-target','quick-flip','quick-settle','quick-return','quick-landed');
 node.style.transition='';
 node.style.transform=''
}
function beginQuickDrag(e,tileEl){
 if(e.button!==0||!e.isPrimary||quickDrag||!tileEl||tileEl.classList.contains('quickAdd')||quick.length<2)return;
 clearTimeout(quickSuppressTimer);quickSuppressClick=false;
 if(quickSettleFinish)quickSettleFinish(true);
 const container=$('quick');
 if(!container||!tileEl.isConnected)return;
 const pointer=e.pointerId;
 const startX=e.clientX,startY=e.clientY;
 let curX=startX,curY=startY;
 let active=false,moveRaf=0;
 const nodes=[...container.querySelectorAll('.quick:not(.quickAdd)')];
 const fromIdx=nodes.indexOf(tileEl);
 if(fromIdx<0||nodes.length!==quick.length)return;
 let targetIdx=null;
 let scale=1,slotRects=[],iconRects=[],gridBounds=null,addRect=null;
 let originCx=0,originCy=0,grabOffX=0,grabOffY=0,cLeft=0,cTop=0;
 let originGhost=null,dropHint=null;
 const abort=new AbortController(),opts={signal:abort.signal};

 function removeGhosts(){
   if(originGhost){originGhost.remove();originGhost=null}
   if(dropHint){dropHint.remove();dropHint=null}
 }
 function positionBoxOverIcon(boxEl,icRect){
   if(!boxEl||!icRect)return;
   const lx=(icRect.left-cLeft)/scale;
   const ly=(icRect.top-cTop)/scale;
   const lw=icRect.width/scale;
   const lh=icRect.height/scale;
   boxEl.style.width=lw.toFixed(2)+'px';
   boxEl.style.height=lh.toFixed(2)+'px';
   boxEl.style.transform=`translate3d(${lx.toFixed(2)}px,${ly.toFixed(2)}px,0)`
 }
 function applyDragTransform(){
   const tx=((curX-grabOffX)-originCx)/scale;
   const ty=((curY-grabOffY)-originCy)/scale;
   tileEl.style.transform=`translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) scale(1.07)`
 }
 function resolveTargetIdx(px,py,vcx,vcy){
   if(addRect&&px>=addRect.left&&px<=addRect.right&&py>=addRect.top&&py<=addRect.bottom)return null;
   for(let j=0;j<slotRects.length;j++){
     const r=slotRects[j];
     if(px>=r.left&&px<=r.right&&py>=r.top&&py<=r.bottom)return j===fromIdx?null:j
   }
   for(let j=0;j<slotRects.length;j++){
     const r=slotRects[j];
     if(vcx>=r.left&&vcx<=r.right&&vcy>=r.top&&vcy<=r.bottom)return j===fromIdx?null:j
   }
   const pad=16*scale;
   if(!gridBounds||px<gridBounds.left-pad||px>gridBounds.right+pad||py<gridBounds.top-pad||py>gridBounds.bottom+pad){
     return null
   }
   let best=-1,bestDist=Infinity;
   for(let j=0;j<slotRects.length;j++){
     const r=slotRects[j];
     const d=Math.hypot((px-r.cx)/Math.max(1,r.width),(py-r.cy)/Math.max(1,r.height));
     if(d<bestDist){bestDist=d;best=j}
   }
   if(best>=0&&best!==fromIdx&&bestDist<=0.72)return best;
   return null
 }
 function applyPreview(nextTarget){
   if(nextTarget===targetIdx)return;
   const anim=quickAnimationsOn();
   if(targetIdx!==null){
     const prevEl=nodes[targetIdx];
     if(prevEl){
       prevEl.classList.remove('quick-target');
       if(anim)prevEl.classList.add('quick-preview');
       else prevEl.classList.remove('quick-preview');
       prevEl.style.transform=''
     }
   }
   targetIdx=nextTarget;
   if(targetIdx!==null){
     const tgtEl=nodes[targetIdx];
     const fromR=slotRects[fromIdx];
     const tgtR=slotRects[targetIdx];
     if(tgtEl&&fromR&&tgtR){
       const mdx=(fromR.cx-tgtR.cx)/scale;
       const mdy=(fromR.cy-tgtR.cy)/scale;
       if(anim)tgtEl.classList.add('quick-preview');
       else tgtEl.classList.remove('quick-preview');
       tgtEl.classList.add('quick-target');
       tgtEl.style.transform=`translate3d(${mdx.toFixed(2)}px,${mdy.toFixed(2)}px,0)`
     }
     if(dropHint&&iconRects[targetIdx]){
       positionBoxOverIcon(dropHint,iconRects[targetIdx]);
       dropHint.classList.add('show')
     }
   }else if(dropHint){
     dropHint.classList.remove('show')
   }
 }
 function activate(){
   for(const n of nodes)clearQuickTileAnim(n);
   container.classList.add('quick-dragging');
   const cRect=container.getBoundingClientRect();
   const rects=nodes.map(n=>{
     const r=n.getBoundingClientRect();
     return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,cx:r.left+r.width/2,cy:r.top+r.height/2}
   });
   const sRect=rects[fromIdx];
   if(!sRect||sRect.width<4||sRect.height<4||cRect.width<4){
     container.classList.remove('quick-dragging');
     finish(false);
     return false
   }
   active=true;
   // Cattura sul contenitore #quick (mai sulla singola tile) così nessun movimento DOM può revocare la capture.
   try{container.setPointerCapture(pointer)}catch{}
   scale=(container.offsetWidth>0?cRect.width/container.offsetWidth:1)||1;
   cLeft=cRect.left;cTop=cRect.top;
   slotRects=rects;
   iconRects=nodes.map(n=>{const b=n.querySelector('b');return b?b.getBoundingClientRect():n.getBoundingClientRect()});
   let minL=Infinity,minT=Infinity,maxR=-Infinity,maxB=-Infinity;
   for(const r of slotRects){
     if(r.left<minL)minL=r.left;
     if(r.top<minT)minT=r.top;
     if(r.right>maxR)maxR=r.right;
     if(r.bottom>maxB)maxB=r.bottom
   }
   gridBounds={left:minL,top:minT,right:maxR,bottom:maxB};
   const addEl=container.querySelector('.quick.quickAdd');
   addRect=addEl?addEl.getBoundingClientRect():null;
   originCx=sRect.cx;originCy=sRect.cy;
   grabOffX=startX-originCx;grabOffY=startY-originCy;

   originGhost=el('div','','quick-origin-ghost');
   originGhost.setAttribute('aria-hidden','true');
   positionBoxOverIcon(originGhost,iconRects[fromIdx]);
   dropHint=el('div','','quick-drop-hint');
   dropHint.setAttribute('aria-hidden','true');
   positionBoxOverIcon(dropHint,iconRects[fromIdx]);
   container.prepend(originGhost,dropHint);

   tileEl.classList.add('quick-drag');
   applyDragTransform();
   return true
 }
 function update(){
   if(!active||!tileEl.isConnected)return finish(false);
   applyDragTransform();
   const nextTarget=resolveTargetIdx(curX,curY,curX-grabOffX,curY-grabOffY);
   applyPreview(nextTarget)
 }
 function finish(commit){
   if(quickDrag!==finish)return;
   abort.abort();
   if(moveRaf){
     cancelAnimationFrame(moveRaf);
     moveRaf=0
   }
   if(commit&&active)update();
   quickDrag=null;
   if(!active)return;
   try{if(container.hasPointerCapture(pointer))container.releasePointerCapture(pointer)}catch{}
   container.classList.remove('quick-dragging');
   removeGhosts();
   quickSuppressClick=true;
   clearTimeout(quickSuppressTimer);
   quickSuppressTimer=setTimeout(()=>{quickSuppressClick=false},80);

   const anim=quickAnimationsOn();
   const doSwap=!!(commit&&targetIdx!==null&&targetIdx!==fromIdx&&nodes[targetIdx]);

   if(!commit){
     for(const n of nodes)clearQuickTileAnim(n);
     renderQuick();
     return
   }

   if(!doSwap){
     for(const n of nodes){if(n!==tileEl)clearQuickTileAnim(n)}
     if(!anim){
       clearQuickTileAnim(tileEl);
       renderQuick();
       return
     }
     tileEl.classList.remove('quick-drag');
     tileEl.classList.add('quick-return');
     void tileEl.offsetWidth;
     tileEl.style.transform='translate3d(0,0,0) scale(1)';
     let settled=false;
     const doneReturn=(skipRender=false)=>{
       if(settled)return;
       settled=true;
       if(quickSettleFinish===doneReturn)quickSettleFinish=null;
       clearTimeout(retTimer);
       tileEl.removeEventListener('transitionend',onRetEnd);
       clearQuickTileAnim(tileEl);
       if(!skipRender)renderQuick()
     };
     const onRetEnd=ev=>{if(ev.target===tileEl&&ev.propertyName==='transform')doneReturn(false)};
     const retTimer=setTimeout(()=>doneReturn(false),300);
     quickSettleFinish=doneReturn;
     tileEl.addEventListener('transitionend',onRetEnd);
     return
   }

   // Commit diretto 1-a-1: aggiorna subito array e persistenza prima delle animazioni finali.
   const swapTo=targetIdx;
   const targetEl=nodes[swapTo];
   const dragVis=tileEl.getBoundingClientRect();
   const tgtVis=targetEl.getBoundingClientRect();
   [quick[fromIdx],quick[swapTo]]=[quick[swapTo],quick[fromIdx]];
   save('quick',quick);

   if(!anim){
     for(const n of nodes)clearQuickTileAnim(n);
     renderQuick();
     return
   }

   for(const n of nodes){if(n!==tileEl&&n!==targetEl)clearQuickTileAnim(n)}
   tileEl.classList.remove('quick-drag');
   targetEl.classList.remove('quick-preview','quick-target');
   swapDomNodes(tileEl,targetEl);

   const destSlot=slotRects[swapTo];
   const origSlot=slotRects[fromIdx];
   const sdx=((dragVis.left+dragVis.width/2)-destSlot.cx)/scale;
   const sdy=((dragVis.top+dragVis.height/2)-destSlot.cy)/scale;
   const tdx=((tgtVis.left+tgtVis.width/2)-origSlot.cx)/scale;
   const tdy=((tgtVis.top+tgtVis.height/2)-origSlot.cy)/scale;

   tileEl.style.transition='none';
   tileEl.style.transform=`translate3d(${sdx.toFixed(2)}px,${sdy.toFixed(2)}px,0) scale(1.07)`;
   if(Math.hypot(tdx,tdy)>0.5){
     targetEl.style.transition='none';
     targetEl.style.transform=`translate3d(${tdx.toFixed(2)}px,${tdy.toFixed(2)}px,0)`
   }else{
     targetEl.style.transition='';
     targetEl.style.transform=''
   }
   void tileEl.offsetWidth;

   tileEl.classList.add('quick-settle','quick-landed');
   tileEl.style.transition='';
   tileEl.style.transform='translate3d(0,0,0) scale(1)';
   if(Math.hypot(tdx,tdy)>0.5){
     targetEl.classList.add('quick-flip');
     targetEl.style.transition='';
     targetEl.style.transform='translate3d(0,0,0)'
   }

   let settled=false;
   const doneSettle=(skipRender=false)=>{
     if(settled)return;
     settled=true;
     if(quickSettleFinish===doneSettle)quickSettleFinish=null;
     clearTimeout(settleTimer);
     clearQuickTileAnim(tileEl);
     clearQuickTileAnim(targetEl);
     if(!skipRender)renderQuick()
   };
   const settleTimer=setTimeout(()=>doneSettle(false),390);
   quickSettleFinish=doneSettle
 }

 quickDrag=finish;
 window.addEventListener('pointermove',ev=>{
   if(ev.pointerId!==pointer)return;
   curX=ev.clientX;curY=ev.clientY;
   if(!active){
     if(Math.hypot(curX-startX,curY-startY)<6)return;
     if(!activate())return
   }
   if(!moveRaf)moveRaf=requestAnimationFrame(()=>{moveRaf=0;update()})
 },opts);
 window.addEventListener('pointerup',ev=>{if(ev.pointerId===pointer){curX=ev.clientX;curY=ev.clientY;finish(true)}},opts);
 window.addEventListener('pointercancel',ev=>{if(ev.pointerId===pointer)finish(false)},opts);
 container.addEventListener('lostpointercapture',ev=>{if(ev.target===container&&ev.pointerId===pointer)finish(false)},opts);
 window.addEventListener('blur',()=>finish(false),opts);
 window.addEventListener('resize',()=>finish(false),opts);
 window.addEventListener('keydown',ev=>{
   if(ev.key==='Escape'){
     if(active){ev.preventDefault();ev.stopPropagation()}
     finish(false)
   }
 },{signal:abort.signal,capture:true})
}
function renderQuick(){
 if(quickDrag)quickDrag(false);
 if(quickSettleFinish)quickSettleFinish(true);
 $('quick').replaceChildren();
 quick.forEach(([name,url,key,rawIc],i)=>{
    const b=button('',e=>{if(quickSuppressClick){e.preventDefault();e.stopPropagation();return}navigate(url)},'quick');b.title=name+tr(' · Right-click to edit');
    b.ondragstart=e=>e.preventDefault();
    b.onpointerdown=e=>beginQuickDrag(e,b);
    b.onmousedown=e=>{if(e.button===1)e.preventDefault()};
    b.onauxclick=e=>{if(e.button===1){e.preventDefault();openInBackground(url)}};
    const tile=el('b');
    const ic=validQuickIcon(rawIc);
    if(ic?.type==='image'){
      const img=document.createElement('img');img.className='quickImg';img.alt='';img.decoding='async';img.draggable=false;img.src=ic.data;
      img.onerror=()=>{img.replaceWith(el('span',(name||'?').slice(0,1).toUpperCase(),'quickGlyph'))};
      tile.append(img)
    }else if(ic?.type==='text'){
      tile.append(el('span',ic.value,'quickGlyph'))
    }else if(key&&(Object.hasOwn(art,key)||Object.hasOwn(logos,key))){
      tile.append(icon(key))
    }else{
      const host=normalizeHostKey(hostname(url));
      const favChain=faviconCandidateChain(host,false,'');
      if(favChain.length){
        const img=document.createElement('img');img.className='quickImg quickFavAuto';img.alt='';img.decoding='async';img.draggable=false;
        const syncCompact=()=>{const d=Math.max(img.naturalWidth||0,img.naturalHeight||0);img.classList.toggle('quickFavCompact',d>0&&d<32)};
        loadFaviconChain(img,favChain,()=>img.replaceWith(el('span',(name||'?').slice(0,1).toUpperCase(),'quickGlyph')),syncCompact);
        tile.append(img)
      }else{
        tile.textContent=(name||'?').slice(0,1).toUpperCase()
      }
    }
    b.append(tile,el('span',name));
    b.oncontextmenu=e=>{
      e.preventDefault();
      if(quickDrag){quickDrag(false);return}
      const idx=[...$('quick').querySelectorAll('.quick:not(.quickAdd)')].indexOf(b);
      editQuick(idx>=0?idx:i)
    };
    $('quick').append(b)
 });
 if(quick.length<MAX_QUICK){
   const a=button('',()=>editQuick(),'quick quickAdd'),plus=el('b');
   a.ondragstart=e=>e.preventDefault();
   plus.append(icon('plus'));a.append(plus,el('span',tr('Add')));$('quick').append(a)
 }
}
function hideFloat(keepMenus=false){
 closeHints();$('engines').hidden=true;$('provider').setAttribute('aria-expanded','false');
 if(!keepMenus){closeHomeMenu();closeHomeTextEditor();closeAddrMenu()}
}
function engineState(){
 const p=$('provider');
 if(p){
   p.title=tr('Search · ')+tr(engine);
   p.setAttribute('aria-label',tr('Choose a search engine. Current engine is ')+tr(engine))
 }
 const ic=$('providerIcon');
 if(ic){
   ic.replaceChildren(engineLogo(engine))
 }
 syncSearchBang()
}
function syncSearchBang(){
 const inp=$('search'),chip=$('bangChip'),ic=$('providerIcon');
 if(!inp||!chip||!ic)return;
 const hit=parseSearchBang(inp.value);
 if(hit){
   chip.textContent=hit.name;
   chip.hidden=false;
   ic.hidden=true
 }else{
   chip.hidden=true;
   chip.textContent='';
   ic.hidden=false
 }
}
if($('search'))$('search').addEventListener('input',syncSearchBang);
if($('searchPalette'))$('searchPalette').onclick=()=>commands(false);
$('provider').onclick=()=>{
 const pop=$('engines'),wasOpen=!pop.hidden;if(modal.open)modal.close();hideFloat();if(wasOpen)return;
 pop.replaceChildren();
 for(const key of Object.keys(engines)){
   const active=key===engine;
   const b=button('',()=>{engine=key;save('engine',key);engineState();hideFloat();$('search').focus()},active?'selected':'');
   b.setAttribute('aria-pressed',String(active));
   b.append(engineLogo(key),el('span',tr(key),'engName'));
   if(active){
     const chk=icon('check');
     chk.classList.add('engCheck');
     b.append(chk)
   }
   pop.append(b)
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
let owner=null,pick=-1,suggestItems=[],suggestOverlay=false,blurTimer=0,suggestTimer=0,suggestSeq=0,lastSuggestSeq=0,lastSuggestItems=[],lastAddrDelete=false,inlineAuto=null;
const results=$('suggest');
function isEphemeralDownloadUrl(rawUrl){
 if(!rawUrl||typeof rawUrl!=='string')return false;
 try{
   const u=new URL(rawUrl);
   const h=normalizeHostKey(u.hostname);
   if(h==='release-assets.githubusercontent.com'||h==='objects.githubusercontent.com'||h==='codeload.github.com'||h.endsWith('.r2.cloudflarestorage.com'))return true;
   const q=u.search.toLowerCase();
   if(q.includes('response-content-disposition=attachment')||q.includes('content-disposition=attachment'))return true;
   const p=u.pathname.toLowerCase();
   if(/\.(?:exe|msi|zip|7z|rar|dmg|iso|apk|tar\.gz|tgz)$/.test(p)&&(q.includes('sig=')||q.includes('signature=')||q.includes('x-amz-signature=')||q.includes('token=')||q.includes('expires=')||q.includes('se=')))return true;
   return false
 }catch{return false}
}
function isSearchEnginePage(rawUrl){
 if(!rawUrl||typeof rawUrl!=='string')return false;
 try{
   const u=new URL(rawUrl);
   const h=normalizeHostKey(u.hostname);
   const p=u.pathname.toLowerCase();
   const hasQ=u.searchParams.has('q')||u.searchParams.has('query')||u.searchParams.has('text');
   if((/^google\./.test(h)||/\.google\./.test(h))&&p.startsWith('/search'))return true;
   if((h==='bing.com'||h.endsWith('.bing.com'))&&p.startsWith('/search'))return true;
   if((h==='duckduckgo.com'||h.endsWith('.duckduckgo.com'))&&u.searchParams.has('q'))return true;
   if((h==='startpage.com'||h.endsWith('.startpage.com'))&&p.startsWith('/sp/search'))return true;
   if((h==='qwant.com'||h.endsWith('.qwant.com'))&&u.searchParams.has('q'))return true;
   if((h==='ya.ru'||/^yandex\./.test(h)||/\.yandex\./.test(h))&&p.startsWith('/search'))return true;
   if((p==='/search'||p.endsWith('/search'))&&(u.searchParams.has('q')||u.searchParams.has('text')))return true;
   if(p.startsWith('/search/')&&hasQ)return true;
   return false
 }catch{return false}
}
function buildFrecencyData(personal){
 const now=Date.now();
 const urlMap=new Map();
 const hostScores=new Map();
 const addHostScore=(host,delta)=>{if(host)hostScores.set(host,(hostScores.get(host)||0)+delta)};
 const touch=(rawUrl,title,bonus,sourceType,at=0,countVisit=false)=>{
   const url=safeURL(rawUrl);if(!url||isEphemeralDownloadUrl(url))return;
   const host=normalizeHostKey(hostname(url));
   const searchPage=isSearchEnginePage(url);
   let entry=urlMap.get(url);
   if(!entry){
     entry={url,host,title:String(title||host||url),score:0,visits:0,searchPage,hasTab:false,switchTabId:0,type:sourceType};
     urlMap.set(url,entry)
   }else{
     if(title&&(!entry.title||entry.title===entry.host))entry.title=String(title);
     if(sourceType==='layers')entry.type='layers';
   }
   entry.score+=bonus;
   if(countVisit){
     const ageHours=Math.max(0,(now-(Number(at)||0))/3600000);
     const decay=1/(1+ageHours/48);
     const pts=10*decay;
     entry.visits++;
     entry.score+=pts;
     if(!searchPage)addHostScore(host,pts)
   }else if(!searchPage){
     addHostScore(host,bonus)
   }
 };
 if(personal){
   for(const t of tabs){
     if(isHome(t)||temporary(t)||!t.url)continue;
     touch(t.url,t.title,30,'layers',now,false);
     const entry=urlMap.get(safeURL(t.url));
     if(entry){entry.hasTab=true;entry.switchTabId=t.id}
   }
   for(const [title,url] of quick)touch(url,title,40,'globe',0,false);
   for(const m of marks)touch(m.url,m.title,25,'globe',0,false);
   if(logOn){
     for(const v of visits)touch(v.url,v.title,0,'globe',v.at,true)
   }
 }
 for(const entry of urlMap.values()){
   if(entry.searchPage)entry.score-=80;
   if(!entry.switchTabId&&personal){
     const openTab=tabs.find(t=>!isHome(t)&&!temporary(t)&&t.url&&(t.url===entry.url||(!entry.searchPage&&!isSearchEnginePage(t.url)&&entry.host&&normalizeHostKey(hostname(t.url))===entry.host)));
     if(openTab){entry.switchTabId=openTab.id;entry.hasTab=true;entry.type='layers'}
   }
 }
 return {urlMap,hostScores}
}
function findBestInlineHost(raw){
 const prefix=String(raw||'').trim().toLowerCase().replace(/^www\./,'');
 if(prefix.length<2||/\s/.test(prefix)||prefix.includes('://'))return '';
 const {hostScores}=buildFrecencyData(!temporary(current));
 let bestHost='',bestScore=-Infinity;
 for(const [host,score] of hostScores){
   if(host&&host.startsWith(prefix)&&host.length>prefix.length&&score>bestScore){
     bestScore=score;bestHost=host
   }
 }
 return bestHost
}
function rankOmniboxCandidates(rawQ){
 const trimmed=String(rawQ||'').trim();
 const bangHit=parseSearchBang(trimmed);
 if(bangHit){
   const bangTitle=bangHit.isHome
     ?t3('Apri '+bangHit.name,'Open '+bangHit.name,'Открыть '+bangHit.name)
     :t3('Cerca «'+bangHit.query+'» su '+bangHit.name,'Search «'+bangHit.query+'» on '+bangHit.name,'Найти «'+bangHit.query+'» в '+bangHit.name);
   return [{
     title:bangTitle,
     queryText:trimmed,
     type:bangHit.isHome?'globe':'search',
     url:bangHit.url,
     sub:bangHit.domain,
     switchTabId:0,
     badge:''
   }]
 }
 if(trimmed.startsWith('!')&&!/\s/.test(trimmed)){
   const pfx=trimmed.toLowerCase();
   const bangList=[];
   for(const [code,def] of Object.entries(SEARCH_BANGS)){
     if(code.startsWith(pfx)){
       bangList.push({
         title:code+' — '+def.name,
         queryText:code+' ',
         bangComplete:code+' ',
         type:'search',
         url:'',
         sub:def.domain,
         switchTabId:0,
         badge:''
       })
     }
   }
   if(bangList.length)return bangList.slice(0,10)
 }
 const q=norm(trimmed);
 const qHost=trimmed.toLowerCase().replace(/^www\./,'');
 const isSingleToken=!trimmed.includes(' ')&&qHost.length>=1;
 const personal=!temporary(current);
 const badgeText=t3('Passa a questa scheda','Switch to this tab','Перейти на вкладку');
 const searchLabel=t3('Cerca «'+trimmed+'» su '+tr(engine),'Search «'+trimmed+'» on '+tr(engine),'Найти «'+trimmed+'» в '+tr(engine));
 const searchEntry={title:searchLabel,queryText:trimmed,type:'search',url:'',sub:tr(engine),switchTabId:0,badge:''};

 const aliases={youtube:'yt video musica streaming ютуб',telegram:'tg chat messaggi телеграм',github:'gh codice repo гитхаб',vk:'вк вконтакте',google:'ricerca mail maps',wikipedia:'wiki enciclopedia'};
 const {urlMap,hostScores}=buildFrecencyData(personal);
 const ranked=[];
 const seenHosts=new Set();
 for(const entry of urlMap.values()){
   const titleNorm=norm(entry.title);
   const hostNorm=entry.host;
   const aliasStr=aliases[titleNorm]||'';
   const hostPrefixMatch=isSingleToken&&!!hostNorm&&hostNorm.startsWith(qHost);
   const hay=norm(entry.title+' '+entry.url+' '+hostNorm+' '+aliasStr);
   if(!hostPrefixMatch&&!hay.includes(q))continue;
   let score=entry.score;
   if(hostPrefixMatch)score+=120+(hostScores.get(hostNorm)||0)*0.35;
   else if(titleNorm.startsWith(q))score+=35;
   else if(hostNorm&&hostNorm.includes(qHost)&&isSingleToken)score+=20;
   ranked.push({
     title:entry.title||hostNorm||entry.url,
     type:entry.switchTabId?'layers':entry.type,
     url:entry.url,
     sub:hostNorm||hostname(entry.url),
     switchTabId:entry.switchTabId||0,
     badge:entry.switchTabId?badgeText:'',
     hostPrefixMatch:hostPrefixMatch&&!entry.searchPage,
     searchPage:entry.searchPage,
     score
   })
 }
 ranked.sort((a,b)=>b.score-a.score);

 const deduped=[];
 const seenUrls=new Set();
 for(const cand of ranked){
   if(seenUrls.has(cand.url))continue;
   seenUrls.add(cand.url);
   if(!cand.searchPage&&cand.sub&&seenHosts.has(cand.sub)&&!cand.switchTabId&&deduped.length>=3)continue;
   if(!cand.searchPage&&cand.sub)seenHosts.add(cand.sub);
   deduped.push(cand);
   if(deduped.length>=6)break
 }

 const recents=[];
 if(personal&&logOn){
   for(const s of searches){
     if(norm(s.title).startsWith(q)&&norm(s.title)!==q){
       recents.push({title:s.title,queryText:s.title,type:'recent',url:'',sub:tr('Recent'),switchTabId:0,badge:''});
       if(recents.length>=2)break
     }
   }
 }

 const dictItems=[];
 const seenTitles=new Set([q,...recents.map(r=>norm(r.title)),...deduped.map(d=>norm(d.title))]);
 for(const word of dictionary(q)){
   const wn=norm(word);
   if(seenTitles.has(wn))continue;
   seenTitles.add(wn);
   dictItems.push({title:word,queryText:word,type:'search',url:'',sub:tr(engine),switchTabId:0,badge:''});
   if(dictItems.length>=4)break
 }

 const topSite=deduped[0];
 const strongDomain=isSingleToken&&topSite&&topSite.hostPrefixMatch&&!topSite.searchPage;
 const out=[];
 if(strongDomain){
   out.push(topSite,searchEntry,...deduped.slice(1),...recents,...dictItems)
 }else{
   out.push(searchEntry,...deduped,...recents,...dictItems)
 }
 return out.slice(0,10)
}
function activateSuggestItem(it){
 if(!it)return;
 inlineAuto=null;
 if(it.bangComplete){
   const targetField=owner||$('search');
   if(targetField){
     targetField.value=it.bangComplete;
     targetField.focus();
     targetField.setSelectionRange(it.bangComplete.length,it.bangComplete.length);
     if(targetField===$('search')){current.draft=targetField.value;syncSearchBang()}
     suggest(targetField)
   }
   return
 }
 if(it.switchTabId){
   const target=tabs.find(t=>t.id===it.switchTabId);
   if(target){current=target;showTab();closeHints();return}
 }
 if(it.url)navigate(it.url);
 else submitText(it.queryText??it.title)
}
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
   const badgeLabel=t3('Passa a questa scheda','Switch to this tab','Перейти на вкладку');
   send('overlay-suggest',Math.floor(rect.left),y,Math.ceil(rect.width),'',suggestItems.map(o=>({title:o.title,type:o.type,sub:o.sub||(o.url?hostname(o.url):o.type==='recent'?tr('Recent'):tr(engine)),canDelete:o.type==='recent',badge:o.switchTabId?badgeLabel:''})),pick,lastSuggestSeq);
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
 const isAddr=field===$('address');
 const effectiveVal=(isAddr&&inlineAuto)?inlineAuto.typed:field.value;
 const rawQ=isAddr&&effectiveVal===displayURL()?'':effectiveVal.trim();
 const q=norm(rawQ);
 if(isAddr&&!q){closeHints();return}
 let options=[];
 const personal=!temporary(current);
 if(!q){
   const seen=new Set();
   if(personal&&logOn){
     for(const s of searches){
       const key=norm(s.title);
       if(!key||seen.has(key))continue;
       seen.add(key);
       options.push({title:s.title,queryText:s.title,type:'recent',url:'',sub:tr('Recent'),switchTabId:0,badge:''});
       if(options.length>=5)break
     }
   }
 }else{
   options=rankOmniboxCandidates(rawQ)
 }
 if(!options.length){closeHints();return}
 $('engines').hidden=true;$('provider').setAttribute('aria-expanded','false');
 owner=field;pick=q?0:-1;suggestItems=options;
 if(pick<0)field.removeAttribute('aria-activedescendant');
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
 if(!q)results.append(el('div',tr('Recent searches'),'hintTitle'));
 options.forEach((o,i)=>{
    const {title,type,url,sub,switchTabId,badge}=o;
    const row=el('div','','hintRow'),b=button('',()=>activateSuggestItem(o),'choice');
    b.id='hint-'+i;b.tabIndex=-1;b.setAttribute('role','option');b.setAttribute('aria-selected',String(i===pick));
    b.append(icon(type),el('span',title));
    if(switchTabId&&badge)b.append(el('em',badge,'hintBadge'));
    b.append(el('small',sub||(url?hostname(url):type==='recent'?tr('Recent'):tr(engine))));
    row.append(b);
    if(type==='recent'){
       const x=button('',()=>forget(title),'forget');x.title=tr('Remove search');x.tabIndex=-1;
       x.setAttribute('aria-label',tr('Remove search ')+title);x.append(icon('x'));row.append(x)
    }
    results.append(row)
 });
 if(pick>=0)field.setAttribute('aria-activedescendant','hint-'+pick);
 field.setAttribute('aria-expanded','true');results.hidden=false;placeHints()
}
results.onmousedown=e=>e.preventDefault();
window.addEventListener('resize',placeHints);
window.addEventListener('blur',()=>{inlineAuto=null;if(suggestOverlay){clearTimeout(blurTimer);blurTimer=setTimeout(()=>{if(suggestOverlay&&!document.hasFocus())closeHints()},110)}});
for(const field of [$('address'),$('search')]){
 field.setAttribute('role','combobox');field.setAttribute('aria-controls','suggest');
 field.setAttribute('aria-autocomplete','list');field.setAttribute('aria-expanded','false');
 field.onfocus=()=>{clearTimeout(blurTimer);clearTimeout(suggestTimer);if(field===$('address')){field.select();if(!field.value.trim()||field.value===displayURL()){closeHints();return}}suggest(field)};
 field.onclick=()=>{clearTimeout(blurTimer);if(field===$('address')&&(!field.value.trim()||field.value===displayURL())){closeHints();return}if(!owner)suggest(field)};
 field.addEventListener('beforeinput',e=>{
   if(field!==$('address'))return;
   if(e.inputType&&e.inputType.startsWith('delete'))lastAddrDelete=true;
   else if(e.inputType&&e.inputType.startsWith('insert'))lastAddrDelete=false
 });
 field.oninput=()=>{
   if(field===$('search')){current.draft=field.value;suggest(field);return}
   inlineAuto=null;
   const raw=field.value;
   if(!raw.trim()){lastAddrDelete=false;clearTimeout(suggestTimer);closeHints();return}
   const caretAtEnd=field.selectionStart===raw.length&&field.selectionEnd===raw.length;
   const canInline=!lastAddrDelete&&caretAtEnd&&raw.length>=2&&!/\s/.test(raw)&&!raw.includes('://')&&!raw.startsWith('!')&&hints&&!temporary(current);
   if(canInline){
     const bestHost=findBestInlineHost(raw);
     if(bestHost&&bestHost.length>raw.length){
       field.value=raw+bestHost.slice(raw.length);
       field.setSelectionRange(raw.length,bestHost.length);
       inlineAuto={typed:raw,full:bestHost}
     }
   }
   lastAddrDelete=false;
   clearTimeout(suggestTimer);
   suggestTimer=setTimeout(()=>suggest(field),45)
 };
 field.onblur=()=>{
   if(field===$('address'))inlineAuto=null;
   clearTimeout(blurTimer);
   blurTimer=setTimeout(()=>{
     if(document.activeElement===field)return;
     if(owner===field)closeHints();
     if(field===$('address')){field.value=displayURL();field.scrollLeft=0}
   },110)
 };
 field.onkeydown=e=>{
    if(e.isComposing)return;
    if(field===$('address')){
      if(e.key==='Backspace'||e.key==='Delete'){lastAddrDelete=true;inlineAuto=null}
      else if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key.length===1){lastAddrDelete=false}
    }
    const arrow=e.key==='ArrowDown'||e.key==='ArrowUp';
    if(arrow&&!owner)suggest(field);
    if(e.key==='Escape'){
       e.preventDefault();e.stopPropagation();
       if(field===$('address')){inlineAuto=null;closeAddrMenu()}
       closeHomeTextEditor();hideFloat();
       if(!owner){field.blur();if(field===$('address')&&current?.url)send('focus-tab')}
       return
    }
    if(e.key==='Enter'&&field===$('address')&&inlineAuto&&pick<0&&field.value.toLowerCase()===inlineAuto.full){
       e.preventDefault();
       const dest='https://'+inlineAuto.full+'/';
       inlineAuto=null;closeHints();navigate(dest);return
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
       const it=suggestItems[pick];
       if(it)activateSuggestItem(it)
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
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.query,#address,#suggest'))hideFloat(true)});
document.addEventListener('focusin',e=>{if(!e.target.closest('.query,#address,#suggest'))hideFloat(true)});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='k'){e.preventDefault();key('commands');return}
 if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='j'){e.preventDefault();key('downloads');return}
 if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.shiftKey&&e.key.toLowerCase()==='c'){e.preventDefault();key('copy-url');return}
 if(e.key==='F5'||((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='r')){e.preventDefault();if(current?.url)key('reload');return}
 if(e.key==='Escape'){
    if(modal.open&&!box.inert){e.preventDefault();dismissPanel();return}
    closeAddrMenu();closeHomeMenu();closeHomeTextEditor();hideFloat();if(e.target?.closest?.('#engines'))$('provider').focus()
 }
 if(e.key==='/'&&!current.updates&&!current.url&&!modal.open&&!e.ctrlKey&&!e.altKey&&document.activeElement.tagName!=='INPUT'){e.preventDefault();$('search').focus()}
 if(!['ArrowDown','ArrowUp'].includes(e.key)||!e.target.closest('.query'))return;
 const choices=[...document.querySelectorAll('#engines:not([hidden]) button')];if(!choices.length)return;
 e.preventDefault();const ix=choices.indexOf(document.activeElement);
 choices[ix<0?(e.key==='ArrowDown'?0:choices.length-1):(ix+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length].focus()
});
let addrMenuEl=null,addrMenuReq=0,addrMenuClip='';
function closeAddrMenu(){if(addrMenuEl){addrMenuEl.hidden=true;addrMenuEl.replaceChildren()}}
function runAddrPasteAndGo(rawText){
 const txt=String(rawText??'').replace(/[\r\n\t]+/g,' ').trim();
 if(!txt)return;
 closeHints();closeAddrMenu();
 submitText(txt)
}
function openAddrMenu(x,y){
 closeHomeMenu();closeHomeTextEditor();hideFloat();
 if(!addrMenuEl){
   addrMenuEl=el('div','','');addrMenuEl.id='addrMenu';addrMenuEl.setAttribute('role','menu');addrMenuEl.hidden=true;
   addrMenuEl.onmousedown=e=>e.preventDefault();
   document.body.append(addrMenuEl)
 }
 const addr=$('address');
 const hasSel=addr.selectionStart!==addr.selectionEnd;
 const hasVal=!!addr.value;
 const cleanClip=String(addrMenuClip||'').trim();
 const clipIsUrl=!!(cleanClip&&!/[\r\n]/.test(cleanClip)&&toURL(cleanClip,false));
 const pasteGoLabel=clipIsUrl
   ?t3('Incolla e vai','Paste and go','Вставить и перейти')
   :t3('Incolla e cerca','Paste and search','Вставить и найти');
 const mk=(lbl,fn,sc='',disabled=false)=>{
   const b=button('',()=>{closeAddrMenu();fn()});
   b.setAttribute('role','menuitem');b.disabled=disabled;
   b.append(el('span',lbl));
   if(sc)b.append(el('small',sc));
   return b
 };
 addrMenuEl.replaceChildren(
   mk(t3('Taglia','Cut','Вырезать'),()=>{
     const s=addr.value.slice(addr.selectionStart,addr.selectionEnd);
     if(s){send('copy-text',s);addr.setRangeText('',addr.selectionStart,addr.selectionEnd,'start');addr.dispatchEvent(new Event('input',{bubbles:true}))}
   },'Ctrl+X',!hasSel),
   mk(t3('Copia','Copy','Копировать'),()=>{
     const s=hasSel?addr.value.slice(addr.selectionStart,addr.selectionEnd):addr.value;
     if(s)send('copy-text',(!hasSel&&safeURL(s))?stripTrackingParamsClient(s):s)
   },'Ctrl+C',!hasVal),
   mk(t3('Incolla','Paste','Вставить'),()=>{
     addr.focus({preventScroll:true});
     if(addrMenuClip){addr.setRangeText(addrMenuClip,addr.selectionStart,addr.selectionEnd,'end');addr.dispatchEvent(new Event('input',{bubbles:true}))}
     else send('clipboard-read','paste:'+addrMenuReq)
   },'Ctrl+V',false),
   el('div','','addrSep'),
   mk(pasteGoLabel,()=>{
     if(cleanClip)runAddrPasteAndGo(cleanClip);
     else send('clipboard-read','go:'+addrMenuReq)
   },'',false)
 );
 addrMenuEl.hidden=false;
 const mw=addrMenuEl.offsetWidth||200,mh=addrMenuEl.offsetHeight||156;
 const fx=Math.max(8,Math.min(innerWidth-mw-8,x));
 const fy=Math.max(8,Math.min(innerHeight-mh-8,y));
 addrMenuEl.style.left=fx+'px';
 addrMenuEl.style.top=fy+'px';
 addrMenuEl.style.setProperty('--menu-ox',(fx<x-8?'right ':'left ')+(fy<y-8?'bottom':'top'))
}
document.addEventListener('pointerdown',e=>{
 if(addrMenuEl&&!addrMenuEl.hidden&&!e.target.closest('#addrMenu'))closeAddrMenu();
 if(homeMenuEl&&!homeMenuEl.hidden&&!e.target.closest('#homeMenu'))closeHomeMenu();
 if(htEditorEl&&!htEditorEl.hidden&&!e.target.closest('#homeTextEditor')&&!e.target.closest('.htPencilBtn'))closeHomeTextEditor()
});
window.addEventListener('blur',()=>{closeAddrMenu();closeHomeMenu();closeHomeTextEditor();hideFloat()});
document.addEventListener('contextmenu',e=>{
 if(e.target===$('address')){
   e.preventDefault();
   const x=e.clientX,y=e.clientY;
   addrMenuClip='';
   const req=++addrMenuReq;
   if(_wryIpc){
     openAddrMenu(x,y);
     send('clipboard-read','menu:'+req)
   }else{
     navigator.clipboard?.readText().then(t=>{addrMenuClip=String(t||'');openAddrMenu(x,y)}).catch(()=>openAddrMenu(x,y))
   }
   return
 }
 if(!e.target.closest('input,textarea')){
   e.preventDefault();
   const onHome=current&&!current.url&&!current.updates&&!modal.open&&!isCertIssue(current.issue);
   if(onHome&&e.target.closest('main')&&!e.target.closest('#center,#clock,footer,#hiddenMode,#suggest,#engines,#panel')){
     openHomeMenu(e.clientX,e.clientY)
   }
 }
});
function clearTabBackdrop(){const b=$('tabBackdrop');if(b){b.hidden=true;b.onload=null;b.onerror=null;b.removeAttribute('src')}}
function syncPanel(){
 if(!modal.open)return;
 const over=!!current?.url&&!isPageIssue(current.issue);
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
let panelCloseTimer=0,panelClosing=false,panelEndFn=null,panelPrepTimer=0;
function uiMotionEnabled(){
 return effects&&fpsMode!=='off'&&!matchMedia('(prefers-reduced-motion: reduce)').matches
}
function panelCloseMs(){
 if(!uiMotionEnabled())return 0;
 return ({fast:90,normal:115,slow:135})[speed]||115
}
function finishPanelPrepare(){
 clearTimeout(panelPrepTimer);panelPrepTimer=0;
 if(!modal.open||!modal.classList.contains('panel-preparing'))return;
 modal.classList.remove('panel-preparing');
 void modal.offsetWidth;
 modal.classList.add('is-open')
}
function cancelPanelClose(){
 clearTimeout(panelCloseTimer);panelCloseTimer=0;
 clearTimeout(panelPrepTimer);panelPrepTimer=0;
 if(panelEndFn){modal.removeEventListener('animationend',panelEndFn);panelEndFn=null}
 panelClosing=false;
 modal.classList.remove('is-closing','panel-preparing');
 document.body.classList.remove('panel-closing');
 box.inert=false
}
function dismissPanel(){
 if(clearing||!modal.open||panelClosing)return;
 const ms=panelCloseMs();
 if(!ms){modal.close();return}
 panelClosing=true;
 box.inert=true;
 modal.classList.remove('is-open','panel-preparing');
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
 if(title!==tr('Protected note')){notePending=null;const pn=$('privateNote');if(pn)pn.value=''}
 if(title!==tr('History'))refreshHistory=null;
 hideFloat();
 const isSite=mode==='site';
 const isPalette=mode==='palette';
 const isPopover=!isSite&&!isPalette&&title===tr('Menu');
 const isHistory=!isSite&&!isPalette&&title===tr('History');
 const isDrawer=!isSite&&!isPalette&&!isPopover&&(side||isHistory);
 modal.classList.toggle('side',side&&!isSite);
 modal.classList.toggle('compact',isPopover);
 modal.classList.toggle('panel-site',isSite);
 modal.classList.toggle('panel-palette',isPalette);
 modal.classList.toggle('panel-popover',isPopover);
 modal.classList.toggle('panel-drawer',isDrawer);
 modal.classList.toggle('panel-modal',!isSite&&!isPalette&&!isPopover&&!isDrawer);
 if(!isSite){openSitePopoverCtx=null;modal.style.removeProperty('--site-x');modal.style.removeProperty('--site-y')}
 $('heading').textContent=title;$('return').hidden=!back;$('return').onclick=back;
 box.replaceChildren(...items);box.scrollTop=0;
 box.inert=false;
 const wasOpen=modal.open;
 const over=!!current?.url&&!isPageIssue(current.issue)&&!!_wryIpc;
 if(!wasOpen){
   modal.classList.remove('is-open','is-closing','panel-preparing');
   modal.showModal();
   updateMotion();
   if(over){
     // Attende il decode di #tabBackdrop + double-rAF prima di lanciare il pop-in (zero flash nero, animazione integra).
     modal.classList.add('panel-preparing');
     panelPrepTimer=setTimeout(finishPanelPrepare,260)
   }else{
     void modal.offsetWidth;
     modal.classList.add('is-open')
   }
 }else{
   modal.classList.remove('panel-preparing');
   modal.classList.add('is-open');
   if(uiMotionEnabled()){
     box.classList.remove('panel-switch');
     void box.offsetWidth;
     box.classList.add('panel-switch')
   }
 }
 syncPanel();
 box.inert=false;
}
function openPanel(heading,...items){dialog(heading,items)}
let keepAddressFocus=false;
modal.onclose=()=>{if(!modal.open){openSitePopoverCtx=null;settingsAnimRefresh=null;cancelPanelClose();modal.classList.remove('is-open','panel-site','panel-palette','panel-preparing');box.classList.remove('panel-switch');modal.style.removeProperty('--site-x');modal.style.removeProperty('--site-y');clearTabBackdrop();const keepAddr=keepAddressFocus;keepAddressFocus=false;clearTimeout(transferTimer);pendingApply=null;refreshHistory=null;send('panel-close',keepAddr?0:1);const hideForErr=isPageIssue(current.issue);if(!keepAddr)send('show',(!hideForErr&&current.url)?current.id:0);updateMotion();if(prompts.size)showPrompt()}};
window.addEventListener('resize',()=>{if(modal.open&&modal.classList.contains('panel-site'))modal.close()});
$('dismiss').onclick=dismissPanel;
modal.oncancel=e=>{e.preventDefault();dismissPanel()};
modal.onclick=e=>{if(e.target===modal&&!clearing){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismissPanel()}};
function hostname(url){try{return new URL(url).hostname}catch{return ''}}
function group(...nodes){const g=el('div','','set');g.append(...nodes);return g}
function item(iconKey,text,fn,shortcut=''){
 const b=button(text,fn,'action item');b.prepend(icon(iconKey));if(shortcut)b.append(el('small',shortcut));return b
}
async function processQuickIconFile(file){
 if(!file||!/^image\/(png|jpeg|webp|svg\+xml)$/i.test(file.type||'')){
   notify(t3('Formato immagine non supportato','Unsupported image format','Неподдерживаемый формат'));return ''
 }
 const isSvg=/svg/i.test(file.type||'');
 let bmp=null;
 try{
   let src=null,sw=0,sh=0;
   if(isSvg){
     const svgDataUrl=await new Promise((res,rej)=>{
       const fr=new FileReader();
       fr.onload=()=>typeof fr.result==='string'?res(fr.result):rej(new Error('svg'));
       fr.onerror=rej;
       fr.readAsDataURL(file)
     });
     const im=new Image();
     await new Promise((res,rej)=>{im.onload=res;im.onerror=rej;im.src=svgDataUrl});
     sw=im.naturalWidth||96;sh=im.naturalHeight||96;src=im
   }else{
     bmp=await createImageBitmap(file);
     sw=bmp.width;sh=bmp.height;src=bmp
   }
   const c=document.createElement('canvas');
   const ctx=c.getContext('2d');
   let out='';
   for(const maxSide of [96,72,64]){
     const scale=Math.min(1,maxSide/Math.max(1,sw,sh));
     c.width=Math.max(1,Math.round(sw*scale));
     c.height=Math.max(1,Math.round(sh*scale));
     ctx.clearRect(0,0,c.width,c.height);
     ctx.imageSmoothingEnabled=true;
     ctx.imageSmoothingQuality='high';
     ctx.drawImage(src,0,0,c.width,c.height);
     for(const q of [0.90,0.80,0.68,0.55]){
       const candidate=c.toDataURL('image/webp',q);
       if(candidate.startsWith('data:image/webp;base64,')&&candidate.length<=44000){out=candidate;break}
     }
     if(!out){
       const png=c.toDataURL('image/png');
       if(png.startsWith('data:image/png;base64,')&&png.length<=44000)out=png
     }
     if(out)break
   }
   if(bmp)try{bmp.close()}catch{}
   if(!out)notify(t3('Immagine troppo grande (max 32 KB)','Image too large (max 32 KB)','Изображение слишком большое'));
   return out
 }catch{
   if(bmp)try{bmp.close()}catch{}
   notify(t3('Impossibile elaborare l’icona','Unable to process icon','Не удалось обработать иконку'));
   return ''
 }
}
function editQuick(i,prev=null){
 const it=quick[i],form=el('form'),n=el('input'),u=el('input'),err=el('p');
 n.type=u.type='text';n.maxLength=28;u.maxLength=1800;n.placeholder=tr('Name');u.placeholder=tr('Website address');n.value=it?.[0]||'';u.value=it?.[1]||'';n.required=u.required=true;

 let iconCfg=validQuickIcon(it?.[3]);
 let iconMode=iconCfg?iconCfg.type:'auto';
 let pendingImg=iconCfg?.type==='image'?iconCfg.data:'';
 let pendingText=iconCfg?.type==='text'?iconCfg.value:'';

 const iconBox=el('div','','quickIconEditor');
 const head=el('div','','quickIconHead');
 const preview=el('div','','quickIconPreview');
 const meta=el('div','','quickIconMeta');
 meta.append(el('strong',t3('Icona collegamento','Shortcut icon','Иконка ярлыка')),el('small',t3('Automatica, immagine (max 96×96) o testo/emoji.','Auto, image (max 96×96) or text/emoji.','Авто, изображение или текст/эмодзи.')));
 head.append(preview,meta);

 const modeBar=el('div','','segBar');
 const ctrlBox=el('div','','quickIconActions');
 const glyphInput=el('input');glyphInput.type='text';glyphInput.maxLength=16;glyphInput.placeholder=t3('1–2 caratteri o emoji','1–2 chars or emoji','1–2 символа');glyphInput.value=pendingText;
 const imgBtn=button(t3('Scegli immagine…','Choose image…','Выбрать…'),()=>{
   const inp=document.createElement('input');
   inp.type='file';inp.accept='image/png,image/jpeg,image/webp,image/svg+xml';
   inp.onchange=async()=>{
     const f=inp.files?.[0];if(!f)return;
     const data=await processQuickIconFile(f);
     if(data){pendingImg=data;iconMode='image';syncIconUi()}
   };
   inp.click()
 },'action');
 const resetAutoBtn=button('',()=>{
   iconMode='auto';pendingImg='';pendingText='';glyphInput.value='';syncIconUi()
 },'miniIconBtn');
 resetAutoBtn.title=t3('Ripristina Automatica','Reset to Auto','Сбросить на авто');
 resetAutoBtn.setAttribute('aria-label',resetAutoBtn.title);
 resetAutoBtn.append(icon('reopen'));

 function syncIconPreview(){
   preview.replaceChildren();
   const curUrl=toURL(u.value,false)||it?.[1]||'';
   const builtinKey=defaults.find(d=>d[1]===curUrl)?.[2]||(curUrl===it?.[1]?it?.[2]||'':'');
   if(iconMode==='image'&&pendingImg){
     const im=document.createElement('img');im.src=pendingImg;im.alt='';preview.append(im)
   }else if(iconMode==='text'&&pendingText){
     preview.textContent=pendingText
   }else if(builtinKey&&(Object.hasOwn(art,builtinKey)||Object.hasOwn(logos,builtinKey))){
     preview.append(icon(builtinKey))
   }else{
     const host=normalizeHostKey(hostname(curUrl));
     const favChain=faviconCandidateChain(host,false,'');
     if(favChain.length){
       const im=document.createElement('img');im.alt='';
       const syncPrevCompact=()=>{const d=Math.max(im.naturalWidth||0,im.naturalHeight||0);im.classList.toggle('quickFavCompact',d>0&&d<32)};
       loadFaviconChain(im,favChain,()=>{preview.textContent=(n.value.trim()||'?').slice(0,1).toUpperCase()},syncPrevCompact);
       preview.append(im)
     }else{
       preview.textContent=(n.value.trim()||'?').slice(0,1).toUpperCase()
     }
   }
 }
 function syncIconUi(){
   modeBar.replaceChildren();
   for(const [m,lbl] of [['auto',t3('Automatica','Auto','Авто')],['image',t3('Immagine','Image','Фото')],['text',t3('Testo / Emoji','Text / Emoji','Текст')]]){
     const mb=button(lbl,()=>{iconMode=m;syncIconUi()},iconMode===m?'active':'');
     modeBar.append(mb)
   }
   ctrlBox.replaceChildren();
   if(iconMode==='image'){ctrlBox.append(imgBtn,resetAutoBtn)}
   else if(iconMode==='text'){ctrlBox.append(glyphInput,resetAutoBtn)}
   else if(pendingImg||pendingText){ctrlBox.append(resetAutoBtn)}
   syncIconPreview()
 }
 glyphInput.oninput=()=>{pendingText=sliceGraphemes(glyphInput.value,2);syncIconPreview()};
 n.oninput=syncIconPreview;
 u.oninput=syncIconPreview;
 iconBox.append(head,modeBar,ctrlBox);
 syncIconUi();

 const ok=el('button',tr('Save'),'action primary');
 form.append(n,u,iconBox,err,ok);
 const changed=()=>{save('quick',quick);renderQuick();if(prev)prev();else modal.close()};
 if(it)form.append(button(tr('Remove from home'),()=>removeQuickAt(i,prev)));
 form.onsubmit=e=>{
   e.preventDefault();
   const url=toURL(u.value,false);
   if(!url||!n.value.trim()){err.textContent=tr('Enter a name and a website address, such as example.org');return}
   if(quick.some((v,j)=>j!==i&&v[1]===url)){err.textContent=tr('This site is already on your home page');return}
   const builtKey=defaults.find(d=>d[1]===url)?.[2]||'';
   let finalIcon=null;
   if(iconMode==='image'&&pendingImg)finalIcon=validQuickIcon({type:'image',data:pendingImg});
   else if(iconMode==='text'&&pendingText)finalIcon=validQuickIcon({type:'text',value:pendingText});
   const entry=[n.value.trim(),url,builtKey];
   if(finalIcon)entry.push(finalIcon);
   quick[i??quick.length]=entry;
   changed()
 };
 dialog(it?tr('Edit site'):tr('Add site'),[form],false,prev);n.focus()
}
function row(name,fn,del,subtitle='',symbol='globe'){
 const line=el('div','','line'),link=button('',fn,'link');
 const span=el('span',name);if(subtitle)span.append(el('small',subtitle));
 link.append(icon(symbol),span);link.title=subtitle||name;line.append(link);
 if(del){const remove=button('',del,'remove');remove.append(icon('x'));remove.title=tr('Remove');line.append(remove)}
 return line
}
function shortcutList(back=null){
 const reopenList=()=>shortcutList(back);
 const rows=quick.map(([title,url,key],i)=>row(title,()=>editQuick(i,reopenList),()=>removeQuickAt(i,reopenList),hostname(url),key||'globe'));
 dialog(tr('Shortcuts'),[...rows,quick.length<MAX_QUICK?item('plus',tr('Add site'),()=>editQuick(undefined,reopenList)):el('p',t3('Sulla Home puoi fissare fino a 10 siti.','Up to 10 sites can be pinned on Home.','На главной можно закрепить до 10 сайтов.')),el('p',tr('Select a site to edit its name or address.'))],true,back)
}
let appVersion=document.querySelector('#updatesPage .headline h3 span')?.textContent?.trim()||'0.7.1';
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
if(engine==='\u042f\u043d\u0434\u0435\u043a\u0441'){engine='Yandex';save('engine','Yandex')}if(!Object.hasOwn(engines,engine))engine='Google';
if(!read('v020Engine',false)){if(engine==='DuckDuckGo'){engine='Google';save('engine','Google')}save('v020Engine',true)}
if(!['moon','ice','iris','rose'].includes(tone))tone='moon';
if(!['normal','large','close'].includes(zoom))zoom='normal';
if(!['0.55','1','1.35'].includes(power))power='1';
const validLink=v=>typeof v?.title==='string'&&!!safeURL(v.url);
quick=quick.filter(v=>Array.isArray(v)&&typeof v[0]==='string'&&safeURL(v[1])).slice(0,MAX_QUICK).map(v=>{
 const base=[v[0],v[1],typeof v[2]==='string'?v[2]:''];
 const ic=validQuickIcon(v[3]);
 if(ic)base.push(ic);
 return base
});
marks=marks.filter(validLink);readQueue=readQueue.filter(validLink);
sessions=sessions.filter(v=>typeof v?.name==='string'&&Array.isArray(v.entries))
 .map(v=>({name:v.name,entries:v.entries.filter(validLink).slice(0,250)})).filter(v=>v.entries.length);
const isExtURL=u=>typeof u==='string'&&/^chrome-extension:\/\/[a-z]{32}\//i.test(u);
function safeURL(u){return typeof u==='string' && /^https?:\/\//i.test(u)?toURL(u,false):''}
function cleanHistory(list){
 const entries=list.filter(validLink);
 for(const entry of entries)if(!Number.isFinite(entry.at)||Math.abs(entry.at)>8640000000000000)entry.at=0;
 return entries.sort((a,b)=>b.at-a.at)
}
visits=cleanHistory(visits);searches=cleanHistory(searches);
function loadClosedTabs(){
 if(volatileHistory||!undo)return [];
 try{
   const arr=JSON.parse(localStorage.getItem(CLOSED_TABS_KEY));
   if(!Array.isArray(arr))return [];
   return arr
     .filter(v=>v&&typeof v.url==='string'&&!!safeURL(v.url))
     .slice(0,20)
     .map(v=>({url:safeURL(v.url),title:typeof v.title==='string'?v.title.slice(0,256):hostname(v.url)}))
 }catch{return []}
}
function saveClosedTabs(){
 if(volatileHistory||!undo){
   try{localStorage.removeItem(CLOSED_TABS_KEY)}catch{}
   return
 }
 try{
   const clean=closed.slice(0,20).map(v=>({url:v.url,title:(v.title||'').slice(0,256)}));
   localStorage.setItem(CLOSED_TABS_KEY,JSON.stringify(clean))
 }catch{}
}
function sanitizeDomainZooms(raw){
 const out={};
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
 let count=0;
 for(const k of Object.keys(raw)){
   if(count>=300)break;
   const host=normalizeHostKey(k);
   if(!host||host.length>253||host==='__proto__'||host==='constructor'||host==='prototype')continue;
   const v=Number(raw[k]);
   if(!Number.isInteger(v)||v<50||v>200||v===100)continue;
   out[host]=v;
   count++
 }
 return out
}
closed=loadClosedTabs();
let domainZooms=volatileHistory?{}:sanitizeDomainZooms(read('domainZooms',{}));
function applySavedZoomForTab(tab){
 if(!tab||!tab.url||temporary(tab)||tab.lazy||tab.discarded||tab.updates)return;
 const host=normalizeHostKey(hostname(tab.url));
 if(!host)return;
 const desired=Object.hasOwn(domainZooms,host)?domainZooms[host]:100;
 if((Number(tab.zoom)||100)!==desired){
   tab._applyingZoom=desired;
   send('zoom',tab.id,desired)
 }
}
let snapTimer=0,lastBackupSaved='';
function getSessionBackup(){
 if(volatileHistory)return null;
 try{
   const parsed=JSON.parse(localStorage.getItem(SESSION_BACKUP_KEY));
   if(!parsed||!Array.isArray(parsed.items))return null;
   const items=parsed.items.filter(v=>v&&typeof v.url==='string'&&!!safeURL(v.url)).slice(0,100);
   if(!items.length)return null;
   const active=Number.isInteger(parsed.active)?Math.max(0,Math.min(items.length-1,parsed.active)):0;
   return {active,items}
 }catch{return null}
}
function restoreLastSessionBackup(){
 if(!bridge){notify(tr('KASE required'));return}
 const bak=getSessionBackup();
 if(!bak){notify(t3('Nessuna sessione precedente salvata','No previous session saved','Предыдущий сеанс не найден'));return}
 const openUrls=new Set(tabs.filter(t=>!temporary(t)&&t.url).map(t=>t.url));
 let selected=null,opened=0;
 bak.items.forEach((v,i)=>{
   if(tabs.length>=100)return;
   const url=safeURL(v.url);
   if(!url||openUrls.has(url))return;
   openUrls.add(url);
   const title=typeof v.title==='string'&&v.title?v.title.slice(0,256):hostname(url);
   const favHost=typeof v.favHost==='string'&&v.favHost?normalizeHostKey(v.favHost):effectiveBrandHost(hostname(url));
   const t={id:++id,url,title,pinned:!!v.pinned,privateTab:false,updates:false,lazy:true,muted:false,zoom:100,faviconHost:favHost};
   if(t.pinned){const first=tabs.findIndex(x=>!x.pinned);tabs.splice(first<0?tabs.length:first,0,t)}
   else tabs.push(t);
   opened++;
   if(i===bak.active)selected=t
 });
 if(!opened){
   notify(t3('Le schede salvate sono già aperte','Saved tabs are already open','Сохранённые вкладки уже открыты'));
   return
 }
 current=selected||tabs[tabs.length-1];
 if(current?.url)current.lazy=false;
 showTab();
 snapshotNow();
 notify(t3('Ripristinate '+opened+' schede','Restored '+opened+' tabs','Восстановлено вкладок: '+opened))
}
function snapshotNow(forceSave=false){
 clearTimeout(snapTimer);snapTimer=0;
 if(volatileHistory||clearing||!current)return null;
 if(!temporary(current)&&!isHome(current))lastNormal=current.id;
 const regular=tabs.filter(t=>{
    if(isHome(t)||temporary(t))return false;
    if(!t.url||t.checkedURL===t.url)return true;
    if(!safeURL(t.url))return false;
    t.checkedURL=t.url;return true
 });
 const items=regular.map(t=>{
    const ownBrand=t.url?effectiveBrandHost(hostname(t.url)):'';
    const favHost=t.url?normalizeHostKey((t.faviconInherited?ownBrand:t.faviconHost)||ownBrand):'';
    const item={url:t.url,title:(t.title||'').slice(0,256),pinned:!!t.pinned,updates:!!t.updates,downloadsPage:!!t.downloadsPage};
    if(favHost)item.favHost=favHost;
    return item
 });
 const activeIdx=Math.max(0,regular.findIndex(t=>t.id===lastNormal));
 const state={active:activeIdx,items};
 // Backup persistente: aggiornato SOLO se c'e almeno 1 scheda reale aperta (escluse Home e Incognito).
 const realItems=items.filter(v=>!!safeURL(v.url));
 let backupObj=null;
 if(realItems.length>=1){
   const activeReal=regular[activeIdx];
   const realActiveIdx=activeReal?Math.max(0,realItems.findIndex(v=>v.url===activeReal.url)):0;
   backupObj={active:realActiveIdx,items:realItems};
   const backupRaw=JSON.stringify(backupObj);
   if(backupRaw!==lastBackupSaved){
     try{localStorage.setItem(SESSION_BACKUP_KEY,backupRaw);lastBackupSaved=backupRaw}catch{}
   }
 }
 if(restoreOn||forceSave){
   const raw=JSON.stringify(state);
   if(raw!==lastSaved||forceSave){try{localStorage.setItem('lastSession',raw);lastSaved=raw}catch{notify(tr('Could not save tabs'))}}
 }
 if(bridge){
   send('session-save',{
     lastSession:(restoreOn||forceSave)?state:null,
     backup:backupObj,
     restoreOnce:null
   })
 }
 return {state,backup:backupObj}
}
function snapshot(){
 if(volatileHistory||clearing||!current)return;
 clearTimeout(snapTimer);
 snapTimer=setTimeout(()=>snapshotNow(false),300)
}
window.__kaseFlushSession=(markRestoreOnce=false)=>{
 const snap=snapshotNow(true);
 if(markRestoreOnce&&!volatileHistory){
   try{localStorage.setItem(RESTORE_ONCE_KEY,'1')}catch{}
   if(bridge){
     send('session-save',{
       lastSession:snap?.state??null,
       backup:snap?.backup??null,
       restoreOnce:true
     })
   }
 }
};
window.addEventListener('pagehide',()=>snapshotNow(false));
window.addEventListener('beforeunload',()=>snapshotNow(false));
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
 if(volatileHistory){row.querySelector('select').disabled=true;return group(row,el('p',tr('Tab restore is paused while in-memory history is enabled.'),'fine'))}
 return row
}
function resume(){
 let restoreOnce=false;
 try{
   restoreOnce=localStorage.getItem(RESTORE_ONCE_KEY)==='1';
   if(restoreOnce)localStorage.removeItem(RESTORE_ONCE_KEY)
 }catch{}
 const prev=startSession;startSession=null;
 const source=(()=>{
   if(restoreOnce&&bridge&&!volatileHistory){
     const hasPrev=Array.isArray(prev?.items)&&prev.items.some(v=>v&&typeof v.url==='string'&&!!safeURL(v.url));
     return hasPrev?prev:getSessionBackup()
   }
   if(startupMode==='new_tab'||!restoreOn||!bridge||!Array.isArray(prev?.items))return null;
   return prev
 })();
 if(!source||!Array.isArray(source.items)){goHome(false);return}
 let selected;
 source.items.slice(0,100).forEach((v,i)=>{
   if(!v||typeof v.url!=='string')return;
   const url=safeURL(v.url);
   if(v.url&&!url)return;
   const updates=!url&&!!v.updates;
   const downloadsPage=!url&&!updates&&!!v.downloadsPage;
   if(!url&&!updates&&!downloadsPage)return;
   const title=url?(typeof v.title==='string'&&v.title?v.title.slice(0,256):hostname(url)):updates?tr('Updates'):tr('Downloads');
   const favHost=url?(typeof v.favHost==='string'&&v.favHost?normalizeHostKey(v.favHost):effectiveBrandHost(hostname(url))):'';
   const t={id:++id,url,title,pinned:!!v.pinned,privateTab:false,updates,downloadsPage,lazy:!!url,muted:false,zoom:100,faviconHost:favHost};
   tabs.push(t);if(i===source.active)selected=t
 });
 if(selected)lastNormal=selected.id;
 if(!tabs.length||(!restoreOnce&&startupMode==='restore_and_new_tab')){goHome(false);return}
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
 const field=el('input');field.type='text';field.placeholder=tr('Search in history');field.setAttribute('aria-label',field.placeholder);
 const side=el('aside','','historySide'),dates=el('div','','historyDates'),content=el('div','','historyMain');
 const list=el('div','','journal'),bar=el('div','','filterBar'),count=el('span','','historyCount');
 const toggle=check(tr('Save history'),logOn,on=>{logOn=on;save('logOn',on);refresh()});
 const dayOf=at=>new Date(at).toDateString();
 const time=new Intl.DateTimeFormat(locale(),{hour:'2-digit',minute:'2-digit'});
 const full=new Intl.DateTimeFormat(locale(),{day:'numeric',month:'long',weekday:'long',year:'numeric'});
 const month=new Intl.DateTimeFormat(locale(),{month:'long',year:'numeric'});
 const today=new Date(),yesterday=new Date();yesterday.setDate(today.getDate()-1);
 const label=d=>d===dayOf(today)?tr('Today'):d===dayOf(yesterday)?tr('Yesterday'):full.format(new Date(d));
 function persist(){save('visits',visits);save('searches',searches)}
 const clear=button(tr('Clear history'),()=>{
    const options=el('select');options.setAttribute('aria-label',tr('Time range'));
    for(const [key,name] of [['all',tr('All time')],['hour',tr('Last hour')],['today',tr('Today only')],['week',tr('Last 7 days')],...(dateKey?[[dateKey,label(dateKey)]]:[])]){
      options.add(new Option(name,key))
    }
    const erase=button(tr('Delete all'),()=>{
      const now=Date.now();
      const keep=v=>period==='all'?false:period==='today'?dayOf(v.at)!==dayOf(now):
        period==='hour'||period==='week'?v.at<now-(period==='hour'?3600000:604800000):dayOf(v.at)!==period;
      visits=visits.filter(keep);searches=searches.filter(keep);persist();historyPanel()
    },'action primary');
    options.onchange=()=>{period=options.value;erase.textContent=period==='all'?tr('Delete all'):tr('Delete selected period')};
    openPanel(tr('Clear history?'),el('p',tr('All searches and visits in this period will be removed, including those hidden by filters. Tabs and bookmarks will stay.')),options,erase,button(tr('Cancel'),historyPanel))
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
      const b=button(d?label(d):tr('All dates'),()=>{dateKey=d;refresh(true)},'');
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
         link.onmousedown=e=>{if(e.button===1)e.preventDefault()};
         link.onauxclick=e=>{if(e.button===1){e.preventDefault();openInBackground(v.url)}};
         link.prepend(el('time',time.format(v.at)));link.append(el('small',host));
         r.lastChild.setAttribute('aria-label',tr('Delete ')+v.title);
         if(!query&&brand)r.classList.add('site-'+brand);
         section.append(r);total++
      }
      list.append(section)
   }
   count.textContent=tr('Found · ')+total;
   if(!total)list.append(el('p',q?tr('No matches. Try another word.'):!logOn?tr('History is paused.'):tr('Searches and sites you visit will appear here.')));
   list.scrollTop=scroll
 }
 for(const [key,name] of [['all',tr('All')],['queries',tr('Searches')],['sites',tr('Sites')]]){
   const b=button(name,()=>{filter=key;refresh(true)},'');b.dataset.mode=key;bar.append(b)
 }
 field.oninput=()=>refresh(true);field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();list.querySelector('.link')?.click()}};
 refreshHistory=()=>{if(modal.open&&list.isConnected)refresh()};
 side.append(field,dates,toggle,clear);content.append(bar,count,list);
 dialog(tr('History'),[side,content]);refresh();field.focus()
}
function library(mode){
 const book=mode==='marks',switcher=mode==='tabs';
 const headline=book?tr('Bookmarks'):switcher?tr('Tabs'):tr('History');
 const list=el('div','','list'),input=el('input');input.type='text';input.placeholder=book?tr('Search bookmarks'):switcher?tr('Search tabs'):tr('Search in history');
 function refresh(){
   list.replaceChildren();const q=input.value.trim().toLowerCase();
   const entries=book?marks:switcher?tabs:visits;
   entries.forEach((v,i)=>{
      if(!(v.title+' '+v.url).toLowerCase().includes(q))return;
      const title=v.title||v.url;
      const stamp=v.at?new Date(v.at).toLocaleString(locale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · ':'';
      const go=()=>{if(switcher){current=v;showTab()}else navigate(v.url)};
      const del=()=>{if(switcher){closeTab(v);if(modal.open)refresh();return}entries.splice(i,1);save(book?'marks':'visits',entries);refresh();render()};
      const r=row(title,go,del,stamp+(hostname(v.url)||'KASE'),switcher&&v===current?'check':book?'bookmark':'globe');
      r.firstChild.onmousedown=e=>{if(e.button===1)e.preventDefault()};
      r.firstChild.onauxclick=e=>{if(e.button===1&&!switcher&&safeURL(v.url)){e.preventDefault();openInBackground(v.url)}};
      r.firstChild.title=v.url||title;list.append(r)
   });
   if(!list.children.length)list.append(el('p',q?tr('No matches.'):book?tr('Click the star in the address bar or press Ctrl+D to bookmark a site.'):logOn?tr('No saved visits yet.'):tr('KASE history is off. The browser engine may still store site data.')))
 }
 input.oninput=refresh;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();list.querySelector('.link')?.click()}};
 const nodes=[input];
 if(switcher&&closed.length)nodes.push(item('reopen',tr('Reopen closed tab'),reopen,'Ctrl+Shift+T'));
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
let effects=read('effects',true),login=false;
const validChoice=(k,options,fallback)=>{const v=read(k,fallback);return options.includes(v)?v:fallback};
let speed=validChoice('speed',['slow','normal','fast'],'normal');
let corner=validChoice('corner',['tl','tr','bl','br'],'tr'),searchSize=validChoice('searchSize',['small','normal','large'],'normal');
let clockFont=validChoice('clockFont',HOME_FONT_IDS,'sans');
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
 const pinnedAudio=tabs.filter(t=>t.pinned&&(t.playingAudio||t.muted)).length;
 const activeReg=current&&!current.pinned?1:0;
 const activeAudio=activeReg&&(current.playingAudio||current.muted)?1:0;
 const inactiveAudio=tabs.filter(t=>!t.pinned&&t!==current&&(t.playingAudio||t.muted)).length;
 const inactivePlain=Math.max(1,tabs.length-pinnedCount-activeReg-inactiveAudio);
 const rem=Math.max(0,avail-(pinnedCount-pinnedAudio)*40-pinnedAudio*70-activeReg*(activeAudio?134:114)-inactiveAudio*74);
 const avg=tabs.length<=1?220:rem/inactivePlain;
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
 const fxOn=uiMotionEnabled();
 Object.assign(document.documentElement.dataset,{corner,searchSize,speed,effects:fxOn?'on':'off',homePos,bgMode,homeSearch:showHomeSearch?'1':'0',clockFont});
 send('overlay-motion',fxOn);
 applyHomeScale();
 applyHomeText();
 applyTabMode()
}
window.addEventListener('resize',()=>{syncTabDensity();if(homeScaleAuto)applyHomeScale()});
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
 if(!showClock||document.hidden||winOccluded||!winFocused||current?.url||current?.updates||current?.downloadsPage){
   if(!showClock||current?.url||current?.updates||current?.downloadsPage)$('clock').hidden=true;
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
   $('clock').title=tr('Calendar')+' · '+(zone==='local'?tr('System default'):zone)
 }
}
function calendarToday(){
 const d=wallTime();return zoneFormat?new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),12):d
}
function calendar(d=calendarToday()){
 const y=d.getFullYear(),m=d.getMonth(),today=calendarToday();
 const month=el('div','','month'),bar=el('div','','line');
 const prev=button('',()=>calendar(new Date(y,m-1,1)),''),next=button('',()=>calendar(new Date(y,m+1,1)),'');
 prev.title=tr('Previous month');next.title=tr('Next month');prev.append(icon('back'));next.append(icon('next'));
 const label=d.toLocaleDateString(locale(),{month:'long',year:'numeric'});
 bar.append(prev,el('b',label[0].toUpperCase()+label.slice(1)),next);
 for(const day of [tr('Mon'),tr('Tue'),tr('Wed'),tr('Thu'),tr('Fri'),tr('Sat'),tr('Sun')])month.append(el('b',day));
 for(let k=0;k<(new Date(y,m,1).getDay()+6)%7;k++)month.append(el('span'));
 for(let k=1;k<=new Date(y,m+1,0).getDate();k++)month.append(el('span',String(k),new Date(y,m,k).toDateString()===today.toDateString()?'today':''));
 openPanel(tr('Calendar'),bar,month,button(tr('Today'),()=>calendar()))
}
let notePending=null;
function lockedNote(){
 if(notePending||!bridge){notify(tr('Reading…'));return}
 const area=el('textarea'),state=el('p',tr('Reading…'),'fine');
 area.maxLength=10000;area.readOnly=true;area.autocomplete='off';area.spellcheck=false;area.id='privateNote';
 const saveNote=button(tr('Encrypt and save'),()=>{
   if(notePending||area.readOnly)return;
   if(area.value.includes('\0')||area.value.length>10000){state.textContent=tr('Save failed. Try again.');return}
   area.readOnly=true;saveNote.disabled=true;state.textContent=tr('Saving…');
   notePending={area,state,saveNote,write:true};send('note-save',area.value.toWellFormed())
 },'action primary');
 saveNote.disabled=true;
 dialog(tr('Protected note'),[area,state,saveNote,el('p',tr('Separate file protected by your Windows account. Save manually. Other programs running as this user may read it.'),'fine')],true,notes);
 notePending={area,state,saveNote,write:false};send('note-load')
}
function noteReply(data){
 const job=notePending;
 if(!job||!(data==='note-error'||(job.write?data==='note-saved':data.startsWith('note-text\t'))))return;
 notePending=null;
 const {area,state,saveNote,write}=job;
 if(!area.isConnected||!modal.open)return;
 if(data==='note-error'&&!write){state.textContent=tr('Read failed. The file is unchanged.');return}
 if(!write)area.value=data.slice(10);
 state.textContent=!write?'':data==='note-saved'?tr('Saved'):tr('Save failed. Try again.');
 area.readOnly=false;saveNote.disabled=false;area.oninput=()=>state.textContent='';area.focus()
}
modal.addEventListener('close',()=>{notePending=null;const area=$('privateNote');if(area&&!modal.open){area.value='';box.replaceChildren()}});
function notes(){
 const area=el('textarea');area.value=read('memo','');area.maxLength=10000;
 area.placeholder=tr('Write an idea, link or to-do list…');area.oninput=()=>save('memo',area.value);
 dialog(tr('Notes'),[area,el('p',tr('Notes are saved on this computer.')),...(bridge?[button(tr('Protected note'),lockedNote)]:[])],true);area.focus()
}
function changeMotion(on){
 if(on){setFpsMode(lastActiveFps||'30',true)}
 else{setFpsMode('off',true)}
}
let zoomTimer=0;
function appearance(){
 const root=document.documentElement;
 root.dataset.tone=tone;
 root.dataset.zoom=zoom;
 root.dataset.colorMode=colorMode?'color':'mono';
 root.dataset.monoFavicons=monoFavicons?'1':'0';
 root.dataset.ambient=(colorMode&&ambientTint&&!oledBlack)?'1':'0';
 root.dataset.oled=oledBlack?'1':'0';
 root.dataset.bgMode=bgMode;
 root.dataset.avatarKind=bgMode==='avatar'?'v3':'none';
 root.dataset.avatarId=bgMode==='avatar'?activeAvatar:'';
 root.dataset.homeLight=(bgMode==='color'&&isLightHomeBg(bgGradient))?'1':'0';
 root.dataset.homePos=homePos;
 const bgRoot=oledBlack?'#000000':'#09090b';
 root.style.backgroundColor=bgRoot;
 root.style.setProperty('--bg-root',bgRoot);
 let accent='#f6f7fb',glow='184,190,224',accentInk='#08080b',accentHover='#dcdce4';
 if(colorMode){
   if(customAccent&&HEX_RE.test(customAccent)){
     accent=customAccent.toLowerCase();
     const rgb=parseHexRgb(accent);
     glow=rgb?`${rgb.r},${rgb.g},${rgb.b}`:'184,190,224';
   }else{
     const pal=TONE_PALETTES[tone]||TONE_PALETTES.moon;
     accent=pal.accent;glow=pal.glow
   }
   accentInk=contrastInk(accent);
   accentHover=hoverShade(accent);
 }
 root.style.setProperty('--accent',accent);
 root.style.setProperty('--glow',glow);
 root.style.setProperty('--accent-ink',accentInk);
 root.style.setProperty('--accent-hover',accentHover);
 root.style.setProperty('--accent-border',`rgba(${glow},.38)`);
 root.style.setProperty('--accent-tint',`rgba(${glow},.12)`);
 root.style.setProperty('--home-bg',buildHomeBgValue(bgGradient));
 const showCustom=bgMode==='custom'&&hasCustomBg;
 const showAvatar=bgMode==='avatar'&&homePos!=='center';
 root.classList.toggle('has-custom-bg',showCustom);
 const artEl=$('art');
 if(artEl){
   if(showCustom){
     artEl.onerror=()=>{if(hasCustomBg)applyCustomBg(false)};
     const curUrl=root.style.getPropertyValue('--custom-bg-url').replace(/^url\(["']?|["']?\)$/g,'');
     if(curUrl){
       if(artEl.getAttribute('src')!==curUrl)artEl.src=curUrl;
       root.dataset.customSrc='1'
     }
   }else if(showAvatar){
     root.dataset.customSrc='0';
     syncNovaPortraitSrc()
   }else{
     root.dataset.customSrc='0';
     artEl.onerror=null;
     if(artEl.hasAttribute('src'))artEl.removeAttribute('src')
   }
 }
 if(!$('updatesPage')?.hidden){renderUpdatesSystemBar();renderKaseUpdateEyes(false)}
 send('overlay-tone',colorMode?tone:'moon',colorMode&&customAccent&&HEX_RE.test(customAccent)?customAccent.toLowerCase():'');
 updateMotion()
}
function setZoomAnimated(nextZoom){
 zoom=nextZoom;save('zoom',zoom);
 document.documentElement.classList.add('zooming');
 clearTimeout(zoomTimer);
 zoomTimer=setTimeout(()=>document.documentElement.classList.remove('zooming'),280);
 appearance()
}
// Unified into tr() with canonical English keys
const deviceName=k=>+k===1?tr('Microphone'):tr('Camera');
let rules=read('devices',[]).filter(r=>r&&typeof r.origin==='string'&&[1,2].includes(r.kind)&&typeof r.allow==='boolean');
const prompts=new Map(),indicator=button('',devicePanel,'');
let activeOverlayPermSeq='';
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&activeOverlayPermSeq){e.preventDefault();e.stopImmediatePropagation();send('overlay-hide','perm');answerOverlayPerm(activeOverlayPermSeq,false,false)}},true);
indicator.hidden=true;indicator.id='deviceStatus';
const _urlActions=$('urlActions');
if(_urlActions)_urlActions.insertBefore(indicator,$('privacy'));
else $('privacy').before(indicator);
function deviceState(){
 const allowed=tabs.filter(t=>t.media);
 indicator.hidden=!allowed.length;
 indicator.textContent='● '+tr('Access');
 indicator.title=allowed.filter(t=>t===current||(!temporary(t)&&!temporary(current))).map(t=>t.mediaOrigin+' '+[1,2].filter(k=>t.media&k).map(deviceName).join(', ')).join('\n');
}
let pendingApply=null,deviceRequest=0;
function resetOrigin(origin,apply=false){
 pendingApply=apply?{id:current.id,url:current.url,origin}:null;
 send('device-reset',++deviceRequest,origin)
}
function devicePanel(){
 const rows=[];
 const ask=tr('Ask'),deny=tr('Block'),allow=tr('Always allow');
 const secure=current.url.startsWith('https://')&&!temporary(current);
 if(secure){
    const origin=new URL(current.url).origin;
    rows.push(el('strong',origin,'exactOrigin'),el('p',tr('Only for this site. Reload after changing permissions.'),'fine'));
    const controls=[1,2].map(kind=>{
      const old=rules.find(r=>r.origin===origin&&r.kind===kind);
      const row=select(deviceName(kind),{ask,allow,deny},old?(old.allow?'allow':'deny'):'ask',value=>{
        rules=rules.filter(r=>r.origin!==origin||r.kind!==kind);
        if(value!=='ask')rules.push({origin,kind,allow:value==='allow'});
        save('devices',rules);resetOrigin(origin);send('set_site_permission',origin,kind===1?'microphone':'camera',value);devicePanel()
      });
      const field=row.querySelector('select');field.id='permission'+kind;return row
    });
    const apply=button(tr('Apply and reload'),()=>{
       if(!current.url.startsWith('https://')||new URL(current.url).origin!==origin||temporary(current))return;
       apply.disabled=true;apply.textContent=tr('Applying…');resetOrigin(origin,true)
    },'action primary');
    apply.id='applyMedia';
    rows.push(group(...controls),apply);
    if(origin==='https://web.telegram.org')rows.push(el('p',tr('Allow microphone access for voice messages. Save drafts before reloading. Check the Windows input device and desktop app permissions if recording fails.'),'fine'));
    rows.push(button(tr('Reset permissions for ')+origin,()=>{
      rules=rules.filter(r=>r.origin!==origin);save('devices',rules);resetOrigin(origin);send('reset_site_permissions',origin);devicePanel()
    }))
 }
 if(!secure)rows.push(el('p',tr('Open an HTTPS site in a regular tab to save permissions. Private grants last one request.')));
 rows.push(el('p',tr('Without a saved decision KASE will ask. Close the tab to stop current capture.'),'fine'),
 item('tune',tr('Choose microphone in Windows'),()=>send('sound-input')),
 item('tune',tr('Windows microphone settings'),()=>send('mic-settings')),
 item('tune',tr('Windows camera settings'),()=>send('camera-settings')));
 for(const t of tabs)if(t.media&&(t===current||(!temporary(t)&&!temporary(current))))rows.push(el('p',t.mediaOrigin+' · '+[1,2].filter(k=>t.media&k).map(deviceName).join(', ')));
 for(const r of temporary(current)?[]:rules)rows.push(group(el('p',r.origin+' · '+deviceName(r.kind)+' · '+(r.allow?tr('Allowed'):tr('Blocked'))),button(tr('Reset'),()=>{rules=rules.filter(x=>x!==r);save('devices',rules);resetOrigin(r.origin);send('set_site_permission',r.origin,r.kind===1?'microphone':'camera','ask');devicePanel()})));
 if(!rules.length||temporary(current))rows.push(el('p',tr('No saved decisions'),'fine'));
 dialog(tr('Site permissions'),rows,true);
 send('get_settings')
}
function answerOverlayPerm(seq,ok,keep=false){
 const key=String(seq);
 const r=prompts.get(key);
 if(activeOverlayPermSeq===key)activeOverlayPermSeq='';
 if(!r||!prompts.delete(key))return;
 const priv=temporary(current);
 if(current.id!==r.tab||modal.open||!current.url.startsWith('https://')||new URL(current.url).origin!==r.origin){ok=false;keep=false}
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
 if(first&&activeOverlayPermSeq===first[0]&&current.id===first[1].tab&&!modal.open&&current.url.startsWith('https://')&&new URL(current.url).origin===first[1].origin)return;
 if(activeOverlayPermSeq){activeOverlayPermSeq='';send('overlay-hide','perm')}
 for(const [seq,r] of prompts){
   if(current.id!==r.tab||modal.open||!current.url.startsWith('https://')||new URL(current.url).origin!==r.origin){prompts.delete(seq);send('media',seq,0);continue}
   const priv=temporary(current);
   const rule=!priv&&rules.find(x=>x.origin===r.origin&&x.kind===r.kind);
   if(rule){answerOverlayPerm(seq,rule.allow,false);return}
   hideFloat();
   activeOverlayPermSeq=seq;
   send('overlay-perm',seq,r.origin,r.kind,deviceName(r.kind)+'?',priv,tr('Once'),tr('Always allow (2)'),tr('Block'));
   return
 }
}
let isDefaultBrowser=false,lastDefaultState='';
function browserCard(){
 const card=el('div','','defaultCard');
 const status=el('p',tr('Checking HTTP and HTTPS…'));
 status.id='defaultState';status.setAttribute('role','status');
 const btn=button(t3('Imposta come predefinito','Set as default','Сделать основным'),()=>send('set-default-browser'),'action primary');
 btn.id='makeDefault';
 const controls=el('div','','defaultActions');
 controls.append(btn,button(tr('Check again'),()=>send('default-check')));
 card.append(el('strong',tr('Default browser')),status,controls);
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
  http:tr('KASE opens HTTP. Select it for HTTPS too.'),
  https:t3('KASE è il tuo browser predefinito (HTTPS).','KASE is your default browser (HTTPS).','KASE открывает HTTPS по умолчанию.'),
  none:tr('Choose KASE for HTTP and HTTPS in Windows Settings.'),
  missing:tr('KASE is not registered in Windows. Check your installation.'),
  error:tr('Open Windows Settings → Apps → Default apps manually.')
 };
 status.textContent=labels[state]||tr('Check HTTP and HTTPS in Windows. Status unavailable.');
 const btn=$('makeDefault');
 if(btn){
   btn.textContent=isDefaultBrowser||state==='missing'?tr('Open Windows Settings'):t3('Imposta come predefinito','Set as default','Сделать основным');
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
     sleepExBox.hidden=sleepMins===0;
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
 sleepExBox.hidden=sleepMins===0;
 return [group(sleepRow,discardRow),sleepExBox,item('shield',tr('Site permissions'),devicePanel),browserCard()]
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
   tabs.push({id:++id,url:u,title:String(entry.title||hostname(u)).slice(0,200),pinned:false,privateTab:false,updates:false,compat:false,lazy:true,muted:false,zoom:100,faviconHost:effectiveBrandHost(hostname(u))});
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
 current.restoring=false;current.lazy=false;current.draft='';current.updates=false;current.downloadsPage=false;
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
   const existingIdx=sessions.findIndex(s=>s.name===gName);
   if(existingIdx>=0){
     const existing=sessions[existingIdx];
     const base=Array.isArray(existing.entries)?existing.entries.slice():[];
     const seenExisting=new Set(base.map(e=>safeURL(e.url||'')).filter(Boolean));
     for(const entry of tabEntries){
       const su=safeURL(entry.url||'');
       if(!su||seenExisting.has(su))continue;
       seenExisting.add(su);
       base.push(entry);
       if(base.length>=250)break
     }
     existing.entries=base
   }else{
     sessions.unshift({name:gName,entries:tabEntries.slice(0,250)})
   }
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
let stagedUpdateVersion='';
let notWritableReleaseUrl='';
function restartToApplyUpdate(){
 window.__kaseFlushSession?.(true);
 const btn=$('updateReadyBtn'),instBtn=$('installUpdate'),st=$('updateStatus');
 if(btn)btn.disabled=true;
 if(instBtn)instBtn.disabled=true;
 if(st)st.textContent=t3('Riavvio di KASE per applicare l’aggiornamento…','Restarting KASE to apply the update…','Перезапуск KASE для установки обновления…');
 send('update-restart')
}
function handleUpdateInfo(msg){
 const silent=autoUpdateSilent;autoUpdateSilent=false;
 const st=$('updateStatus'),checkBtn=$('checkUpdate'),instBtn=$('installUpdate'),vBtn=$('versionTab'),hBadge=$('homeUpdateBadge'),readyBtn=$('updateReadyBtn');
 if(checkBtn)checkBtn.disabled=false;
 pendingUpdate=null;
 notWritableReleaseUrl='';
 if(instBtn){instBtn.hidden=true;instBtn.disabled=false}
 if(vBtn)vBtn.classList.remove('hasUpdate');
 if(hBadge)hBadge.hidden=true;
 if(readyBtn){readyBtn.hidden=true;readyBtn.disabled=false}
 if(msg.status==='ready'){
   stagedUpdateVersion=String(msg.version||'');
   if(vBtn){
     vBtn.classList.add('hasUpdate');
     vBtn.title=t3(`KASE ${stagedUpdateVersion} pronto · Riavvia per aggiornare`,`KASE ${stagedUpdateVersion} ready · Restart to update`,`KASE ${stagedUpdateVersion} готово · Перезапустите`)
   }
   if(readyBtn){
     const sp=readyBtn.querySelector('span');
     if(sp)sp.textContent=t3('Riavvia per aggiornare','Restart to update','Перезапустить для обновления');
     readyBtn.title=t3(`Riavvia KASE per completare l'aggiornamento a ${stagedUpdateVersion}`,`Restart KASE to finish updating to ${stagedUpdateVersion}`,`Перезапустите KASE для обновления до ${stagedUpdateVersion}`);
     readyBtn.hidden=false
   }
   if(hBadge){
     hBadge.textContent=t3(`Riavvia · ${stagedUpdateVersion}`,`Restart · ${stagedUpdateVersion}`,`Обновить · ${stagedUpdateVersion}`);
     hBadge.title=t3(`KASE ${stagedUpdateVersion} pronto all'installazione`,`KASE ${stagedUpdateVersion} ready to install`,`KASE ${stagedUpdateVersion} готово к установке`);
     hBadge.hidden=false
   }
   if(st)st.textContent=t3(
     `KASE ${stagedUpdateVersion} è pronto. Riavvia per applicarlo ora oppure verrà installato automaticamente alla chiusura.`,
     `KASE ${stagedUpdateVersion} is ready. Restart to apply now, or it will install automatically when you close KASE.`,
     `KASE ${stagedUpdateVersion} загружен. Перезапустите сейчас или он установится при закрытии.`
   );
   if(instBtn){
     instBtn.replaceChildren(icon('reload'),el('span',t3('Riavvia per aggiornare','Restart to update','Перезапустить для обновления')));
     instBtn.hidden=false;instBtn.disabled=false
   }
   return
 }
 stagedUpdateVersion='';
 if(msg.status==='not-writable'){
   notWritableReleaseUrl=String(msg.releaseUrl||'https://github.com/svogliatq/kase/releases/latest');
   if(vBtn){
     vBtn.classList.add('hasUpdate');
     vBtn.title=t3(`Aggiornamento KASE ${msg.version||''} disponibile (download manuale)`,`KASE ${msg.version||''} update available (manual download)`,`Доступно обновление KASE ${msg.version||''}`)
   }
   if(st)st.textContent=msg.message||t3('La cartella di KASE non è scrivibile: scarica la nuova versione dalla pagina release su GitHub.','KASE folder is not writable: download the new version from the GitHub releases page.','Папка KASE недоступна для записи: скачайте новую версию с GitHub.');
   if(instBtn){
     instBtn.replaceChildren(icon('download'),el('span',t3('Apri pagina release','Open release page','Открыть страницу релиза')));
     instBtn.hidden=false;instBtn.disabled=false
   }
   return
 }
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
   if(instBtn&&pendingUpdate.url){
     instBtn.replaceChildren(icon('download'),el('span',t3('Aggiorna','Update','Обновить')));
     instBtn.hidden=false;instBtn.disabled=false
   }
   return
 }
 if(!silent)st.textContent=msg.message||t3('Controllo aggiornamenti non riuscito.','Update check failed.','Не удалось проверить обновления.');
 try{localStorage.removeItem(RESTORE_ONCE_KEY)}catch{}
}

function settings(section=0){
 if(!Number.isInteger(section))section=0;
 activeSettingsSection=section;
 settingsAnimRefresh=null;
 const micro=txt=>el('p',txt,'microNote');
 const blockNote=(txt,actionLbl='',onAction=null)=>{
   const r=el('div','','blockNoteRow');
   r.append(el('span',txt));
   if(actionLbl&&onAction){
     const b=button(actionLbl,onAction,'miniPill');
     r.append(b)
   }
   return r
 };
 const activeAccentHex=()=>((colorMode&&customAccent&&HEX_RE.test(customAccent))?customAccent:(TONE_PALETTES[tone]||TONE_PALETTES.moon).accent).toLowerCase();
 const languageRow=select(tr('Interface language'),{it:'Italiano',en:'English',ru:'Русский'},language,changeLanguage);
 languageRow.querySelector('select').id='language';
 const loginRow=check(t3('Avvia KASE all\'avvio di Windows','Launch KASE on Windows startup','Запускать KASE при старте Windows'),login,v=>{loginBox.disabled=true;send('autostart-set',v)});
 const loginBox=loginRow.querySelector('input');loginBox.id='loginToggle';loginBox.disabled=!bridge;
 const zones={local:tr('System default'),UTC:'UTC','Europe/Moscow':tr('Moscow')};
 for(const z of Intl.supportedValuesOf?.('timeZone')||['Europe/London','Europe/Warsaw','America/New_York','Asia/Tokyo'])zones[z]??=z.replaceAll('_',' ');
 if(zone!=='local')zones[zone]??=zone;
 const homePosWrap=el('div','','segWrap');
 homePosWrap.append(el('span',t3('Posizione Home','Home position','Расположение блока'),'segTitle'));
 const homePosBar=el('div','','segBar');
 const paintHomePosBar=()=>{
   for(const n of homePosBar.children)n.classList.toggle('active',n.dataset.pos===homePos)
 };
 for(const [k,lbl] of [['left',t3('Sinistra','Left','Слева')],['center',t3('Centro','Center','Центр')],['right',t3('Destra','Right','Справа')]]){
   const pb=button(lbl,()=>{
     homePos=k;save('homePos',k);applyHome();appearance();
     paintHomePosBar();
     syncBgSection();syncAvatarCard();syncAnimVisibility()
   },homePos===k?'active':'');
   pb.dataset.pos=k;
   homePosBar.append(pb)
 }
 homePosWrap.append(homePosBar);
 const homePosNote=micro(t3('Sposta logo, barra di ricerca e siti rapidi.','Moves logo, search bar and shortcuts.','Перемещает логотип, поиск и ярлыки.'));
 const rows=[
    group(select(t3('Posizione orologio','Clock corner','Угол часов'),{tr:tr('Top right'),tl:tr('Top left'),br:tr('Bottom right'),bl:tr('Bottom left')},corner,v=>{corner=v;save('corner',v);applyHome()}),
    select(tr('Time zone'),zones,zone,v=>{zone=v;resetZone();save('zone',zone);clock()}),
    select(t3('Dimensione ricerca','Search bar size','Размер поиска'),{small:tr('Compact'),normal:tr('Default'),large:tr('Large')},searchSize,v=>{searchSize=v;save('searchSize',v);applyHome()})),
    group(el('div'),select(t3('Inquadratura','Portrait framing','Кадрирование портрета'),{normal:tr('Default'),large:tr('Larger'),close:tr('Close-up')},zoom,setZoomAnimated),
     check(t3('Orologio','Clock','Часы'),showClock,on=>{showClock=on;save('clock',on);clock();syncHomeVisibility()})),
    group(check(t3('Animazioni di menu e pannelli','Menu and panel animations','Анимации меню и панелей'),effects,v=>{effects=v;save('effects',v);applyHome();syncAnimVisibility()}),select(t3('Velocità transizioni','Transition speed','Скорость переходов'),{slow:tr('Slow'),normal:tr('Normal'),fast:tr('Fast')},speed,v=>{speed=v;save('speed',v);applyHome()}),check(t3('Movimento capelli','Hair motion','Движение волос'),motion&&hairOn,v=>{hairOn=v;save('hairOn',v);if(v)changeMotion(true);else updateMotion();settings(section)}),check(t3('Battito di ciglia','Eye blink','Моргание'),blink&&motion,v=>{changeBlink(v);settings(section)}),check(t3('Pioggia di meteore','Meteor shower','Звездопад'),shower&&motion,v=>{changeShower(v);settings(section)}),check(t3('Mostra schermata iniziale','Show startup splash','Показывать заставку'),$('showIntro').checked,show=>setIntro(show)),select(t3('Intensità del vento','Wind strength','Сила ветра'),{'0.55':tr('Light'),'1':tr('Normal speed'),'1.35':tr('Strong')},power,v=>{power=v;save('wind',v);updateMotion()})),
    group(restoreToggle(),select(t3('Motore di ricerca','Search engine','Поисковая система'),Object.fromEntries(Object.keys(engines).map(n=>[n,tr(n)])),engine,v=>{engine=v;save('engine',engine);engineState()})),
    item('layers',t3('Siti rapidi','Quick sites','Быстрый доступ'),()=>shortcutList(()=>settings(1)),quick.length+t3(' di '+MAX_QUICK,' of '+MAX_QUICK,' из '+MAX_QUICK)),
    item('command',tr('Quick commands'),()=>commands(false),'Ctrl+K')
 ];
 const [clockRows,theme,motionRows,home,shortcuts,cmd]=rows;
 const [effectsRow,speedRow,hairRow,blinkRow,starsRow,introRow,windRow]=[...motionRows.children];
 const hairInp=hairRow.querySelector('input');if(hairInp)hairInp.id='hairToggle';
 const blinkInp=blinkRow.querySelector('input');if(blinkInp)blinkInp.id='blinkToggle';
 const starsInp=starsRow.querySelector('input');if(starsInp)starsInp.id='starsToggle';
 const introInp=introRow.querySelector('input');if(introInp)introInp.id='introSettingToggle';
 windRow.id='windRow';
 const [restore,engineRow]=[...home.children];
 const [,zoomRow,timeRow]=[...theme.children];

 const clockFontWrap=el('div','','clockFontWrap');
 clockFontWrap.append(el('span',t3('Font orologio','Clock font','Шрифт часов'),'segTitle'),fontPickerGrid(clockFont,k=>{clockFont=k;save('clockFont',k);applyHome()}));

 function syncHomeVisibility(){
   engineRow.hidden=!showHomeSearch;
   clockRows.children[2].hidden=!showHomeSearch;
   clockFontWrap.hidden=!showClock;
   clockRows.children[0].hidden=!showClock;
   clockRows.children[1].hidden=!showClock
 }

 // Aspetto -> Tema base
 const colorModeRow=check(t3('Modalità Colori','Color mode','Цветной режим'),colorMode,on=>{
   colorMode=on;save('colorMode',on);appearance();
   syncAspectSection();
   syncAccentControls()
 });
 colorModeRow.querySelector('input').id='colorModeToggle';
 const colorModeNote=micro(t3('Off: interfaccia in bianco e nero. Lo sfondo Home colorato resta sempre a colori.','Off: monochrome interface. A colored Home background stays in color.','Выкл: ч/б интерфейс. Цветной фон главной остаётся цветным.'));
 const oledRow=check(t3('Nero puro OLED','OLED True Black','Чистый чёрный OLED'),oledBlack,on=>{
   oledBlack=on;save('oledBlack',on);appearance();send('config-oled',on);
   syncAspectSection()
 });
 oledRow.querySelector('input').id='oledToggle';
 const oledNote=micro(t3('Barre e pannelli neri assoluti (#000000).','Absolute black bars and panels (#000000).','Абсолютно чёрные панели (#000000).'));
 const monoFavRow=check(t3('Icone siti in bianco e nero','Monochrome site icons','Ч/б иконки сайтов'),monoFavicons,on=>{
   monoFavicons=on;save('monoFavicons',on);appearance()
 });
 monoFavRow.querySelector('input').id='monoFaviconsToggle';
 const monoFavNote=micro(t3('Mostra le icone dei siti in scala di grigi.','Displays site icons in grayscale.','Показывает иконки сайтов в оттенках серого.'));
 const topAspectCard=group(colorModeRow,colorModeNote,oledRow,oledNote,monoFavRow,monoFavNote);

 // Aspetto -> Colore d'accento (con micro-note esplicite se bloccato)
 const accentCard=el('div','','accentPickerCard');
 const accentTop=el('div','','accentTopRow');
 const chips=el('div','','chips');
 for(const [k,label] of Object.entries({moon:tr('Moon'),ice:tr('Ice'),iris:tr('Iris'),rose:tr('Rose')})){
   const c=button('',()=>{
     tone=k;customAccent='';save('tone',k);save('customAccent','');appearance();syncAccentControls(true)
   },(!customAccent&&k===tone)?'chosen':'');
   c.dataset.tone=k;c.title=label;chips.append(c)
 }
 const accentCtrl=el('div','','accentControlsRow');
 const cpSwatch=el('span','','cpSwatch');cpSwatch.setAttribute('aria-hidden','true');
 const hexField=el('input','','hexInput');hexField.type='text';hexField.maxLength=7;hexField.spellcheck=false;hexField.setAttribute('aria-label','#HEX');
 const resetAccentBtn=button('',()=>{
   customAccent='';tone='moon';save('customAccent','');save('tone','moon');appearance();syncAccentControls(true)
 },'miniIconBtn');
 resetAccentBtn.title=t3('Ripristina solo questo colore','Reset only this color','Сбросить только этот цвет');
 resetAccentBtn.setAttribute('aria-label',resetAccentBtn.title);
 resetAccentBtn.append(icon('reopen'));
 resetAccentBtn.hidden=!customAccent&&tone==='moon';
 accentCtrl.append(cpSwatch,hexField,resetAccentBtn);
 accentTop.append(el('span',t3('Accento','Accent','Акцент')),chips);

 // 2D interactive HSV square + 1 thin rainbow Hue slider
 let curH=210,curS=0.3,curV=0.98;
 const initRgb=parseHexRgb(activeAccentHex());
 if(initRgb){const ih=rgbToHsv(initRgb.r,initRgb.g,initRgb.b);if(ih.s>0.01)curH=ih.h;curS=ih.s;curV=ih.v}
 const cpSquare=el('div','','cpSquare');
 cpSquare.tabIndex=0;
 cpSquare.setAttribute('role','slider');
 cpSquare.setAttribute('aria-label',t3('Accento','Accent','Акцент'));
 const cpThumb=el('div','','cpThumb');
 cpSquare.append(cpThumb);
 const cpHue=el('input','','cpHue');
 cpHue.type='range';cpHue.min='0';cpHue.max='360';cpHue.step='1';
 cpHue.setAttribute('aria-label',t3('Tonalità','Hue','Оттенок'));

 function renderPickerVisuals(){
   const hex=hsvToHex(curH,curS,curV);
   cpSquare.style.setProperty('--cp-h',String(curH));
   cpThumb.style.left=(curS*100)+'%';
   cpThumb.style.top=((1-curV)*100)+'%';
   cpThumb.style.background=hex;
   cpSwatch.style.background=hex;
   cpHue.value=String(curH);
   if(document.activeElement!==hexField)hexField.value=hex.toUpperCase();
   cpSquare.setAttribute('aria-valuetext',hex.toUpperCase())
 }
 function commitHsv(){
   const hex=hsvToHex(curH,curS,curV);
   customAccent=hex;save('customAccent',customAccent);appearance();
   renderPickerVisuals();
   resetAccentBtn.hidden=false;
   for(const n of chips.children)n.classList.remove('chosen')
 }
 function applyCustomHex(hex){
   if(!HEX_RE.test(hex))return;
   customAccent=hex.toLowerCase();
   save('customAccent',customAccent);
   appearance();
   syncAccentControls(true)
 }
 function syncAccentControls(fromHex=false){
   const hex=activeAccentHex();
   if(fromHex){
     const rgb=parseHexRgb(hex)||{r:246,g:247,b:251};
     const hsv=rgbToHsv(rgb.r,rgb.g,rgb.b);
     if(hsv.s>0.01)curH=hsv.h;
     curS=hsv.s;curV=hsv.v
   }
   renderPickerVisuals();
   cpSwatch.style.background=hex;
   if(document.activeElement!==hexField)hexField.value=hex.toUpperCase();
   for(const n of chips.children)n.classList.toggle('chosen',!customAccent&&n.dataset.tone===tone);
   resetAccentBtn.hidden=!customAccent&&tone==='moon'
 }
 function setSvFromPointer(ev){
   const r=cpSquare.getBoundingClientRect();
   if(r.width<=0||r.height<=0)return;
   curS=Math.max(0,Math.min(1,(ev.clientX-r.left)/r.width));
   curV=Math.max(0,Math.min(1,1-(ev.clientY-r.top)/r.height));
   commitHsv()
 }
 let cpDragging=false;
 cpSquare.onpointerdown=ev=>{
   if(ev.button!==0)return;
   ev.preventDefault();
   cpDragging=true;
   cpSquare.setPointerCapture(ev.pointerId);
   setSvFromPointer(ev)
 };
 cpSquare.onpointermove=ev=>{if(cpDragging)setSvFromPointer(ev)};
 const endCpDrag=ev=>{
   if(!cpDragging)return;
   cpDragging=false;
   if(ev&&cpSquare.hasPointerCapture?.(ev.pointerId))cpSquare.releasePointerCapture(ev.pointerId)
 };
 cpSquare.onpointerup=endCpDrag;
 cpSquare.onpointercancel=endCpDrag;
 cpSquare.onkeydown=ev=>{
   const step=ev.shiftKey?0.05:0.02;
   if(ev.key==='ArrowLeft'){curS=Math.max(0,curS-step)}
   else if(ev.key==='ArrowRight'){curS=Math.min(1,curS+step)}
   else if(ev.key==='ArrowUp'){curV=Math.min(1,curV+step)}
   else if(ev.key==='ArrowDown'){curV=Math.max(0,curV-step)}
   else return;
   ev.preventDefault();commitHsv()
 };
 cpHue.oninput=()=>{
   curH=((Number(cpHue.value)||0)%360+360)%360;
   commitHsv()
 };
 hexField.oninput=()=>{const v=hexField.value.trim();if(HEX_RE.test(v))applyCustomHex(v)};
 hexField.onblur=()=>{hexField.value=activeAccentHex().toUpperCase()};
 accentCard.append(accentTop,accentCtrl,cpSquare,cpHue);
 const accentNote=micro(t3('Evidenzia pulsanti, bordi e scheda attiva.','Highlights buttons, borders and the active tab.','Выделяет кнопки, рамки и активную вкладку.'));
 const ambientRow=check(t3('Colora barre e pannelli','Tint bars and panels','Оттенок панелей и вкладок'),ambientTint,on=>{
   ambientTint=on;save('ambientTint',on);appearance()
 });
 const ambInp0=ambientRow.querySelector('input');if(ambInp0)ambInp0.id='ambientToggle';
 const accentGroup=group();
 function syncAspectSection(){
   accentGroup.replaceChildren();
   if(colorMode){
     accentGroup.append(accentCard,accentNote);
     if(oledBlack){
       accentGroup.append(blockNote(t3('Colora barre e pannelli: disattivato da Nero puro OLED.','Tint bars and panels: disabled by OLED True Black.','Оттенок панелей: отключён режимом OLED.')))
     }else{
       accentGroup.append(ambientRow)
     }
   }else{
     accentGroup.append(
       blockNote(t3('Colore d’accento: attivo solo in modalità Colori.','Accent color: active only in Color mode.','Акцент: активен только в цветном режиме.')),
       blockNote(oledBlack
         ?t3('Colora barre e pannelli: disattivato da Nero puro OLED.','Tint bars and panels: disabled by OLED True Black.','Оттенок панелей: отключён режимом OLED.')
         :t3('Colora barre e pannelli: attivo solo in modalità Colori.','Tint bars and panels: active only in Color mode.','Оттенок панелей: активен только в цветном режиме.'))
     )
   }
 }
 syncAccentControls(true);
 syncAspectSection();

 // Sfondo Home 3-way selector (in Home tab)
 const bgWrap=el('div','','segWrap');
 const bgBar=el('div','','segBar');
 const bgDetail=el('div','','settingsSub');

 const heading=txt=>el('h3',tr(txt));
 const lead=txt=>el('p',txt,'sectionLead');
 const preview=el('div','','stylePreview');
 preview.setAttribute('aria-hidden','true');
 const logo=el('img');logo.src='word.svg';logo.alt='';
 const field=el('div');field.append(icon('search'),el('span'),el('b','→'));
 preview.append(logo,field);
 const [memory,sleepExBox,devices,defaults]=extraSettings();
 const titles=['General','Home','Style','Animations'].map(tr).concat([t3('Scudo & Privacy','Shield & Privacy','Щит и приватность'),tr('Permissions'),tr('System'),tr('Updates')]);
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
 shieldControls.hidden=shieldState.level===0;
 shieldExBox.hidden=shieldState.level===0;
 const httpsRow=check(tr('HTTPS only'),onlyHTTPS,on=>{onlyHTTPS=on;save('onlyHTTPS',on);send(on?'https-on':'https-off')});
 const memHistRow=check(tr('In-memory history only'),volatileHistory,on=>{
   if(!on){
     try{localStorage.setItem('volatileHistory','false')}catch{memHistRow.querySelector('input').checked=true;notify(tr('Could not save changes'));return}
     visits=[];searches=[];closed=[];volatileHistory=false;lastSaved='';send('volatile-history',false);snapshot();return
   }
   memHistRow.querySelector('input').checked=false;
   dialog(tr('Remove saved history?'),[el('p',tr('Delete visits, searches and the saved session? Open tabs will stay open. Tab restore is paused while this mode is on. Site data is separate.')),
   button(tr('Delete and enable'),()=>{
     try{localStorage.setItem('volatileHistory','true')}catch{notify(tr('Could not save changes'));return}
     try{for(const key of ['lastSession','visits','searches',SESSION_BACKUP_KEY,RESTORE_ONCE_KEY,CLOSED_TABS_KEY,'domainZooms'])localStorage.removeItem(key)}
     catch{notify(tr('Could not clear the saved session'))}
     volatileHistory=true;lastSaved='';lastBackupSaved='';visits=[];searches=[];closed=[];domainZooms={};send('volatile-history',true);settings(4)
   },'action primary'),button(tr('Cancel'),()=>settings(4))],false,()=>settings(4))
 });
 memHistRow.querySelector('input').id='volatileHistory';
 const secureDnsRow=check(
   t3('Usa DNS sicuro (Cloudflare 1.1.1.1)','Use secure DNS (Cloudflare 1.1.1.1)','Использовать безопасный DNS (Cloudflare 1.1.1.1)'),
   !!backendSettings.secureDns,
   on=>{
     backendSettings.secureDns=on;
     send('update_settings',{secureDns:on});
     notify(t3('DNS sicuro aggiornato · Riavvia KASE per applicare','Secure DNS updated · Restart KASE to apply','Безопасный DNS обновлён · Перезапустите KASE'))
   }
 );
 const secureDnsInp=secureDnsRow.querySelector('input');if(secureDnsInp)secureDnsInp.id='secureDnsToggle';
 const secureDnsNote=el('p',t3('Cifra le richieste DNS tramite DoH (Cloudflare 1.1.1.1). Il cambio richiede il riavvio di KASE.','Encrypts DNS queries via DoH (Cloudflare 1.1.1.1). Requires restarting KASE.','Шифрует DNS-запросы через DoH (Cloudflare 1.1.1.1). Требуется перезапуск KASE.'),'fine');
 const privacyControls=group(
   httpsRow,
   secureDnsRow,
   secureDnsNote,
   check(tr('Local suggestions'),hints,on=>{hints=on;save('hints',on);hideFloat()}),
   check(tr('Remember closed tabs'),undo,on=>{undo=on;save('undo',on);if(!on){closed=[];saveClosedTabs()}}),
   memHistRow
 );
 const clearDataBtn=button(tr('Clear site data'),()=>{
   const confirm=button(tr('Clear'),()=>{
     clearing=true;confirm.disabled=true;cancel.disabled=true;confirm.textContent=tr('Clearing…');
     preservedBeforeClear={};
     try{
       for(let i=0;i<localStorage.length;i++){
         const k=localStorage.key(i);
         if(k&&!['visits','searches','lastSession',SESSION_BACKUP_KEY,RESTORE_ONCE_KEY,CLOSED_TABS_KEY,'domainZooms','devices'].includes(k))preservedBeforeClear[k]=localStorage.getItem(k);
       }
     }catch{preservedBeforeClear=null}
     send('clear')
   },'action primary');
   const cancel=button(tr('Cancel'),()=>settings(4));
   openPanel(tr('Clear data?'),el('p',tr('Site tabs will close. Cookies, cache, history and saved site sessions will be deleted. Bookmarks, tab groups, reading list, notes and settings will stay.')),confirm,cancel)
 });
 clearDataBtn.id='wipe';clearDataBtn.disabled=!bridge;
 const startIncognitoBtn=button(tr('Incognito'),()=>key('private'),'action');
 startIncognitoBtn.prepend(icon('mask'));
 const note=key=>el('p',tr(key),'fine');
 const isResetDirty=idx=>{
   if(idx===1)return bgMode!==DEFAULT_HOME.bgMode||activeAvatar!==DEFAULT_HOME.activeAvatar||bgGradient.style!==DEFAULT_HOME.bgGradient.style||bgGradient.c1!==DEFAULT_HOME.bgGradient.c1||bgGradient.c2!==DEFAULT_HOME.bgGradient.c2||!oledBlack||novaOutfit!==DEFAULT_HOME.novaOutfit||zoom!==DEFAULT_HOME.zoom||corner!==DEFAULT_HOME.corner||searchSize!==DEFAULT_HOME.searchSize||zone!==DEFAULT_HOME.zone||showClock!==DEFAULT_HOME.showClock||clockFont!==DEFAULT_HOME.clockFont||showHomeSearch!==DEFAULT_HOME.showHomeSearch||homePos!==DEFAULT_HOME.homePos||homeScale!==DEFAULT_HOME.homeScale||homeScaleAuto!==DEFAULT_HOME.homeScaleAuto||engine!==DEFAULT_HOME.engine;
   if(idx===2)return tone!=='moon'||colorMode||monoFavicons||!!customAccent||ambientTint||oledBlack!==DEFAULT_HOME.oledBlack||tabMode!=='shrink';
   if(idx===3){const defShower=!matchMedia('(prefers-reduced-motion: reduce)').matches;return fpsMode!=='30'||speed!=='normal'||!effects||!hairOn||!blink||shower!==defShower||power!=='1'}
   return false
 };
 const reset=idx=>{
   const wrap=el('div','','htEdHeadBtns');
   const lbl=idx===1
     ?t3('Ripristina layout Home su Centro Minimal OLED (mantiene siti rapidi, 6° colore e testo fluttuante)','Reset Home to Center Minimal OLED (keeps quick sites, 6th color and floating text)','Сбросить главную на Центр OLED (сохранит сайты, 6-й цвет и текст)')
     :idx===2
     ?t3('Ripristina solo la sezione Aspetto','Reset Appearance section only','Сбросить только раздел Вид')
     :t3('Ripristina solo la sezione Animazioni','Reset Animations section only','Сбросить только раздел Анимации');
   const confirmLbl=idx===1
     ?t3('Conferma ripristino su Centro Minimal OLED (siti rapidi, 6° colore e testo restano salvati)','Confirm reset to Center Minimal OLED (quick sites, 6th color & text stay saved)','Подтвердить сброс на Центр OLED (сайты, 6-й цвет и текст сохранятся)')
     :tr('Confirm reset');
   const b=button('',()=>{
     if(b.dataset.confirm!=='1'){
       b.dataset.confirm='1';
       b.classList.add('active');
       b.title=confirmLbl;
       b.setAttribute('aria-label',confirmLbl);
       return
     }
     if(idx===1){
       bgMode=DEFAULT_HOME.bgMode;activeAvatar=DEFAULT_HOME.activeAvatar;HOME_CHARACTER_CONFIG.activeAvatar=activeAvatar;
       bgGradient={...DEFAULT_HOME.bgGradient};oledBlack=DEFAULT_HOME.oledBlack;
       novaOutfit=DEFAULT_HOME.novaOutfit;zoom=DEFAULT_HOME.zoom;
       corner=DEFAULT_HOME.corner;searchSize=DEFAULT_HOME.searchSize;zone=DEFAULT_HOME.zone;
       showClock=DEFAULT_HOME.showClock;clockFont=DEFAULT_HOME.clockFont;showHomeSearch=DEFAULT_HOME.showHomeSearch;
       homePos=DEFAULT_HOME.homePos;homeScale=DEFAULT_HOME.homeScale;homeScaleAuto=DEFAULT_HOME.homeScaleAuto;engine=DEFAULT_HOME.engine;
       save('bgMode',bgMode);save('activeAvatar',activeAvatar);save('bgGradient',bgGradient);save('oledBlack',oledBlack);save('novaOutfit',novaOutfit);save('zoom',zoom);
       save('engine',engine);engineState();save('corner',corner);save('searchSize',searchSize);save('zone',zone);
       save('clock',showClock);save('clockFont',clockFont);save('showHomeSearch',showHomeSearch);save('homePos',homePos);
       save('homeScale',homeScale);save('homeScaleAuto',homeScaleAuto);send('config-oled',oledBlack);resetZone();clock();appearance()
     }
     if(idx===2){
       tone='moon';colorMode=false;monoFavicons=false;customAccent='';ambientTint=false;oledBlack=DEFAULT_HOME.oledBlack;tabMode='shrink';
       save('tone',tone);save('colorMode',false);save('monoFavicons',false);save('customAccent','');
       save('ambientTint',false);save('oledBlack',oledBlack);save('tabMode','shrink');
       applyTabMode();send('config-oled',oledBlack);appearance()
     }
     if(idx===3){
       fpsMode='30';speed='normal';effects=hairOn=blink=true;shower=!matchMedia('(prefers-reduced-motion: reduce)').matches;power='1';
       for(const [k,v] of Object.entries({fpsMode,speed,effects,hairOn,blink,shower,wind:power}))save(k,v);
       setFpsMode('30',true);changeMotion(true)
     }
     applyHome();settings(idx)
   },'miniIconBtn resetCategory');
   b.title=lbl;
   b.setAttribute('aria-label',lbl);
   b.append(icon('reopen'));
   b.hidden=!isResetDirty(idx);
   wrap.append(b);
   return wrap
 };
 const customBgRow=el('div','','line customBgRow');
 const customBgBtns=el('div','','customBgBtns');
 const pickBgBtn=button(t3('Scegli…','Choose…','Выбрать…'),pickCustomBg,'action');
 const resetBgBtn=button('',()=>send('custom-bg-reset'),'miniIconBtn');
 resetBgBtn.id='customBgReset';resetBgBtn.disabled=!hasCustomBg;resetBgBtn.hidden=!hasCustomBg;
 resetBgBtn.title=t3('Ripristina solo l’immagine di sfondo','Reset background image only','Сбросить только фоновое изображение');
 resetBgBtn.setAttribute('aria-label',resetBgBtn.title);
 resetBgBtn.append(icon('reopen'));
 customBgBtns.append(pickBgBtn,resetBgBtn);
 customBgRow.append(el('span',t3('Immagine','Image','Изображение')),customBgBtns);
 const customBgDimRow=el('div','','htSliderRow');
 customBgDimRow.id='customBgDimRow';
 customBgDimRow.hidden=!hasCustomBg||bgMode!=='custom';
 const dimBadge=el('span',customBgDim+'%','htSliderBadge');
 const dimInp=el('input');dimInp.type='range';dimInp.min='0';dimInp.max='85';dimInp.step='5';dimInp.value=String(customBgDim);
 dimInp.setAttribute('aria-label',t3('Oscuramento','Dimming','Затемнение'));
 dimInp.oninput=()=>{
   customBgDim=validCustomBgDim(dimInp.value);
   dimBadge.textContent=customBgDim+'%';
   save('customBgDim',customBgDim);
   applyCustomBgDim()
 };
 customBgDimRow.append(el('span',t3('Oscuramento','Dimming','Затемнение')),dimBadge,dimInp);
 const customBgDimNote=micro(t3('0% = luce originale · 85% = molto scura','0% = original brightness · 85% = very dark','0% = оригинал · 85% = очень темно'));
 const outfitRow=el('div','','outfitSection');
 outfitRow.id='novaOutfitGrid';
 outfitRow.append(el('span',t3('Outfit di Nova','Nova outfit','Образ Nova'),'outfitLabel'));
 const outfitCards=el('div','','outfitGrid');
 const novaOutfitKeys=Object.keys(NOVA_OUTFITS);
 for(const key of novaOutfitKeys){
   const item=NOVA_OUTFITS[key];
   const card=button('',()=>applyNovaOutfit(key),'outfitCard'+(novaOutfit===key?' active':''));
   card.dataset.outfit=key;
   card.setAttribute('aria-pressed',String(novaOutfit===key));
   const thumb=el('img');thumb.src=item.src;thumb.alt=item.label;thumb.loading='lazy';thumb.decoding='async';
   card.append(thumb,el('span',item.label));
   outfitCards.append(card)
 }
 outfitRow.append(outfitCards);

 // Colore / Gradiente controls
 const presetGrid=el('div','','presetGrid');
 for(const p of BG_PRESETS){
   const sw=button('',()=>{
     bgGradient={style:p.style,c1:p.c1,c2:p.c2,preset:p.id};
     save('bgGradient',bgGradient);appearance();syncBgColorUi()
   },'presetSwatch'+(bgGradient.preset===p.id?' active':''));
   sw.dataset.preset=p.id;sw.title=p.label;
   sw.style.background=p.style==='solid'?p.c1:`linear-gradient(135deg, ${p.c1}, ${p.c2})`;
   presetGrid.append(sw)
 }
 const savedSw=button('',()=>{
   if(!customBgPreset){
     customBgPreset={style:bgGradient.style,c1:bgGradient.c1,c2:bgGradient.c2};
     save('customBgPreset',customBgPreset);
     bgGradient={...customBgPreset,preset:'saved'};
     save('bgGradient',bgGradient);
     notify(t3('Colore salvato','Color saved','Цвет сохранён'))
   }else{
     bgGradient={...customBgPreset,preset:'saved'};
     save('bgGradient',bgGradient)
   }
   appearance();syncBgColorUi()
 },'presetSwatch savedSlot');
 savedSw.dataset.preset='saved';
 savedSw.oncontextmenu=e=>{
   e.preventDefault();e.stopPropagation();
   if(!customBgPreset)return;
   customBgPreset=null;save('customBgPreset',null);
   if(bgGradient.preset==='saved'){bgGradient={...bgGradient,preset:'custom'};save('bgGradient',bgGradient)}
   syncBgColorUi();
   notify(t3('Slot svuotato','Slot cleared','Слот очищен'))
 };
 presetGrid.append(savedSw);
 const gradStyleBar=el('div','','segBar two');
 const gradColorsRow=el('div','','gradColorsRow');
 const c1Item=el('label',t3('Primario','Primary','Основной'),'gradColorItem');
 const c1Inp=el('input');c1Inp.type='color';c1Inp.value=bgGradient.c1;c1Item.append(c1Inp);
 const c2Item=el('label',t3('Secondario','Secondary','Второй'),'gradColorItem');
 const c2Inp=el('input');c2Inp.type='color';c2Inp.value=bgGradient.c2;c2Item.append(c2Inp);
 gradColorsRow.append(c1Item,c2Item);
 function syncSavedSlot(){
   if(customBgPreset){
     savedSw.classList.remove('empty');
     savedSw.replaceChildren();
     savedSw.style.background=customBgPreset.style==='solid'?customBgPreset.c1:`linear-gradient(135deg, ${customBgPreset.c1}, ${customBgPreset.c2})`;
     savedSw.title=t3('Tasto destro per svuotare','Right-click to clear','ПКМ для очистки')
   }else{
     savedSw.classList.add('empty');
     savedSw.style.background='';
     savedSw.replaceChildren(icon('plus'));
     savedSw.title=t3('Salva colore attuale','Save current color','Сохранить текущий цвет')
   }
   savedSw.setAttribute('aria-label',savedSw.title)
 }
 function syncBgColorUi(){
   syncSavedSlot();
   for(const n of presetGrid.children)n.classList.toggle('active',n.dataset.preset===bgGradient.preset);
   gradStyleBar.replaceChildren();
   for(const [st,lbl] of [['solid',t3('Tinta unita','Solid','Сплошной')],['gradient',t3('Gradiente','Gradient','Градиент')]]){
     const sb=button(lbl,()=>{
       customBgPreset={style:st,c1:bgGradient.c1,c2:bgGradient.c2};
       save('customBgPreset',customBgPreset);
       bgGradient={...customBgPreset,preset:'saved'};
       save('bgGradient',bgGradient);appearance();syncBgColorUi()
     },bgGradient.style===st?'active':'');
     gradStyleBar.append(sb)
   }
   c1Inp.value=bgGradient.c1;
   c2Inp.value=bgGradient.c2;
   c2Item.hidden=bgGradient.style==='solid'
 }
 const applyPickerColor=()=>{
   customBgPreset={style:bgGradient.style,c1:bgGradient.c1,c2:bgGradient.c2};
   save('customBgPreset',customBgPreset);
   bgGradient={...customBgPreset,preset:'saved'};
   save('bgGradient',bgGradient);
   syncSavedSlot();
   for(const n of presetGrid.children)n.classList.toggle('active',n.dataset.preset==='saved');
   appearance()
 };
 c1Inp.oninput=()=>{bgGradient={...bgGradient,c1:c1Inp.value.toLowerCase()};applyPickerColor()};
 c2Inp.oninput=()=>{bgGradient={...bgGradient,c2:c2Inp.value.toLowerCase()};applyPickerColor()};
 syncBgColorUi();
 const colorBgBox=el('div','','accentPickerCard');
 const colorBgNote=micro(t3('Il 6° riquadro salva il tuo colore. Tasto destro per svuotarlo.','The 6th slot saves your color. Right-click to clear it.','6-й слот сохраняет ваш цвет. ПКМ — очистить.'));
 colorBgBox.append(presetGrid,gradStyleBar,gradColorsRow,colorBgNote);

 // Home -> Card Personaggio KASE (Nova, Minimal OLED) + future outfits hook
 const avatarCard=group();
 avatarCard.id='avatarCard';
 function buildCharacterGrid(){
   const wrap=el('div','','avatarSection');
   wrap.append(el('span',t3('Personaggio e stile Home','Home character & style','Персонаж и стиль главной'),'avatarLabel'));
   const grid=el('div','','avatarGrid');
   const presets=[
     ['nova','Nova',KASE_AVATARS.nova.src],
     ['minimal','Minimal OLED','']
   ];
   for(const [pid,lbl,imgSrc] of presets){
     const isAct=(pid==='minimal'&&bgMode==='color'&&homePos==='center')||(Object.hasOwn(KASE_AVATARS,pid)&&bgMode==='avatar'&&activeAvatar===pid);
     const card=button('',()=>{
       selectCharacterPreset(pid);
       paintHomePosBar();syncBgSection();syncAvatarCard();syncAnimVisibility()
     },'avatarCard'+(isAct?' active':''));
     card.dataset.preset=pid;
     card.setAttribute('aria-pressed',String(isAct));
     if(imgSrc){
       const th=el('img');th.src=imgSrc;th.alt=lbl;th.loading='lazy';th.decoding='async';
       card.append(th)
     }else{
       const mn=el('div','OLED','avatarMinimal');
       card.append(mn)
     }
     card.append(el('span',lbl));
     grid.append(card)
   }
   wrap.append(grid);
   return wrap
 }
 function syncAvatarCard(){
   avatarCard.replaceChildren(buildCharacterGrid());
   if(bgMode==='avatar'&&homePos!=='center'){
     if(novaOutfitKeys.length>1)avatarCard.append(outfitRow,zoomRow);
     else avatarCard.append(zoomRow)
   }else if(bgMode==='custom'&&hasCustomBg&&homePos!=='center'){
     avatarCard.append(
       zoomRow,
       blockNote(
         t3('Personaggi: disponibili fuori dalla modalità Immagine.','Characters: available outside custom Image mode.','Персонажи: доступны вне режима своего изображения.'),
         t3('Nova','Nova','Nova'),
         ()=>{selectCharacterPreset('nova');paintHomePosBar();syncBgSection();syncAvatarCard();syncAnimVisibility()}
       )
     )
   }
 }
 // Animazioni -> Card Interfaccia e Card Effetti sulla Home
 const animUiCard=group();
 const animHomeCard=group();
 animHomeCard.id='animHomeCard';
 function syncAnimVisibility(){
   animUiCard.replaceChildren(effectsRow);
   if(effects){
     animUiCard.append(speedRow)
   }else{
     animUiCard.append(blockNote(t3('Velocità transizioni: disattivata dalle animazioni di menu spente sopra.','Transition speed: disabled while menu animations above are off.','Скорость переходов: отключена вместе с анимациями меню выше.')))
   }
   animHomeCard.replaceChildren();
   if(bgMode==='color'){
     animHomeCard.append(blockNote(t3('Effetti sulla Home: disattivati perché lo sfondo è in modalità Colore.','Home effects: disabled because the background is set to Color.','Эффекты главной: отключены для цветного фона.')))
   }else if(fpsMode==='off'){
     animHomeCard.append(blockNote(t3('Bloccati dal profilo «Nessuna» scelto sopra. Alza il cursore per attivarli.','Blocked by the “Off” profile above. Raise the slider to enable them.','Отключено профилем «Выкл» выше. Сдвиньте ползунок для включения.')))
   }else if(homePos==='center'||(bgMode==='custom'&&hasCustomBg)){
     animHomeCard.append(
       starsRow,
       blockNote(t3('Animazione personaggio: disponibile solo con Nova a Sinistra o Destra.','Character animation: available only with Nova on Left or Right.','Анимация персонажа: только с Nova слева или справа.'))
     )
   }else{
     animHomeCard.append(hairRow);
     if(hairOn)animHomeCard.append(windRow);
     else animHomeCard.append(blockNote(t3('Intensità del vento: attiva solo con Movimento capelli acceso.','Wind strength: active only when Hair motion is on.','Сила ветра: активна только с движением волос.')));
     animHomeCard.append(blinkRow,starsRow)
   }
 }
 settingsAnimRefresh=syncAnimVisibility;

 function syncBgSection(){
   bgBar.replaceChildren();
   for(const [m,lbl] of [['avatar','Nova'],['custom',t3('Immagine','Image','Изображение')],['color',t3('Colore','Color','Цвет')]]){
     const mb=button(lbl,()=>{
       if(m==='avatar'){selectCharacterPreset(activeAvatar)}
       else{bgMode=m;save('bgMode',m);appearance()}
       paintHomePosBar();syncBgSection();syncAvatarCard();syncAnimVisibility()
     },bgMode===m?'active':'');
     bgBar.append(mb)
   }
   bgDetail.replaceChildren();
   if(bgMode==='avatar'){
     bgDetail.hidden=true
   }else if(bgMode==='custom'){
     bgDetail.hidden=false;
     customBgDimRow.hidden=!hasCustomBg;
     customBgDimNote.hidden=!hasCustomBg;
     bgDetail.append(customBgRow,customBgDimRow,customBgDimNote)
   }else{
     bgDetail.hidden=false;
     bgDetail.append(colorBgBox)
   }
 }
 bgWrap.append(bgBar,bgDetail);
 syncBgSection();
 syncAvatarCard();
 syncHomeVisibility();
 syncAnimVisibility();
 const bgGroup=group(bgWrap);
 const tabBarNote=micro('');
 const syncTabBarNote=()=>{
   tabBarNote.textContent=tabMode==='shrink'
     ?t3('Adattive: si regolano in base a quante schede apri.','Adaptive: adjusts automatically to how many tabs you open.','Адаптивные: подстраиваются под количество вкладок.')
     :t3('Scorrevoli: mantengono la larghezza e scorrono di lato.','Scrollable: keeps tab width and scrolls sideways.','Прокрутка: сохраняют ширину и прокручиваются вбок.')
 };
 const tabBarRow=select(t3('Stile barra delle schede','Tab bar style','Стиль панели вкладок'),{shrink:t3('Adattive','Adaptive','Адаптивные'),scroll:t3('Scorrevoli','Scrollable','Прокрутка')},tabMode,v=>{tabMode=v;save('tabMode',v);applyTabMode();syncTabBarNote()});
 syncTabBarNote();
 const importBtn=item('download',t3('Importa da browser','Import from browsers','Импорт из браузеров'),()=>importPanel(false,()=>settings(0)));
 const backupCard=el('div','','backupCard');
 backupCard.append(
   el('strong',t3('Backup','Backup','Резервная копия')),
   el('p',t3('Preferiti, rapidi, whitelist Shield e aspetto.','Bookmarks, shortcuts, Shield whitelist and appearance.','Закладки, ярлыки, исключения Shield и вид.'),'fine')
 );
 const backupRow=el('div','','backupRow');
 backupRow.append(
   button(t3('Esporta JSON','Export JSON','Экспорт JSON'),exportConfigJson,'action'),
   button(t3('Importa JSON','Import JSON','Импорт JSON'),importConfigJsonFile,'action')
 );
 const importHtmlBtn=button(t3('Importa HTML','Import HTML','Импорт HTML'),importBookmarksHtmlFile,'action');
 backupCard.append(backupRow,importHtmlBtn);
 const showHomeSearchRow=check(t3('Barra di ricerca','Search bar','Строка поиска'),showHomeSearch,on=>{showHomeSearch=on;save('showHomeSearch',on);applyHome();syncHomeVisibility()});
 showHomeSearchRow.querySelector('input').id='showHomeSearchToggle';
 const hsRow=el('div','','hsRow'),hsMeta=el('div','','hsMeta');
 const hsBadge=el('span',Math.round(effectiveHomeScale()*100)+'%','htSliderBadge');
 const hsInp=el('input');hsInp.type='range';hsInp.min='60';hsInp.max='140';hsInp.step='5';hsInp.value=String(homeScale);
 hsInp.setAttribute('aria-label',t3('Dimensione Home','Home scale','Масштаб главной'));
 const syncHsReset=()=>{hsResetBtn.hidden=!homeScaleAuto&&homeScale===100};
 const hsAutoBtn=button('Auto',()=>{
   homeScaleAuto=!homeScaleAuto;save('homeScaleAuto',homeScaleAuto);
   hsAutoBtn.classList.toggle('active',homeScaleAuto);
   hsAutoBtn.setAttribute('aria-pressed',String(homeScaleAuto));
   applyHomeScale();hsBadge.textContent=Math.round(effectiveHomeScale()*100)+'%';syncHsReset()
 },'pillAuto'+(homeScaleAuto?' active':''));
 hsAutoBtn.setAttribute('aria-pressed',String(homeScaleAuto));
 const hsResetBtn=button('',()=>{
   homeScale=100;homeScaleAuto=false;save('homeScale',100);save('homeScaleAuto',false);
   hsInp.value='100';hsAutoBtn.classList.remove('active');hsAutoBtn.setAttribute('aria-pressed','false');
   applyHomeScale();hsBadge.textContent='100%';syncHsReset()
 },'miniIconBtn');
 hsResetBtn.title=t3('Ripristina solo la dimensione Home','Reset Home size only','Сбросить только масштаб главной');
 hsResetBtn.setAttribute('aria-label',hsResetBtn.title);
 hsResetBtn.append(icon('reopen'));
 syncHsReset();
 hsInp.oninput=()=>{
   homeScale=validHomeScale(hsInp.value);
   if(homeScaleAuto){homeScaleAuto=false;save('homeScaleAuto',false);hsAutoBtn.classList.remove('active');hsAutoBtn.setAttribute('aria-pressed','false')}
   save('homeScale',homeScale);applyHomeScale();hsBadge.textContent=homeScale+'%';syncHsReset()
 };
 hsMeta.append(hsBadge,hsAutoBtn,hsResetBtn);
 hsRow.append(el('span',t3('Dimensione Home','Home scale','Масштаб главной')),hsMeta,hsInp);
 const hsNote=micro(t3('Ridimensiona gli elementi sulla pagina iniziale.','Resizes elements on the start page.','Меняет масштаб элементов на главной.'));
 const htCompactRow=el('div','','htCompactRow');
 const htCompactLabel=el('span',t3('Testo fluttuante','Floating text','Плавающий текст'),'htCompactLabel');
 const htCompactActions=el('div','','htCompactActions');
 const htEditBtn=button('',()=>openHomeTextEditor(),'htPencilBtn');
 htEditBtn.title=t3('Modifica testo','Edit text','Изменить текст');
 htEditBtn.setAttribute('aria-label',htEditBtn.title);
 htEditBtn.append(icon('edit'));
 const htSw=el('input');htSw.type='checkbox';htSw.id='homeTextToggle';htSw.checked=!!homeText.enabled;
 htSw.setAttribute('aria-label',t3('Testo fluttuante','Floating text','Плавающий текст'));
 htSw.onchange=()=>{homeText.enabled=htSw.checked;saveHomeText();if(htSw.checked&&!homeText.text.trim())openHomeTextEditor()};
 htCompactActions.append(htEditBtn,htSw);
 htCompactRow.append(htCompactLabel,htCompactActions);
 const htNote=micro(t3('Aggiungi una scritta libera spostabile sulla Home.','Add a free movable label on Home.','Добавьте свободную надпись на главной.'));
 const dlSettingsCard=el('div','','dlSettingsCard');
 dlSettingsCard.id='dlSettingsCard';
 dlSettingsCard.append(
   el('strong',tr('Downloads')),
   el('span',t3('Posizione','Location','Расположение'),'dlPathLabel')
 );
 const dlFolderPath=el('div',backendSettings.downloadDir||backendSettings.defaultDownloadDir||t3('Cartella Download predefinita','Default Downloads folder','Папка загрузок по умолчанию'),'dlPathBox');
 dlFolderPath.id='dlFolderPath';
 const dlActions=el('div','','dlSettingsActions');
 const dlResetBtn=button(t3('Ripristina','Reset','Сбросить'),()=>{
   backendSettings.downloadDir='';
   send('update_settings',{downloadDir:''});
   syncDownloadSettingsUi()
 },'action');
 dlResetBtn.id='dlResetFolderBtn';
 dlResetBtn.hidden=!backendSettings.downloadDir;
 dlActions.append(
   button(t3('Cambia','Change','Изменить'),()=>send('pick_download_folder'),'action'),
   dlResetBtn
 );
 const askWhereRow=check(t3('Chiedi dove salvare ogni file prima di scaricarlo','Ask where to save each file before downloading','Всегда указывать место для скачивания'),!!backendSettings.askWhereToSave,on=>{
   backendSettings.askWhereToSave=on;
   send('update_settings',{askWhereToSave:on})
 });
 const askWhereInp=askWhereRow.querySelector('input');if(askWhereInp)askWhereInp.id='askWhereToSaveToggle';
 dlSettingsCard.append(dlFolderPath,dlActions,askWhereRow);
 const autoUpdateRow=check(t3('Aggiornamenti automatici in background','Automatic background updates','Автоматические обновления в фоне'),backendSettings.autoUpdate!==false,on=>{
   backendSettings.autoUpdate=on;
   send('update_settings',{autoUpdate:on})
 });
 const autoUpdateInp=autoUpdateRow.querySelector('input');if(autoUpdateInp)autoUpdateInp.id='autoUpdateToggle';
 const savedPermsCard=el('div','','permSavedCard');
 savedPermsCard.id='savedPermsCard';
 const panels=[
  [defaults,dlSettingsCard,importBtn,backupCard,group(languageRow),heading('Startup'),group(restore,loginRow,introRow,autoUpdateRow)],
  [
    lead(t3('Scegli cosa vedi nella pagina iniziale.','Choose what appears on your start page.','Выберите, что показывать на главной.')),
    preview,
    el('h3',t3('Sfondo della Home','Home background','Фон главной')),bgGroup,
    el('h3',t3('Posizione e grandezza','Position and size','Позиция и размер')),group(homePosWrap,homePosNote,hsRow,hsNote),
    el('h3',t3('Elementi sulla Home','Home elements','Элементы главной')),group(showHomeSearchRow,engineRow,clockRows.children[2],timeRow,clockFontWrap,clockRows.children[0],clockRows.children[1],htCompactRow,htNote),
    shortcuts,cmd,
    el('h3',t3('Personaggio KASE','KASE character','Персонаж KASE')),avatarCard,
    reset(1)
  ],
  [
    lead(t3('Colori e stile delle barre del browser.','Colors and style for the browser bars.','Цвета и стиль панелей браузера.')),
    el('h3',t3('Tema base','Base theme','Базовая тема')),topAspectCard,
    el('h3',t3('Colore d’accento','Accent color','Акцентный цвет')),accentGroup,
    el('h3',t3('Interfaccia','Interface','Интерфейс')),group(tabBarRow,tabBarNote),
    reset(2)
  ],
  [
    lead(t3('Fluidità ed effetti di movimento.','Smoothness and motion effects.','Плавность и эффекты движения.')),
    el('h3',t3('Profilo fluidità','Smoothness profile','Профиль плавности')),group(fpsControl()),
    el('h3',t3('Interfaccia','Interface','Интерфейс')),animUiCard,
    el('h3',t3('Effetti sulla Home','Home effects','Эффекты главной')),animHomeCard,
    reset(3)
  ],
  [shieldCounter,el('h3',t3('Livello KASE Shield','KASE Shield level','Уровень KASE Shield')),shieldLevelSelector(()=>settings(4)),shieldControls,shieldExBox,el('h3',t3('Privacy e dati','Privacy & data','Приватность и данные')),privacyControls,startIncognitoBtn,clearDataBtn],
  [devices,savedPermsCard,item('tune',tr('Choose microphone in Windows'),()=>send('sound-input')),note('Select the system input device in Sound, then reload your voice chat tab.')],
  [memory,sleepExBox,note('Inactive tabs may sleep. Audio, mini-player and device grants are excluded.')]
 ];
 const nav=el('div','','settingsNav'),sheet=el('div','','settingsPage'),query=el('input','','settingsSearch');
 query.type='search';query.placeholder=tr('Find a setting');query.setAttribute('aria-label',query.placeholder);
 const glyph=['tune','home','spark','play','shield','lock','command','recent'];
 const keys=[
  'generali startup avvio lingua predefinito browser download downloads posizione cartella cambia chiedi dove salvare scaricare aggiornamenti automatici background auto update backup importa esporta json html запуск язык основной по умолчанию default browser загрузки папка обновления',
  'home iniziale sfondo nova avatar immagine oscuramento gradiente tinta unita primario secondario posizione destra sinistra centro dimensione auto ricerca motore orologio font carattere fuso testo fluttuante outfit inquadratura siti rapidi comandi часы время поиск фон',
  'aspetto tema colori bianco e nero oled nero puro icone accento colora barre pannelli tinta stile barra schede adattive scorrevoli цвет тема вид',
  'animazioni fluidità profilo leggero fluido massima velocità transizioni capelli vento ciglia meteore movimento движения волос ветер моргание',
  'scudo shield privacy cookie banner tracker fingerprinting https dns doh cloudflare 1.1.1.1 sicuro rete network javascript cronologia memoria incognito pulisci dati приватность',
  'permessi fotocamera microfono audio dispositivi камера звук microphone camera',
  'sistema memoria ram risparmio sospensione scarica tab sleeping память оперативка',
  'aggiornamenti versione novità updates версия'
 ];
 function choose(i){
   if(i===7){showUpdates();return}
   section=i;activeSettingsSection=i;sheet.replaceChildren(el('strong',titles[i],'categoryTitle'),...panels[i]);
   if(i===0){syncDownloadSettingsUi();if(bridge)refreshDefault()}
   if(i===5){renderSavedPermissionsCard()}
   [...nav.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
   sheet.scrollTop=0;syncPanel()
 }
 titles.forEach((title,i)=>{
   const b=button(title,()=>choose(i),'choice');b.prepend(icon(glyph[i]));b.id='section'+i;nav.append(b)
 });
 query.oninput=()=>{
    const q=query.value.trim().toLowerCase();
    for(const elHit of sheet.querySelectorAll('.searchHit'))elHit.classList.remove('searchHit');
    if(!q){[...nav.children].forEach(b=>{b.hidden=false});choose(section);return}
    // Explicit routing priority so "tinta" hits Aspetto while "tinta unita" hits Home
    const forced=(q==='download'||q==='downloads'||q==='cartella'||q==='salvare'||q==='automatici'||q==='background'||q.includes('aggiornamenti automatici'))?0:(q==='dns'||q==='doh'||q==='cloudflare'||q==='1.1.1.1'||q==='rete')?4:(q==='tinta'||q==='barre'||q==='oled'||q==='accento')?2:(q==='sfondo'||q==='testo'||q==='font'||q==='orologio'||q==='nova'||q==='avatar'||q==='outfit')?1:(q==='animazioni'||q==='fluidità'||q==='meteore'||q==='vento')?3:-1;
    let first=-1;
    [...nav.children].forEach((b,i)=>{
      const match=keys[i].includes(q)||(i<panels.length&&panels[i].some(n=>n.textContent.toLowerCase().includes(q)));
      b.hidden=!match;
      if(match&&first<0)first=i
    });
    if(forced>=0){nav.children[forced].hidden=false;first=forced}
    if(first>=0&&first<panels.length){
      choose(first);
      if(q.length>=2){
        const cands=[...sheet.querySelectorAll('.dlSettingsCard,.line,.htCompactRow,.hsRow,.fpsRow,.clockFontWrap,.segWrap,.blockNoteRow,.accentTopRow,.outfitSection,.action.item')];
        const hit=cands.find(n=>!n.hidden&&n.textContent.toLowerCase().includes(q));
        if(hit){hit.classList.add('searchHit');hit.scrollIntoView({block:'nearest'})}
      }
    }else if(first===7){
      [...nav.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(j===7)));
      sheet.replaceChildren(
        el('strong',titles[7],'categoryTitle'),
        item('spark',t3('Aggiornamenti · KASE '+appVersion,'Updates · KASE '+appVersion,'Обновления · KASE '+appVersion),showUpdates,appVersion)
      );
      sheet.scrollTop=0;syncPanel()
    }else sheet.replaceChildren(note('No results'))
 };
 dialog(t3('Impostazioni','Settings','Настройки'),[query,nav,sheet],true);choose(section>=0&&section<panels.length?section:0);
 send('get_settings')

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
     novaOutfit,
     quick:quick.slice(0,MAX_QUICK).map(v=>{
       const entry=[String(v[0]||''),String(v[1]||''),typeof v[2]==='string'?v[2]:''];
       const ic=validQuickIcon(v[3]);
       if(ic)entry.push(ic);
       return entry
     }),
     domainZooms:sanitizeDomainZooms(domainZooms),
     preferences:{
       tone,zoom,colorMode,monoFavicons,customAccent,ambientTint,oledBlack,bgMode,bgGradient,customBgPreset,customBgDim,homePos,homeScale,homeScaleAuto,showHomeSearch,homeText,clockFont,
       fpsMode,discardMins,sleepMins,sleepExceptions:[...sleepExceptions],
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
   if(file.size>5*1024*1024){
     notify(t3('File JSON troppo grande (max 5 MB)','JSON file too large (max 5 MB)','Файл JSON слишком большой (макс. 5 МБ)'));
     return
   }
   try{
     const data=JSON.parse(await file.text());
     if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('invalid');
     const hasKnownKey=['marks','shield','novaOutfit','lunaOutfit','quick','domainZooms','preferences'].some(k=>Object.hasOwn(data,k));
     if(data.app!=='KASE'&&!hasKnownKey)throw new Error('invalid');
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
     if(data.shield&&typeof data.shield==='object'&&!Array.isArray(data.shield)){
       const sh={};
       if(typeof data.shield.level==='number'&&Number.isFinite(data.shield.level))sh.level=Math.max(0,Math.min(2,Math.round(data.shield.level)));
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
     if(typeof data.novaOutfit==='string'&&Object.hasOwn(NOVA_OUTFITS,data.novaOutfit)){
       applyNovaOutfit(data.novaOutfit)
     }
     if(Array.isArray(data.quick)){
       const nextQuick=[];
       for(const v of data.quick){
         if(!Array.isArray(v)||typeof v[0]!=='string')continue;
         const name=v[0].trim().slice(0,28);
         const u=safeURL(v[1]||'');
         if(!name||!u||nextQuick.some(x=>x[1]===u))continue;
         const key=typeof v[2]==='string'&&/^[a-z0-9_-]{0,24}$/.test(v[2])?v[2]:'';
         const entry=[name,u,key];
         const ic=validQuickIcon(v[3]);
         if(ic)entry.push(ic);
         nextQuick.push(entry);
         if(nextQuick.length>=MAX_QUICK)break
       }
       if(nextQuick.length||data.quick.length===0){quick=nextQuick;save('quick',quick)}
     }
     if(Object.hasOwn(data,'domainZooms')&&data.domainZooms&&typeof data.domainZooms==='object'&&!Array.isArray(data.domainZooms)){
       if(!volatileHistory){domainZooms=sanitizeDomainZooms(data.domainZooms);save('domainZooms',domainZooms)}
     }
     const p=data.preferences;
     if(p&&typeof p==='object'&&!Array.isArray(p)){
       const isNumVal=v=>v!==null&&v!==undefined&&v!==''&&typeof v!=='boolean'&&Number.isFinite(Number(v));
       if(Object.hasOwn(p,'customBgDim')&&isNumVal(p.customBgDim)){customBgDim=validCustomBgDim(p.customBgDim);save('customBgDim',customBgDim);applyCustomBgDim()}
       if(Object.hasOwn(p,'showHomeSearch')&&typeof p.showHomeSearch==='boolean'){showHomeSearch=p.showHomeSearch;save('showHomeSearch',showHomeSearch)}
       if(Object.hasOwn(p,'homeScale')&&isNumVal(p.homeScale)){homeScale=validHomeScale(p.homeScale);save('homeScale',homeScale)}
       if(Object.hasOwn(p,'homeScaleAuto')&&typeof p.homeScaleAuto==='boolean'){homeScaleAuto=p.homeScaleAuto;save('homeScaleAuto',homeScaleAuto)}
       if(Object.hasOwn(p,'homeText')&&p.homeText&&typeof p.homeText==='object'&&!Array.isArray(p.homeText)){homeText=validHomeText(p.homeText);save('homeText',homeText);applyHomeText()}
       if(Object.hasOwn(p,'tone')&&['moon','ice','iris','rose'].includes(p.tone)){tone=p.tone;save('tone',tone)}
       if(Object.hasOwn(p,'zoom')&&['normal','large','close'].includes(p.zoom)){zoom=p.zoom;save('zoom',zoom)}
       if(Object.hasOwn(p,'colorMode')&&typeof p.colorMode==='boolean'){colorMode=p.colorMode;save('colorMode',colorMode)}
       if(Object.hasOwn(p,'monoFavicons')&&typeof p.monoFavicons==='boolean'){monoFavicons=p.monoFavicons;save('monoFavicons',monoFavicons)}
       if(Object.hasOwn(p,'customAccent')&&typeof p.customAccent==='string'){
         customAccent=(p.customAccent===''||HEX_RE.test(p.customAccent))?p.customAccent.toLowerCase():'';
         save('customAccent',customAccent)
       }
       if(Object.hasOwn(p,'ambientTint')&&typeof p.ambientTint==='boolean'){ambientTint=p.ambientTint;save('ambientTint',ambientTint)}
       if(Object.hasOwn(p,'oledBlack')&&typeof p.oledBlack==='boolean'){oledBlack=p.oledBlack;save('oledBlack',oledBlack);send('config-oled',oledBlack)}
       if(Object.hasOwn(p,'bgMode')&&['avatar','luna','custom','color'].includes(p.bgMode)){bgMode=p.bgMode==='luna'?'avatar':p.bgMode;save('bgMode',bgMode)}
       if(Object.hasOwn(p,'activeAvatar')&&Object.hasOwn(KASE_AVATARS,p.activeAvatar)){activeAvatar=p.activeAvatar;HOME_CHARACTER_CONFIG.activeAvatar=activeAvatar;save('activeAvatar',activeAvatar)}
       if(Object.hasOwn(p,'bgGradient')&&p.bgGradient&&typeof p.bgGradient==='object'&&!Array.isArray(p.bgGradient)){
         bgGradient=validBgGradient(p.bgGradient);save('bgGradient',bgGradient)
       }
       if(Object.hasOwn(p,'customBgPreset')){
         customBgPreset=validCustomBgPreset(p.customBgPreset);save('customBgPreset',customBgPreset)
       }
       if(bgGradient.preset==='saved'&&!customBgPreset){bgGradient={...bgGradient,preset:'custom'};save('bgGradient',bgGradient)}
       if(Object.hasOwn(p,'homePos')){
         if(p.homePos==='bottom'){homePos='right';save('homePos',homePos)}
         else if(['right','left','center'].includes(p.homePos)){homePos=p.homePos;save('homePos',homePos)}
       }
       if(Object.hasOwn(p,'discardMins')&&typeof p.discardMins==='number'&&[0,5,10,30].includes(p.discardMins)){discardMins=p.discardMins;save('discardMins',discardMins);send('config-discard',discardMins)}
       let hasSleep=false;
       if(Object.hasOwn(p,'sleepMins')&&typeof p.sleepMins==='number'&&[0,1,5,15].includes(p.sleepMins)){sleepMins=p.sleepMins;save('sleepMins',sleepMins);hasSleep=true}
       if(Object.hasOwn(p,'sleepExceptions')&&Array.isArray(p.sleepExceptions)){sleepExceptions=[...new Set(p.sleepExceptions.map(normDomainClient).filter(Boolean))].sort();save('sleepExceptions',sleepExceptions);hasSleep=true}
       if(hasSleep)send('config-sleep',sleepMins,sleepExceptions);
       if(Object.hasOwn(p,'tabMode')&&['shrink','scroll'].includes(p.tabMode)){tabMode=p.tabMode;save('tabMode',tabMode);applyTabMode()}
       if(Object.hasOwn(p,'engine')&&typeof p.engine==='string'){const pe=p.engine==='\u042f\u043d\u0434\u0435\u043a\u0441'?'Yandex':p.engine;if(Object.hasOwn(engines,pe)){engine=pe;save('engine',engine);engineState()}}
       if(Object.hasOwn(p,'onlyHTTPS')&&typeof p.onlyHTTPS==='boolean'){onlyHTTPS=p.onlyHTTPS;save('onlyHTTPS',onlyHTTPS);send(onlyHTTPS?'https-on':'https-off')}
       if(Object.hasOwn(p,'effects')&&typeof p.effects==='boolean'){effects=p.effects;save('effects',effects)}
       if(Object.hasOwn(p,'speed')&&['slow','normal','fast'].includes(p.speed)){speed=p.speed;save('speed',speed)}
       if(Object.hasOwn(p,'fpsMode')&&typeof p.fpsMode==='string'&&FPS_STEPS.includes(p.fpsMode.toLowerCase())){setFpsMode(p.fpsMode.toLowerCase(),true)}
       if(Object.hasOwn(p,'hairOn')&&typeof p.hairOn==='boolean'){hairOn=p.hairOn;save('hairOn',hairOn)}
       if(Object.hasOwn(p,'blink')&&typeof p.blink==='boolean'){blink=p.blink;save('blink',blink)}
       if(Object.hasOwn(p,'shower')&&typeof p.shower==='boolean'){shower=p.shower;save('shower',shower)}
       if(Object.hasOwn(p,'wind')&&['0.55','1','1.35'].includes(String(p.wind))){power=String(p.wind);save('wind',power)}
       if(Object.hasOwn(p,'showClock')&&typeof p.showClock==='boolean'){showClock=p.showClock;save('clock',showClock);clock()}
       if(Object.hasOwn(p,'clockFont')&&HOME_FONT_IDS.includes(p.clockFont)){clockFont=p.clockFont;save('clockFont',clockFont)}
       if(Object.hasOwn(p,'corner')&&['tr','tl','br','bl'].includes(p.corner)){corner=p.corner;save('corner',corner)}
       if(Object.hasOwn(p,'searchSize')&&['small','normal','large'].includes(p.searchSize)){searchSize=p.searchSize;save('searchSize',searchSize)}
       const sm=Object.hasOwn(p,'startupMode')?p.startupMode:(Object.hasOwn(p,'restoreMode')?p.restoreMode:undefined);
       if(['restore_and_new_tab','restore_session','new_tab'].includes(sm)){
         startupMode=sm;save('startupMode',startupMode);
         restoreOn=startupMode!=='new_tab';save('restoreOn',restoreOn);
         lastSaved='';if(restoreOn)snapshot();else save('lastSession',null)
       }
       if(Object.hasOwn(p,'language')&&['it','en','ru'].includes(p.language)&&p.language!==language)changeLanguage(p.language)
     }
     appearance();applyHome();updateMotion();render();renderQuick();
     if(modal.open&&$('section0'))settings(activeSettingsSection);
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
 if(modal.open&&$('fileList')){dismissPanel();return}
 hideFloat();
 for(const wid of lastDlAttentionIds)seenDlWarnIds.add(wid);
 syncDownloadWarnBadge(false);
 transferBatch=[];transferScope=temporary(current)?current.id:0;
 const list=el('div');list.id='fileList';
 const info=el('p',tr(transferScope?'Only in this tab':'This browser session'),'fine');
 const error=el('p','','fileError');error.id='fileError';error.hidden=true;
 const anchor=(!$('downloads').hidden?$('downloads'):$('settings')).getBoundingClientRect();
 const popW=Math.min(352,Math.max(240,window.innerWidth-24));
 const x=Math.max(12,Math.min(Math.round(anchor.right-popW),window.innerWidth-popW-12));
 const y=Math.max(56,Math.min(Math.round(anchor.bottom+8),window.innerHeight-200));
 modal.style.setProperty('--site-x',x+'px');
 modal.style.setProperty('--site-y',y+'px');
 const dlFooter=el('div','','dlPopFooter');
 const histLink=button('',showDownloadsPage,'dlPopHistoryLink');
 histLink.id='openDlHistoryBtn';
 histLink.append(icon('recent'),el('span',t3('Cronologia download','Download history','История загрузок')));
 dlFooter.append(histLink);
 dialog(tr('Downloads'),[info,error,list,dlFooter],false,null,'site');
 list.append(el('p',tr('Reading…'),'emptyFiles'));requestTransfers()
}
$('downloads').onclick=downloads;
if($('extensionsBtn'))$('extensionsBtn').onclick=extensionsPanel;
function bytes(v){
 const k=Math.min(3,Math.floor(Math.log2(Math.max(1,v))/10));
 return (v/1024**k).toLocaleString(locale(),{maximumFractionDigits:1})+' '+(language==='ru'?['Б','КБ','МБ','ГБ']:['B','KB','MB','GB'])[k]
}
const dlSpeedMap=new Map();
function formatDownloadEta(secs){
 const s=Math.max(1,Math.round(secs));
 if(s<60)return t3(s+' s rimasti',s+'s left','осталось '+s+' с');
 if(s<3600){
   const m=Math.ceil(s/60);
   return t3(m+' min rimasti',m+'m left','осталось '+m+' мин')
 }
 const h=Math.floor(s/3600),m=Math.round((s%3600)/60);
 return t3(h+' h '+(m?m+' min ':'')+'rimasti',h+'h '+(m?m+'m ':'')+'left','осталось '+h+' ч')
}
function sampleDownloadSpeed(id,got,now=Date.now()){
 let rec=dlSpeedMap.get(id);
 if(!rec){
   rec={samples:[{t:now,got}],lastChangeAt:now,lastGot:got};
   dlSpeedMap.set(id,rec);
   return {speed:0,stalledMs:0}
 }
 if(got!==rec.lastGot){rec.lastGot=got;rec.lastChangeAt=now}
 rec.samples.push({t:now,got});
 const cutoff=now-3000;
 while(rec.samples.length>2&&rec.samples[1].t<cutoff)rec.samples.shift();
 const oldest=rec.samples[0],newest=rec.samples[rec.samples.length-1];
 const dt=(newest.t-oldest.t)/1000;
 const dg=newest.got-oldest.got;
 const speed=(dt>=0.4&&dg>0)?(dg/dt):0;
 return {speed,stalledMs:now-rec.lastChangeAt}
}
function paintFiles(){
 const list=$('fileList');if(!list||!modal.open)return;
 const records=transferBatch.sort((a,b)=>b[0]-a[0]);transferBatch=[];
 const seen=new Set();
 const activeIds=new Set();
 const now=Date.now();
 list.querySelector('.emptyFiles')?.remove();
 if(!records.length)list.append(el('p',tr('No downloads yet'),'emptyFiles'));
 for(const [id,state,got,total,view,name,reason,canRetry,isSecBlock] of records){
    const key='file-'+id;seen.add(key);
    if(state===0)activeIds.add(id);else dlSpeedMap.delete(id);
    let row=$(key);
    if(!row){
       row=el('article','','fileRow');row.id=key;
       row.append(el('strong'),el('small'),el('progress'),el('div','','fileActions'));
       list.append(row)
    }
    const [title,detail,bar,buttons]=row.children;
    title.textContent=name;title.title=name;
    const percent=total>0?Math.min(100,Math.floor(100*got/total)):0;
    const reasonText=typeof reason==='string'?reason.trim():'';
    if(state===1){
      detail.textContent=tr('Complete')+' · '+bytes(got)
    }else if(state===2){
      detail.textContent=tr('Stopped')+(reasonText?' · '+reasonText:'')
    }else if(total>0&&got>=total){
      detail.textContent=t3('Finalizzazione...','Finalizing...','Завершение...')
    }else{
      const {speed,stalledMs}=sampleDownloadSpeed(id,got,now);
      if(stalledMs>=10000){
        detail.textContent=(total>0?percent+'% · ':(got>0?bytes(got)+' · ':''))+t3('In attesa...','Waiting...','Ожидание...')
      }else if(total>0&&speed>0){
        const remSecs=(total-got)/speed;
        detail.textContent=bytes(got)+' / '+bytes(total)+' · '+percent+'% · '+formatDownloadEta(remSecs)
      }else if(total>0){
        detail.textContent=bytes(got)+' / '+bytes(total)+' · '+percent+'%'
      }else{
        detail.textContent=got>0?bytes(got):t3('In attesa...','Waiting...','Ожидание...')
      }
    }
    bar.hidden=state!==0;bar.max=100;
    if(state===0&&total>0&&got>=total)bar.removeAttribute('value');
    else if(total>0)bar.value=percent;
    else bar.removeAttribute('value');
    const stateKey=String(state)+'|'+String(view)+'|'+String(canRetry||0)+'|'+String(isSecBlock||0)+'|'+reasonText;
    if(row.dataset.state!==stateKey){
      row.dataset.state=stateKey;buttons.replaceChildren();
      function action(label,fn,iconKey=''){
         const b=button('',fn,'action');
         if(iconKey)b.append(icon(iconKey));
         b.append(el('span',label));
         buttons.append(b)
      }
      if(state===0)action(tr('Cancel action'),()=>{ $('fileError').hidden=true;send('downloads',transferScope,3,id);requestTransfers() });
      if(state===1){
         if(view)action(tr('Open'),()=>{ $('fileError').hidden=true;send('downloads',transferScope,1,id) });
         action(t3('Mostra nella cartella','Show in folder','Показать в папке'),()=>{ $('fileError').hidden=true;send('open_download_in_folder',id,transferScope) },'folder')
      }
      if(state===2&&canRetry){
         const lbl=isSecBlock
           ?t3('Scarica comunque','Download anyway','Скачать всё равно')
           :t3('Riprova','Retry','Повторить');
         action(lbl,()=>{
           $('fileError').hidden=true;
           seenDlWarnIds.add(id);
           lastDlAttentionIds=lastDlAttentionIds.filter(x=>x!==id);
           syncDownloadWarnBadge(false);
           send('retry_download',id,transferScope)
         },'download')
      }
    }
 }
 for(const k of [...dlSpeedMap.keys()])if(!activeIds.has(k))dlSpeedMap.delete(k);
 for(const r of list.querySelectorAll('article'))if(!seen.has(r.id))r.remove();
 clearTimeout(transferTimer);
 if(records.some(r=>r[1]===0)&&!winOccluded&&!document.hidden&&winFocused)transferTimer=setTimeout(requestTransfers,500)
}

function menu(){
 if(modal.open&&modal.classList.contains('panel-popover')){dismissPanel();return}
 const sep=()=>el('div','','menuSep');
 const rows=[
  item('plus',tr('New regular tab'),()=>{modal.close();goHome(true)},'Ctrl+T'),
  item('mask',tr('Incognito'),()=>key('private'),'Ctrl+Shift+N')
 ];
 if(closed.length)rows.push(item('reopen',tr('Reopen tab'),reopen,'Ctrl+Shift+T'));
 const bakMenu=getSessionBackup();
 if(bakMenu)rows.push(item('restore',t3('Ripristina sessione','Restore session','Восстановить сеанс'),()=>{modal.close();restoreLastSessionBackup()},String(bakMenu.items.length)));
 rows.push(
  sep(),
  item('command',tr('Quick commands'),()=>commands(false),'Ctrl+K'),
  item('bookmark',tr('Bookmarks'),favorites,'Ctrl+Shift+O'),
  item('recent',tr('History'),historyPanel,'Ctrl+H'),
  item('book',tr('Read later'),readLater,readQueue.length||''),
  item('folder',tr('Tab groups'),tabSets,sessions.length||''),
  sep(),
  item('download',t3('Cronologia download','Download history','История загрузок'),showDownloadsPage),
  item('puzzle',t3('Estensioni','Extensions','Расширения'),extensionsPanel),
  item('note',tr('Notes'),notes),
  sep(),
  item('gear',t3('Impostazioni','Settings','Настройки'),()=>settings(0))
 );
 dialog(tr('Menu'),rows,true)
}
function requestHTTPS(url){
 const a=[el('p',tr('HTTPS-only mode blocked navigation to an HTTP page.'))];
 if(url)a.push(button(tr('Try HTTPS'),()=>navigate(url.replace(/^http:/,'https:')),'action primary'));
 a.push(button(tr('Privacy settings'),()=>settings(4)));
 openPanel(tr('Navigation blocked'),...a)
}
function privacy(){settings(4)}
function toggleMute(t){
 if(!t||t.audioSupported===false)return;
 if(t.url){
  t.muted=!t.muted;
  send('mute',t.id,t.muted?1:0);
  renderTabs()
 }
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
 openPanel(tr('Close tabs?'),el('p',tr('Tabs to close ')+count+tr('. Pinned tabs will remain open.')),
 button(tr('Close (')+count+')',()=>{modal.close();for(const t of stable.filter(t=>t!==current))closeTab(t);if(stable.includes(current))closeTab(current)},'action primary'),button(tr('Cancel'),()=>modal.close()))
}
function tabTools(t){
 if(isHome(t))return;
 const controls=el('div','','zoomBar'),z=button(t.zoom+'%',()=>send('zoom',t.id,100),'');
 z.id='zoomValue';z.dataset.tab=t.id;z.title=tr('Reset zoom');
 const minus=button('',()=>send('zoom',t.id,Math.max(50,Math.round((t.zoom-10)/10)*10)),''),plus=button('',()=>send('zoom',t.id,Math.min(200,Math.round((t.zoom+10)/10)*10)),'');
 plus.title=tr('Zoom in');minus.title=tr('Zoom out');minus.append(icon('minus'));plus.append(icon('plus'));
 controls.append(el('span',tr('Zoom')),minus,z,plus);
 const rows=[el('p',t.title,'cut')];
 if(t.url)rows.push(controls);
 if(!isHome(t)&&tabs.includes(t))rows.push(item('pin',t.pinned?tr('Unpin'):tr('Pin'),()=>pin(t)));
 rows.push(item('copy',tr('Duplicate'),()=>duplicate(t)));
 if(t.url){
   if(t.audioSupported!==false)rows.push(item(t.muted?'sound':'mute',t.muted?tr('Unmute'):tr('Mute'),()=>{toggleMute(t);modal.close()},t===current?'Ctrl+M':''));
   if(!temporary(t))rows.push(item('book',isQueued(t)?tr('Remove from reading list'):tr('Read later'),()=>{toggleReading(t);modal.close()}));
   if(!t.discarded)rows.push(item('pause',t3('Scarica dalla memoria','Unload tab','Выгрузить из памяти'),()=>{modal.close();send('discard',t.id)}))
 }
 const right=tabs.slice(tabs.indexOf(t)+1).filter(u=>!u.pinned),other=tabs.filter(u=>u!==t&&!u.pinned);
 if(right.length)rows.push(item('next',tr('Close tabs to the right'),()=>closeSeveral(right),String(right.length)));
 if(other.length)rows.push(item('layers',tr('Close other tabs'),()=>closeSeveral(other),String(other.length)));
 if(!t.pinned)rows.push(item('x',tr('Close tab'),()=>{modal.close();closeTab(t)},t===current?'Ctrl+W':''));
 dialog(tr('Tab'),rows)
}
function isQueued(t){return readQueue.some(v=>v.url===t.url)}
function toggleReading(t){
 if(!safeURL(t.url)||temporary(t))return;
 if(isQueued(t))readQueue=readQueue.filter(v=>v.url!==t.url);
 else readQueue.unshift({title:t.title,url:t.url,done:false});
 save('readList',readQueue)
}
function readLater(){
 const rows=[],list=el('div','','list'),field=el('input');field.type='text';field.placeholder=tr('Find an article or site');
 if(current.url&&!temporary(current))rows.push(item('book',isQueued(current)?tr('Remove current page'):tr('Add current page'),()=>{toggleReading(current);readLater()}));
 rows.push(field,list);
 function refresh(){
    list.replaceChildren();const q=field.value.trim().toLowerCase();
    const found=readQueue.filter(v=>(v.title+' '+v.url).toLowerCase().includes(q));
    for(const done of [false,true]){
       const entries=found.filter(v=>v.done===done);if(!entries.length)continue;
       list.append(el('h3',done?tr('Read'):tr('Unread')));
       for(const entry of entries){
          const line=row(entry.title,()=>navigate(entry.url),()=>{readQueue.splice(readQueue.indexOf(entry),1);save('readList',readQueue);readLater()},hostname(entry.url),'book');
          line.firstChild.onmousedown=e=>{if(e.button===1)e.preventDefault()};
          line.firstChild.onauxclick=e=>{if(e.button===1){e.preventDefault();openInBackground(entry.url)}};
          const mark=button('',()=>{entry.done=!entry.done;save('readList',readQueue);refresh()},'readFlag');
          mark.title=done?tr('Mark as unread'):tr('Mark as read');mark.append(icon(done?'check':'square'));line.prepend(mark);list.append(line)
       }
    }
    if(!found.length)list.append(el('p',q?tr('No matches.'):tr('Open a site and press Ctrl+Shift+B to save it for later.')))
 }
 field.oninput=refresh;refresh();dialog(tr('Read later'),rows,true)
}
function eligible(){return tabs.filter(v=>safeURL(v.url)&&!temporary(v)&&!v.issue)}
function tabSets(){
 const count=eligible().length;
 const rows=[el('p',tr('Save open pages under one name. Temporary and incognito tabs are excluded.'))];
 const create=item('plus',tr('Save open pages'),saveTabs,String(count));
 create.disabled=!count;rows.push(create);
 if(sessions.length)rows.push(el('h3',tr('On this device')));
 sessions.forEach((g,i)=>rows.push(row(g.name,()=>viewSet(g),()=>{openPanel(tr('Delete group?'),el('p',g.name,'cut'),button(tr('Remove'),()=>{sessions.splice(i,1);save('tabSets',sessions);tabSets()},'action primary'),button(tr('Cancel'),tabSets))},tr('Pages in group ')+g.entries.length,'folder')));
 dialog(tr('Tab groups'),rows,true)
}
function saveTabs(){
 const entries=eligible().map(t=>({title:t.title,url:t.url}));
 if(!entries.length){tabSets();return}
 const form=el('form'),n=el('input');n.type='text';n.placeholder=tr('Group name');n.maxLength=50;n.required=true;
 form.append(n,el('p',tr('Addresses to save ')+entries.length+tr('. Pages will reload when opened.')),el('button',tr('Save'),'action primary'));
 form.onsubmit=e=>{e.preventDefault();if(!n.value.trim())return;sessions.unshift({name:n.value.trim(),entries});save('tabSets',sessions);tabSets()};
 dialog(tr('New group'),[form],false,tabSets);n.focus()
}
function viewSet(g){
 const canOpen=tabs.length+g.entries.length<=100;
 const blocked=onlyHTTPS&&g.entries.some(e=>e.url.startsWith('http:'));
 const all=button(tr('Open all (')+g.entries.length+')',()=>{
    for(const v of g.entries)if(add(!!current.privateTab))navigate(v.url)
 },'action primary');all.disabled=!canOpen||blocked;
 const nodes=[el('p',g.name,'cut'),all];
 if(all.disabled)nodes.push(el('p',blocked?tr('This group contains HTTP pages. Open the others one at a time.'):tr('Not enough free tabs. Open pages one at a time.')));
 for(const v of g.entries)nodes.push(row(v.title,()=>{if(add(!!current.privateTab))navigate(v.url)},null,hostname(v.url)));
 dialog(tr('Tab group'),nodes,true,tabSets)
}
function makeSiteGlyph(url,title='',tabObj=null){
 const host=url?normalizeHostKey(hostname(url)):'';
 if(!host)return icon('spark');
 if(isExtURL(url))return icon('puzzle');
 const privTab=!!(tabObj&&temporary(tabObj));
 const tabFav=tabObj?.favicon||'';
 const tabFavHost=tabObj?.faviconHost||'';
 const chain=faviconCandidateChain(host,privTab,tabFav,tabFavHost);
 if(chain.length){
   const im=document.createElement('img');
   im.className='cmdFav';im.alt='';im.decoding='async';
   loadFaviconChain(im,chain,()=>im.replaceWith(neutralTabIcon()));
   return im
 }
 return neutralTabIcon()
}
function commands(tabsOnly=false){
 const onlyTabs=tabsOnly===true;
 if(modal.open&&$('cmdInput')&&$('cmdInput').dataset.tabsOnly===String(onlyTabs)){dismissPanel();return}
 hideFloat();
 const f=el('input'),list=el('div','','list');
 f.id='cmdInput';f.dataset.tabsOnly=String(onlyTabs);
 list.id='cmdList';
 f.type='text';f.placeholder=onlyTabs?t3('Cerca tra le schede aperte…','Search open tabs…','Поиск по открытым вкладкам…'):t3('Cerca schede, preferiti, cronologia o comandi…','Search tabs, bookmarks, history or commands…','Поиск вкладок, закладок, истории и команд…');

 const primaryCmds=[
  {kind:'cmd',icon:'plus',name:current.privateTab?tr('Another incognito tab'):tr('New tab'),fn:()=>{modal.close();key('new')},tip:'Ctrl+T',url:''},
  {kind:'cmd',icon:'mask',name:tr('Incognito'),fn:()=>{modal.close();key('private')},tip:'Ctrl+Shift+N',url:''},
  {kind:'cmd',icon:'download',name:tr('Downloads'),fn:downloads,tip:'Ctrl+J',url:''},
  {kind:'cmd',icon:'tune',name:t3('Impostazioni','Settings','Настройки'),fn:()=>settings(0),tip:'',url:''},
  {kind:'cmd',icon:'spark',name:t3('Controlla aggiornamenti','Check for updates','Проверить обновления'),fn:showUpdates,tip:appVersion,url:'kase://updates'},
  {kind:'cmd',icon:'recent',name:tr('History'),fn:historyPanel,tip:'Ctrl+H',url:''}
 ];
 const extraCmds=[
  {kind:'cmd',icon:'download',name:t3('Cronologia download','Download history','История загрузок'),fn:showDownloadsPage,tip:'kase://downloads',url:'kase://downloads'},
  {kind:'cmd',icon:'shield',name:'KASE Shield',fn:shieldPanel,tip:'',url:''},
  {kind:'cmd',icon:'spark',name:t3('Personaggio: Nova','Character: Nova','Персонаж: Nova'),fn:()=>{selectCharacterPreset('nova');modal.close();notify('Nova')},tip:'Avatar',url:''},
  {kind:'cmd',icon:'spark',name:t3('Personaggio: Centro Minimal OLED','Character: Center Minimal OLED','Персонаж: Центр OLED'),fn:()=>{selectCharacterPreset('minimal');modal.close();notify('Minimal OLED')},tip:'Avatar',url:''},
  {kind:'cmd',icon:'layers',name:tr('All tabs'),fn:()=>commands(true),tip:'Ctrl+Shift+A',url:''},
  {kind:'cmd',icon:'folder',name:tr('Tab groups'),fn:tabSets,tip:'',url:''},
  {kind:'cmd',icon:'book',name:tr('Read later'),fn:readLater,tip:'Ctrl+Shift+B',url:''},
  {kind:'cmd',icon:'bookmark',name:tr('Bookmarks'),fn:favorites,tip:'Ctrl+Shift+O',url:''},
  {kind:'cmd',icon:'lock',name:tr('Privacy'),fn:()=>settings(4),tip:'',url:''},
  {kind:'cmd',icon:'note',name:tr('Notes'),fn:notes,tip:'',url:''},
  {kind:'cmd',icon:'search',name:tr('Search shortcuts'),fn:searchTips,tip:'',url:''}
 ];
 const bakCmd=getSessionBackup();
 if(bakCmd)extraCmds.unshift({kind:'cmd',icon:'reopen',name:t3('Ripristina ultima sessione','Restore last session','Восстановить последний сеанс'),fn:()=>{modal.close();restoreLastSessionBackup()},tip:String(bakCmd.items.length),url:''});
 if(closed.length)extraCmds.unshift({kind:'cmd',icon:'reopen',name:tr('Reopen tab'),fn:()=>{modal.close();reopen()},tip:'Ctrl+Shift+T',url:''});
 if(!isHome(current)&&tabs.includes(current))extraCmds.unshift({kind:'cmd',icon:'copy',name:tr('Duplicate tab'),fn:()=>{modal.close();duplicate(current)},tip:'',url:''});
 if(!isHome(current)&&tabs.includes(current))extraCmds.unshift({kind:'cmd',icon:'pin',name:current.pinned?tr('Unpin tab'):tr('Pin tab'),fn:()=>pin(current),tip:'',url:''});
 if(current.url)extraCmds.unshift({kind:'cmd',icon:'mute',name:current.muted?tr('Unmute'):tr('Mute'),fn:()=>{toggleMute(current);modal.close()},tip:'Ctrl+M',url:''});

 const tabChoices=tabs.map((t,i)=>({
  kind:'tab',tab:t,name:t.title||hostname(t.url)||'KASE',
  fn:()=>{modal.close();current=t;showTab()},
  tip:i<8?'Ctrl+'+(i+1):t3('Scheda','Tab','Вкладка'),
  url:t.url||''
 }));
 const siteChoices=[];
 if(!onlyTabs){
  const seenUrls=new Set();
  for(const m of marks.slice(0,80)){
    if(!m?.url||seenUrls.has(m.url))continue;
    seenUrls.add(m.url);
    siteChoices.push({kind:'site',name:m.title||hostname(m.url),fn:()=>{modal.close();if(add(!!current.privateTab))navigate(m.url)},tip:t3('Preferito','Bookmark','Закладка'),url:m.url})
  }
  for(const v of visits.slice(0,80)){
    if(!v?.url||seenUrls.has(v.url))continue;
    seenUrls.add(v.url);
    siteChoices.push({kind:'site',name:v.title||hostname(v.url),fn:()=>{modal.close();if(add(!!current.privateTab))navigate(v.url)},tip:t3('Cronologia','History','История'),url:v.url})
  }
 }
 const allSearchChoices=onlyTabs?tabChoices:[...primaryCmds,...extraCmds,...tabChoices,...siteChoices];

 function buildRow(entry){
   const b=button('',entry.fn,'action item');
   b.dataset.cmdKind=entry.kind;
   const glyph=entry.kind==='cmd'
     ?icon(entry.icon)
     :makeSiteGlyph(entry.url,entry.name,entry.tab||null);
   b.append(glyph,el('span',entry.name));
   if(entry.tip)b.append(el('small',entry.tip));
   return b
 }

 let selected=0;
 function mark(){
   const buttons=[...list.children].filter(n=>n.tagName==='BUTTON');
   buttons.forEach((b,i)=>b.classList.toggle('highlight',i===selected));buttons[selected]?.scrollIntoView({block:'nearest'})
 }
 function refresh(){
   const q=f.value.toLowerCase().trim();selected=0;list.replaceChildren();
   if(!q&&!onlyTabs){
     list.append(el('h4',t3('Comandi rapidi','Quick commands','Быстрые команды'),'cmdGroupTitle'));
     for(const c of primaryCmds)list.append(buildRow(c));
     if(tabChoices.length){
       list.append(el('h4',t3('Schede aperte','Open tabs','Открытые вкладки'),'cmdGroupTitle'));
       for(const t of tabChoices.slice(0,24))list.append(buildRow(t))
     }
     mark();return
   }
   let count=0;
   for(const entry of allSearchChoices){
     if(!q||(entry.name+' '+entry.tip+' '+entry.url).toLowerCase().includes(q)){
       list.append(buildRow(entry));
       if(++count>=40)break
     }
   }
   if(!list.children.length)list.append(el('p',tr('No matches.')));mark()
 }
 f.oninput=refresh;f.onkeydown=e=>{
   const buttons=[...list.children].filter(n=>n.tagName==='BUTTON');
   if(e.key==='Enter'){e.preventDefault();buttons[selected]?.click();return}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=buttons.length;if(n){selected=(selected+n+(e.key==='ArrowDown'?1:-1))%n;mark()}}
 };
 dialog(onlyTabs?t3('Schede','Tabs','Вкладки')+' · Ctrl+Shift+A':t3('Comandi rapidi','Command Palette','Команды')+' · Ctrl+K',[f,list],false,null,'palette');refresh();f.focus()
}
function searchTips(){
 const rows=[el('p',tr('Type a shortcut and your search in the address bar or on the home page to search a specific site.'))];
 for(const [code,name]of [['!yt','YouTube'],['!gh','GitHub'],['!w',tr('Wikipedia')],['!g','Google'],['!r','Reddit'],['!mdn','MDN'],['!tr','Translate'],['!maps','Google Maps'],['!ddg','DuckDuckGo'],['!ya','Yandex']]){
    rows.push(item('search',name,()=>{dismissPanel();$('address').focus();$('address').value=code+' ';$('address').setSelectionRange(code.length+1,code.length+1)},code))
 }
 dialog(tr('Site search'),rows,false,commands)
}

function isYouTube(url){
 const host=hostname(url);
 return host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtu.be'
}
function connectionDialog(t){
 if(t.issue?.crashed){
    openPanel(tr('Tab stopped'),el('p',tr('The page process stopped. You can reopen ')+hostname(t.url)+tr('. Unsaved form data may be lost.')),
      button(tr('Reopen'),()=>navigate(t.url),'action primary'),button(tr('Go home'),home));
    return
 }
 const yt=isYouTube(t.url),reason=t.issue?.reason;
 const items=[];
 if(t.issue){
    const why=reason>=1&&reason<=5?tr('Certificate error. The page was not opened.'):reason===13?tr('Could not resolve the server address.'):reason===7?tr('The server timed out.'):reason===11?tr('Network connection interrupted.'):reason===18?tr('The proxy requested authentication.'):tr('The connection ended before the page loaded.');
    items.push(el('p',hostname(t.url)+' · WebView2 '+reason),el('p',why));
 }
 if(yt){
   items.push(el('p',t.compat?tr('This tab uses a separate profile. You can compare the result in a regular tab or another browser.'):tr('KASE can try YouTube over HTTPS via TCP in a separate tab without cookies from your main profile. Certificate checks stay enabled.')));
   const target=t.url;
   if(!(reason>=1&&reason<=5)){
     items.push(button(t.compat?tr('Open in regular tab'):tr('Retry via TCP'),()=>{
        const other=!t.compat;if(add(!!t.privateTab,false,other)){navigate(target)}
     },'action primary'));
   }
   items.push(button(tr('Open YouTube in your default browser'),()=>send('youtube-default')));
 }
 items.push(button(t.issue?tr('Try again'):tr('Reload page'),()=>navigate(t.url)));
 if(t.issue)items.push(button(tr('Show original error'),()=>modal.close()));
 openPanel(t.issue?tr('Site failed to open'):tr('YouTube connection'),...items)
}
$('netHelp').onclick=()=>connectionDialog(current);
function reopen(){
 const item=closed[0];if(!item)return;
 if(onlyHTTPS&&item.url.startsWith('http:')){requestHTTPS(item.url);return}
 if(add(!!current.privateTab)){closed.shift();saveClosedTabs();navigate(item.url)}
}
function key(cmd){
 if(clearing)return;
 if(modal.open&&$('privateNote')&&cmd!=='close'&&cmd!=='focus')return;
 if(/^[1-9]$/.test(cmd)){const t=cmd==='9'?tabs.at(-1):tabs[Number(cmd)-1];if(t){current=t;showTab()}return}
 switch(cmd){
 case 'private':if(add(true))focusAddressBar();break;
 case 'commands':commands();break;
 case 'mute':if(current.url)toggleMute(current);break;
 case 'reading':readLater();break;
 case 'regular':case 'new':goHome(true);break;
 case 'close':if(modal.open){if(!box.inert)dismissPanel()}else if(!isHome(current)){if(current.pinned)notify(t3('Scheda fissata: sbloccala prima di chiuderla','Pinned tab: unpin before closing','Вкладка закреплена: сначала открепите'));else closeTab(current)}break;
 case 'focus':focusAddressBar();break;
 case 'favorite':toggleMark();break;
 case 'list':favorites();break;
 case 'history':historyPanel();break;
 case 'downloads':downloads();break;
 case 'switch':commands(true);break;
 case 'reopen':reopen();break;
 case 'cycle':case 'prev':if(!tabs.length){goHome(false);break}if(isHome(current)){current=cmd==='cycle'?tabs[0]:tabs.at(-1);showTab();break}current=tabs[(tabs.indexOf(current)+(cmd==='cycle'?1:-1)+tabs.length)%tabs.length];showTab();break;
 case 'home':goHome(false);break;
 case 'copy-url':if(current&&!current.updates&&safeURL(current.url)){const cleanCopy=stripTrackingParamsClient(current.url);if(_wryIpc)send('copy-text',cleanCopy);else navigator.clipboard?.writeText(cleanCopy).catch(()=>{});notify(t3('Link pulito copiato','Clean link copied','Чистая ссылка скопирована'))}break;
 case 'reload':if(current.issue||current.lazy){navigate(current.url);break}if(current.url)send(cmd,current.id);break;
 case 'back':if(!isHome(current)&&current.url&&current.back)send('back',current.id);break;
 case 'next':case 'stop':if(!isHome(current)&&current.url)send(cmd,current.id);break;
 }
}

const DL_RING_C=2*Math.PI*9.5;
let dlDoneTimer=0,dlWarnPulseTimer=0;
const seenDlWarnIds=new Set();
let lastDlAttentionIds=[],lastDlSecurityBlocked=false;
function syncDownloadWarnBadge(triggerPulse=false){
 const dlBtn=$('downloads');
 if(!dlBtn)return;
 const badge=dlBtn.querySelector('.dlWarnBadge');
 const unseen=lastDlAttentionIds.filter(id=>!seenDlWarnIds.has(id));
 const hasWarn=unseen.length>0;
 dlBtn.classList.toggle('dl-warn',hasWarn);
 if(badge)badge.hidden=!hasWarn;
 if(!hasWarn){
   clearTimeout(dlWarnPulseTimer);dlWarnPulseTimer=0;
   dlBtn.classList.remove('dl-warn-pulse')
 }else if(triggerPulse){
   clearTimeout(dlWarnPulseTimer);
   dlBtn.classList.remove('dl-warn-pulse');
   void dlBtn.offsetWidth;
   dlBtn.classList.add('dl-warn-pulse');
   dlWarnPulseTimer=setTimeout(()=>{dlWarnPulseTimer=0;dlBtn.classList.remove('dl-warn-pulse')},1400)
 }
 if(!dlBtn.classList.contains('dl-active')&&!dlDoneTimer){
   dlBtn.title=hasWarn
     ?(lastDlSecurityBlocked
       ?t3('Download bloccato: clicca per «Scarica comunque»','Download blocked: click for “Download anyway”','Загрузка заблокирована: нажмите, чтобы «Скачать всё равно»')
       :t3('Download interrotto: clicca per «Riprova»','Download interrupted: click to “Retry”','Загрузка прервана: нажмите «Повторить»'))
     :tr('Downloads')+' (Ctrl+J)'
 }
}
function updateDownloadRing(state={}){
 const dlBtn=$('downloads');
 if(!dlBtn)return;
 dlBtn.hidden=false;
 if(Array.isArray(state.attentionIds)){
   const nextIds=state.attentionIds.map(x=>+x).filter(x=>Number.isFinite(x)&&x>0);
   const hasNew=nextIds.some(id=>!seenDlWarnIds.has(id)&&!lastDlAttentionIds.includes(id));
   if(modal.open&&$('fileList')){
     for(const id of nextIds)seenDlWarnIds.add(id)
   }
   lastDlAttentionIds=nextIds;
   lastDlSecurityBlocked=!!state.securityBlocked;
   syncDownloadWarnBadge(hasNew&&!(modal.open&&$('fileList')))
 }
 const arc=dlBtn.querySelector('.dlArc');
 const active=Number(state.active)||0;
 const indeterminate=!!state.indeterminate||(active>0&&Number(state.progress)<0);
 const completed=!!state.completed;
 if(active>0){
   clearTimeout(dlDoneTimer);dlDoneTimer=0;
   dlBtn.classList.remove('dl-done');
   dlBtn.classList.add('dl-active');
   if(indeterminate){
     dlBtn.classList.add('dl-indeterminate');
     if(arc)arc.style.removeProperty('stroke-dashoffset');
     dlBtn.title=tr('Downloads')+' ('+t3('in corso…','in progress…','загрузка…')+')'
   }else{
     dlBtn.classList.remove('dl-indeterminate');
     const p=Math.max(0,Math.min(1,Number(state.progress)||0));
     if(arc)arc.style.strokeDashoffset=(DL_RING_C*(1-p)).toFixed(2);
     dlBtn.title=tr('Downloads')+' ('+Math.round(p*100)+'%)'
   }
   return
 }
 dlBtn.classList.remove('dl-active','dl-indeterminate');
 if(completed){
   clearTimeout(dlDoneTimer);
   dlBtn.classList.add('dl-done');
   if(arc)arc.style.strokeDashoffset='0';
   dlBtn.title=tr('Downloads')+' · '+tr('Complete');
   dlDoneTimer=setTimeout(()=>{
     dlDoneTimer=0;
     dlBtn.classList.remove('dl-done');
     if(arc)arc.style.strokeDashoffset=DL_RING_C.toFixed(2);
     syncDownloadWarnBadge(false)
   },1500);
   return
 }
 if(!dlDoneTimer){
   dlBtn.classList.remove('dl-done');
   if(arc)arc.style.strokeDashoffset=DL_RING_C.toFixed(2);
   syncDownloadWarnBadge(false)
 }
}
window.updateDownloadRing=updateDownloadRing;

function handleKaseMessage(msg){
 if(!msg||typeof msg!=='object')return;
 const op=msg.op;
 if(op==='note-text'){noteReply('note-text\t'+String(msg.text||''));return}
 if(op==='settings-data'){
   if(typeof msg.downloadDir==='string')backendSettings.downloadDir=msg.downloadDir;
   if(typeof msg.defaultDownloadDir==='string')backendSettings.defaultDownloadDir=msg.defaultDownloadDir;
   if(typeof msg.askWhereToSave==='boolean')backendSettings.askWhereToSave=msg.askWhereToSave;
   if(typeof msg.autoUpdate==='boolean')backendSettings.autoUpdate=msg.autoUpdate;
   if(typeof msg.secureDns==='boolean')backendSettings.secureDns=msg.secureDns;
   if(typeof msg.oledBlack==='boolean')backendSettings.oledBlack=msg.oledBlack;
   if(typeof msg.stagedUpdateVersion==='string'&&msg.stagedUpdateVersion){
     handleUpdateInfo({status:'ready',version:msg.stagedUpdateVersion,current:appVersion})
   }
   if(msg.shield&&typeof msg.shield==='object'){shieldState=Object.assign(shieldState,msg.shield);updateShieldButton()}
   if(Array.isArray(msg.sitePermissions))syncBackendPermissionsList(msg.sitePermissions);
   syncDownloadSettingsUi();
   return
 }
 if(op==='download-folder-picked'){
   if(msg.ok&&typeof msg.path==='string'&&msg.path){
     backendSettings.downloadDir=msg.path;
     syncDownloadSettingsUi();
     notify(t3('Cartella download aggiornata','Download folder updated','Папка загрузок обновлена'))
   }
   return
 }
 if(op==='site-info'){
   const origin=String(msg.origin||'');
   if(origin){
     siteInfoCache.set(origin,msg);
     if(Array.isArray(msg.savedPermissions))syncBackendPermissionsList(msg.savedPermissions);
     if(openSitePopoverCtx&&openSitePopoverCtx.origin===origin&&modal.open&&modal.classList.contains('panel-site')){
       renderSitePopoverContent(msg)
     }
   }
   return
 }
 if(op==='site-permission-updated'){
   const origin=String(msg.origin||'');
   const perm=String(msg.permission||'');
   const st=String(msg.state||'ask');
   if(Array.isArray(msg.savedPermissions))syncBackendPermissionsList(msg.savedPermissions);
   if(origin){
     const cur=siteInfoCache.get(origin)||{origin,host:hostname(origin),isHttps:origin.startsWith('https://'),certBad:false};
     if(perm==='microphone')cur.mic=st;
     if(perm==='camera')cur.camera=st;
     siteInfoCache.set(origin,cur);
     if(openSitePopoverCtx&&openSitePopoverCtx.origin===origin&&modal.open&&modal.classList.contains('panel-site')){
       renderSitePopoverContent(cur)
     }
   }
   return
 }
 if(op==='site-permissions-reset'){
   const origin=String(msg.origin||'');
   if(Array.isArray(msg.savedPermissions))syncBackendPermissionsList(msg.savedPermissions);
   if(origin){
     const cur=siteInfoCache.get(origin);
     if(cur){cur.mic='ask';cur.camera='ask';siteInfoCache.set(origin,cur)}
     if(openSitePopoverCtx&&openSitePopoverCtx.origin===origin&&modal.open&&modal.classList.contains('panel-site')){
       renderSitePopoverContent(cur||{origin,host:openSitePopoverCtx.host,isHttps:origin.startsWith('https://'),certBad:false,mic:'ask',camera:'ask'})
     }
   }
   notify(t3('Autorizzazioni del sito reimpostate','Site permissions reset','Разрешения сайта сброшены'));
   return
 }
 if(op==='site-data-cleared'){
   notify(msg.ok
     ?t3('Cookie e dati del sito cancellati','Site cookies and data cleared','Cookie и данные сайта удалены')
     :t3('Impossibile cancellare i dati del sito','Could not clear site data','Не удалось очистить данные сайта'));
   return
 }
 if(op==='note-saved'){noteReply('note-saved');return}
 if(op==='note-error'){noteReply('note-error');return}
 if(op==='sound-error'){notify(tr('Open Windows Settings → System → Sound → Input'));return}
 if(op==='reset-ok'&&String(msg.req)===String(deviceRequest)){
   const r=pendingApply;pendingApply=null;
   if(r&&modal.open&&$('applyMedia')?.disabled&&current.id===r.id&&current.url===r.url&&!temporary(current)){
     modal.close();send('panel-close');send('reload',r.id)
   }
   return
 }
 if(op==='reset-error'&&String(msg.req)===String(deviceRequest)){pendingApply=null;notify(tr('Unable to apply permissions'));return}
 if(op==='default-status'){
   if(typeof msg.isDefaultBrowser==='boolean')isDefaultBrowser=msg.isDefaultBrowser;
   defaultResult(msg.state);return
 }
 if(op==='autostart-state'){
   login=!!msg.enabled;
   const c=$('loginToggle');
   if(c){c.checked=login;c.disabled=!bridge}
   if(msg.ok===false)notify(tr('Could not access Windows startup'));
   return
 }
 if(op==='open-external-url'){
   const u=String(msg.url||'').trim();
   if(u&&add(false))navigate(u);
   return
 }
 if(op==='tab-preview-ready'){
   const seq=+msg.seq||0;
   if(!modal.open||!current?.url||isCertIssue(current.issue)){clearTabBackdrop();finishPanelPrepare();send('panel-reveal',seq);return}
   const img=$('tabBackdrop');
   if(!img){finishPanelPrepare();send('panel-reveal',seq);return}
   let done=false;
   const commitReveal=()=>{
     if(done)return;done=true;
     if(!modal.open||!current?.url||isCertIssue(current.issue)){clearTabBackdrop();return}
     img.hidden=false;
     // Double-rAF garantisce che la bitmap decodificata di #tabBackdrop sia già sul compositor prima di nascondere tab.webview.
     requestAnimationFrame(()=>requestAnimationFrame(()=>{
       if(!modal.open)return;
       send('panel-reveal',seq);
       finishPanelPrepare()
     }))
   };
   const onLoaded=()=>{
     if(typeof img.decode==='function')img.decode().catch(()=>{}).finally(commitReveal);
     else commitReveal()
   };
   img.onload=onLoaded;
   img.onerror=()=>{
     if(done)return;done=true;img.hidden=true;
     requestAnimationFrame(()=>{send('panel-reveal',seq);finishPanelPrepare()})
   };
   img.src='tab-preview?t='+(seq||Date.now());
   return
 }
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
     if(typeof msg.config.oledBlack==='boolean'){
       if(read('oledBlack',null)===null){
         oledBlack=msg.config.oledBlack;
         save('oledBlack',oledBlack);
         appearance()
       }else if(oledBlack!==msg.config.oledBlack){
         send('config-oled',oledBlack)
       }
     }
   }
   if(msg.shield&&typeof msg.shield==='object'){
     shieldState=Object.assign(shieldState,msg.shield);
     updateShieldButton()
   }
   if(!volatileHistory&&bridge&&tabs.length===0&&msg.sessionFile&&typeof msg.sessionFile==='object'){
     const sf=msg.sessionFile;
     if(sf.backup&&Array.isArray(sf.backup.items)&&sf.backup.items.length>0&&!getSessionBackup()){
       try{localStorage.setItem(SESSION_BACKUP_KEY,JSON.stringify(sf.backup))}catch{}
     }
     const sfRestoreOnce=sf.restoreOnce===true;
     if(sfRestoreOnce||(restoreOn&&startupMode!=='new_tab')){
       const validList=obj=>Array.isArray(obj?.items)&&obj.items.some(v=>v&&typeof v.url==='string'&&!!safeURL(v.url));
       const source=validList(sf.lastSession)?sf.lastSession:(validList(sf.backup)?sf.backup:null);
       if(source){
         const seen=new Set();
         let selected=null;
         source.items.slice(0,100).forEach((v,i)=>{
           if(!v||typeof v.url!=='string')return;
           const url=safeURL(v.url);
           if(!url||seen.has(url))return;
           seen.add(url);
           const title=typeof v.title==='string'&&v.title?v.title.slice(0,256):hostname(url);
           const favHost=typeof v.favHost==='string'&&v.favHost?normalizeHostKey(v.favHost):effectiveBrandHost(hostname(url));
           const t={id:++id,url,title,pinned:!!v.pinned,privateTab:false,updates:false,lazy:true,muted:false,zoom:100,faviconHost:favHost};
           tabs.push(t);
           if(i===source.active)selected=t
         });
         if(selected)lastNormal=selected.id;
         if(tabs.length){
           if(sfRestoreOnce||startupMode==='restore_session'){
             current=selected||tabs[0];
             if(current.url||current.updates)skipIntro();
             showTab()
           }else{
             renderTabs()
           }
         }
       }
       if(sfRestoreOnce){
         try{localStorage.removeItem(RESTORE_ONCE_KEY)}catch{}
         send('session-save',{restoreOnce:false})
       }
     }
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
   dt.discarded=true;dt.lazy=true;dt.loading=false;dt.restoring=false;dt.back=false;dt.next=false;dt.media=0;dt.mediaOrigin='';dt.issue=null;dt.zoom=100;dt.muted=false;dt.playingAudio=false;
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
   if(!msg.ok){notify(tr('Could not process image'));return}
   if(msg.has){bgMode='custom';save('bgMode','custom')}
   else if(bgMode==='custom'){bgMode='avatar';save('bgMode','avatar')}
   applyCustomBg(!!msg.has);
   appearance();
   if(modal.open&&$('section1')&&activeSettingsSection===1)settings(1);
   notify(msg.has?tr('New Tab image updated'):tr('Default image restored'));
   return
 }
 if(op==='tab-favicon'){
   const tid=+msg.id||0;
   const dataUrl=typeof msg.dataUrl==='string'&&msg.dataUrl.length<=360000&&/^data:image\/(png|webp|jpeg|x-icon|vnd\.microsoft\.icon|gif);base64,[A-Za-z0-9+/=]+$/.test(msg.dataUrl)?msg.dataUrl:'';
   if(!dataUrl)return;
   const host=normalizeHostKey(msg.host);
   const brandHost=host?effectiveBrandHost(host):'';
   const patchTabFavDom=(tabObj)=>{
     const node=tabNodes.get(tabObj)?.tab;
     if(!node||tabObj.loading||tabObj.issue||tabObj.updates||tabObj.downloadsPage)return;
     const first=node.firstElementChild;
     if(first&&first.tagName==='IMG'&&first.classList.contains('fav')){
       if(first.src!==dataUrl){
         first.onload=()=>boostDarkFavicon(first);
         first.src=dataUrl
       }else{
         boostDarkFavicon(first)
       }
     }else if(first){
       const im=document.createElement('img');im.className='fav';im.alt='';im.decoding='async';
       im.onload=()=>boostDarkFavicon(im);
       im.src=dataUrl;
       first.replaceWith(im)
     }
   };
   const t=tabs.find(x=>x.id===tid);
   if(t){
     const th=t.url?normalizeHostKey(hostname(t.url)):'';
     if(!th||!host||th===host||rootDomainOf(th)===host||cdnFaviconAlias(th)===host||effectiveBrandHost(th)===brandHost){
       t.favicon=dataUrl;
       t.faviconHost=host||th;
       t.faviconInherited=false;
       t.favRev=(t.favRev||0)+1;
       patchTabFavDom(t)
     }
   }
   if(!msg.private&&host){
     liveFavicons.set(host,dataUrl);
     if(brandHost&&brandHost!==host)liveFavicons.set(brandHost,dataUrl);
     for(const other of tabs){
       if(!temporary(other)&&other.url){
         const oh=normalizeHostKey(hostname(other.url));
         const ofh=normalizeHostKey(other.faviconHost||'');
         const sameDomain=oh===host||ofh===host||rootDomainOf(oh)===host||cdnFaviconAlias(oh)===host||(brandHost&&effectiveBrandHost(oh)===brandHost);
         if(sameDomain){
           other.favicon=dataUrl;
           other.faviconHost=host;
           other.faviconInherited=false;
           other.favRev=(other.favRev||0)+1;
           patchTabFavDom(other)
         }
       }
     }
     if(quick.some(v=>{if(validQuickIcon(v[3]))return false;const qh=normalizeHostKey(hostname(v[1]));return qh===host||rootDomainOf(qh)===host||(brandHost&&effectiveBrandHost(qh)===brandHost)})){
       renderQuick()
     }
   }
   renderTabs();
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
 if(op==='window-focused'){winFocused=!!msg.focused;document.documentElement.dataset.winActive=(!winOccluded&&winFocused)?'1':'0';clock();if(!winOccluded&&winFocused&&modal.open&&$('fileList'))requestTransfers();return}
 if(op==='ask'){prompts.set(String(msg.seq),{tab:+msg.tab,kind:+msg.kind,origin:msg.origin});showPrompt();return}
 if(op==='overlay-perm-answer'){answerOverlayPerm(msg.seq,!!msg.allow,!!msg.keep);return}
 if(op==='overlay-suggest-close'){closeHints();$('address').blur();return}
 if(op==='clipboard-text'){
   const req=String(msg.req||'');
   const txt=String(msg.text||'');
   if(req.startsWith('menu:')){
     const n=Number(req.slice(5));
     if(n===addrMenuReq&&addrMenuEl&&!addrMenuEl.hidden){
       addrMenuClip=txt;
       const trimmed=txt.trim();
       const goBtn=addrMenuEl.lastElementChild;
       if(goBtn&&goBtn.firstChild){
         goBtn.firstChild.textContent=(trimmed&&!/[\r\n]/.test(trimmed)&&toURL(trimmed,false))
           ?t3('Incolla e vai','Paste and go','Вставить и перейти')
           :t3('Incolla e cerca','Paste and search','Вставить и найти')
       }
     }
   }else if(req.startsWith('paste:')){
     if(Number(req.slice(6))===addrMenuReq){
       const addr=$('address');
       if(addr&&txt){addr.focus({preventScroll:true});addr.setRangeText(txt,addr.selectionStart,addr.selectionEnd,'end');addr.dispatchEvent(new Event('input',{bubbles:true}))}
     }
   }else if(req.startsWith('go:')){
     if(Number(req.slice(3))===addrMenuReq)runAddrPasteAndGo(txt)
   }
   return
 }
 if(op==='overlay-suggest-action'){
   clearTimeout(blurTimer);
   const reqSeq=+msg.seq||0;
   const srcList=(!reqSeq||reqSeq===lastSuggestSeq)?(suggestItems.length?suggestItems:lastSuggestItems):null;
   const it=srcList?.[+msg.index];
   if(!it)return;
   if(msg.action==='forget'){forget(it.title);if($('address'))suggest($('address'))}
   else activateSuggestItem(it);
   return
 }
 if(op==='answered'){if(prompts.delete(String(msg.seq)))showPrompt();return}
 if(op==='grant'){const t=tabs.find(t=>t.id===+msg.id);if(t){t.media=+msg.media;t.mediaOrigin=msg.origin||'';deviceState()}return}
 if(op==='downloads-history'){
   downloadsHistoryLoaded=true;
   downloadsHistoryItems=Array.isArray(msg.items)?msg.items:[];
   if(current?.downloadsPage&&$('dlHistList'))renderDownloadsHistoryList();
   return
 }
 if(op==='transfer-batch'){
   if(!modal.open||!$('fileList')||+msg.scope!==transferScope)return;
   transferBatch=Array.isArray(msg.items)?msg.items:[];paintFiles();return
 }
 if(op==='download-badge'){
   updateDownloadRing({
     active:+msg.active||0,
     progress:typeof msg.progress==='number'?msg.progress:0,
     indeterminate:!!msg.indeterminate,
     completed:!!msg.completed,
     attentionIds:Array.isArray(msg.attentionIds)?msg.attentionIds:[],
     securityBlocked:!!msg.securityBlocked
   });
   return
 }
 if(op==='transfer-dirty'){requestTransfers();return}
 if(op==='transfer-end'){if(modal.open&&$('fileList'))paintFiles();return}
 if(op==='file-error'){if($('fileError')){const err=$('fileError');err.hidden=false;err.textContent=tr('Unable to open the file. Check whether it was moved.')}return}
 if(op==='download-blocked'){notify(tr('Download blocked by protection settings'));return}
 if(op==='login'){const c=$('loginToggle');if(msg.state==='error')notify(tr('Could not access Windows startup'));else login=msg.state==='1';if(c){c.checked=login;c.disabled=msg.state==='error'}return}
 if(op==='key'){key(msg.key);return}
 if(op==='cleared'){
   if(!clearing)return;
   if(msg.status!=='ok'){
     clearing=false;preservedBeforeClear=null;
     for(const t of tabs){
       if(t.id===lastNormal)lastNormal=id+1;
       Object.assign(t,{media:0,mediaOrigin:'',id:++id,loading:false,restoring:false,lazy:!!t.url,back:false,next:false,issue:null,zoom:100,muted:false})
     }
     showTab();openPanel(tr('Could not finish clearing'),el('p',tr('WebView2 did not confirm deletion. KASE kept your history and tabs. Restart the browser and try again.')));return
   }
   if(preservedBeforeClear){
     try{for(const [k,v] of Object.entries(preservedBeforeClear))if(v!==null)localStorage.setItem(k,v)}catch{}
     preservedBeforeClear=null;
   }
   tabShieldCounts.clear();privateShieldExceptions.clear();liveFavicons.clear();seenDlWarnIds.clear();lastDlAttentionIds=[];lastDlSecurityBlocked=false;syncDownloadWarnBadge(false);
   try{localStorage.removeItem(CLOSED_TABS_KEY);localStorage.removeItem('domainZooms')}catch{}
   rules=[];save('devices',[]);clearing=false;tabs=[];closed=[];domainZooms={};visits=[];searches=[];save('searches',[]);save('visits',visits);lastSaved='';lastBackupSaved='';save('lastSession',null);goHome(false);
   openPanel(tr('Site data'),el('p',tr('Data cleared.')));return
 }
 if(clearing)return;
 if(op==='error'){const t=tabs.find(t=>t.id===+msg.id);if(!t)return;t.loading=false;if(t!==current||modal.open||document.activeElement===$('address')){renderTabs();return}render();openPanel(tr('Could not open site'),el('p',tr('Check the address and your internet connection.')),button(tr('Go home'),home));return}
 if(op==='maintenance-error'){openPanel(tr('Could not open installed apps'),el('p',tr('Select KASE under installed apps. Use a verified installer for updates.')));return}
 if(op==='external-error'){openPanel(tr('Could not open YouTube'),el('p',tr('Check your default browser in Windows.')));return}
 if(op==='download-tab-close'){
   const dt=tabs.find(x=>x.id===+msg.id);
   if(!dt||dt.pinned)return;
   const idx=tabs.indexOf(dt);
   if(idx<0)return;
   tabs.splice(idx,1);
   tabShieldCounts.delete(dt.id);privateShieldExceptions.delete(dt.id);
   send('close',dt.id);
   if(dt===current){
     const prev=tabs[idx-1]||tabs[idx]||null;
     if(prev){current=prev;showTab()}
     else{goHome(false)}
   }else{
     renderTabs()
   }
   snapshotNow();
   return
 }
 if(op==='popup'){const u=toURL(msg.url||'',false),owner=tabs.find(t=>t.id===+msg.id);if(owner===current&&owner&&u&&!modal.open&&add(!!owner.privateTab,false,!!owner.compat)){const pFav=(!owner.privateTab&&owner.url)?(owner.favicon||liveFavicons.get(normalizeHostKey(hostname(owner.url)))||''):'';const pHost=(!owner.privateTab&&owner.url)?normalizeHostKey(owner.faviconHost||effectiveBrandHost(hostname(owner.url))):'';if(pFav){current.favicon=pFav;current.faviconHost=pHost;current.faviconInherited=true}navigate(u)}return}
 const tab=tabs.find(t=>t.id===+msg.id);if(!tab)return;
 if(op==='tab-audio'){
   tab.playingAudio=!!msg.playing;
   renderTabs();return
 }
 if(op==='controls'){
   const prevZoom=Number(tab.zoom)||100;
   const nextZoom=Number(msg.zoom)||100;
   tab.zoom=nextZoom;tab.muted=Number(msg.muted)===1;tab.audioSupported=Number(msg.muted)!==-1;
   if(tab._applyingZoom===nextZoom){
     tab._applyingZoom=0
   }else if(nextZoom!==prevZoom&&tab.url&&!temporary(tab)&&!volatileHistory){
     const host=normalizeHostKey(hostname(tab.url));
     if(host&&host!=='__proto__'&&host!=='constructor'&&host!=='prototype'){
       if(nextZoom===100){
         delete domainZooms[host]
       }else if(nextZoom>=50&&nextZoom<=200){
         domainZooms[host]=Math.round(nextZoom);
         const keys=Object.keys(domainZooms);
         if(keys.length>300)delete domainZooms[keys[0]]
       }
       save('domainZooms',domainZooms)
     }
     tab._applyingZoom=0
   }else if(tab._applyingZoom&&nextZoom!==prevZoom){
     tab._applyingZoom=0
   }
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
   Object.assign(tab,{issue:{crashed:true},loading:false,restoring:false,back:false,next:false,muted:false,playingAudio:false,zoom:100});
   if(tab===current){render();if(!modal.open&&document.activeElement!==$('address'))connectionDialog(tab)}else renderTabs();
   return
 }
 if(op==='network'){
   if(safeURL(msg.url)){
     tab.url=msg.url;
   }
   const r=Number(msg.reason);
   const certError=!!msg.certError||msg.err_type==='cert'||(r>=1&&r<=5);
   tab.restoring=false;tab.certBypassed=false;tab.issue={reason:r,certError,errType:msg.err_type||(certError?'cert':'network'),host:String(msg.host||hostname(tab.url)||'')};tab.loading=false;tab.title=hostname(tab.url);
   if(typeof msg.back==='boolean')tab.back=msg.back;
   if(typeof msg.next==='boolean')tab.next=msg.next;
   if(tab===current){
     send('activate',0);
     render(document.activeElement!==$('address'))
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
   const hostChanged=normalizeHostKey(hostname(before))!==normalizeHostKey(hostname(url));
   if(busy||event===1)tab.issue=null;
   if(typeof msg.certBypassed==='boolean')tab.certBypassed=msg.certBypassed;
   tab.url=url;tab.title=title||(extPage?t3('Estensione','Extension','Расширение'):hostname(url));
   const finished=event===1;
   const route=event===2&&before!==tab.url&&!busy;
   if(hostChanged||finished)applySavedZoomForTab(tab);
   if(logOn&&!extPage&&!temporary(tab)&&!tab.issue&&!tab.restoring&&!isEphemeralDownloadUrl(tab.url)){
     if(finished||route){
       visits=[{url:tab.url,title:tab.title,at:Date.now()},...visits.filter((v,i)=>i!==0||v.url!==tab.url||Date.now()-v.at>3000)].slice(0,500);
       save('visits',visits);refreshHistory?.()
     }else if(!tab.loading&&!busy&&title&&event===0){
       const item=visits.find(v=>v.url===url);
       if(item&&item.title!==title){item.title=title;save('visits',visits);refreshHistory?.()}
     }
   }
   if(finished||route)snapshotNow();
   if(finished||event===-1)tab.restoring=false;
   tab.back=back;tab.next=next;tab.loading=busy;if(tab===current)render();else renderTabs()
 }
}
window.addEventListener('kase-msg',e=>handleKaseMessage(e.detail));

$('urlForm').onsubmit=e=>{
 e.preventDefault();
 if(inlineAuto&&$('address').value.toLowerCase()===inlineAuto.full){
   const dest='https://'+inlineAuto.full+'/';
   inlineAuto=null;closeHints();navigate(dest);return
 }
 inlineAuto=null;
 submitText($('address').value)
};
$('searchForm').onsubmit=e=>{e.preventDefault();submitText($('search').value)};
let lastSideBtnAt=0,lastSideBtn=-1;
function handleSideMouseButton(e){
 if(e.button!==3&&e.button!==4)return;
 e.preventDefault();
 const now=performance.now();
 if(e.button===lastSideBtn&&now-lastSideBtnAt<120)return;
 lastSideBtn=e.button;lastSideBtnAt=now;
 if(!current||isHome(current)||!current.url)return;
 send(e.button===3?'back':'next',current.id,true)
}
window.addEventListener('mouseup',handleSideMouseButton);
window.addEventListener('auxclick',handleSideMouseButton);

$('logo').onclick=logoHome;
$('back').onclick=()=>key('back');$('next').onclick=()=>key('next');$('reload').onclick=()=>key(current.loading?'stop':'reload');
$('addTab').onclick=()=>key('new');$('motion').onclick=()=>changeMotion(!(motion&&(hairOn||blink||shower)));
$('custom').onclick=()=>settings(1);if($('homeSettings'))$('homeSettings').onclick=()=>settings(0);if($('homeUpdateBadge'))$('homeUpdateBadge').onclick=showUpdates;$('settings').onclick=menu;$('privacy').onclick=shieldPanel;$('favorites').onclick=favorites;$('star').onclick=toggleMark;
$('notes').onclick=notes;$('recents').onclick=historyPanel;$('clock').onclick=()=>calendar();$('switch').onclick=()=>commands(true);
for(const k of ['min','max'])$(k).onclick=()=>send(k);
$('exit').onclick=()=>{
 const hasIncognito=tabs.some(t=>temporary(t)&&t.url);
 if(!hasIncognito){snapshotNow();send('exit');return}
 openPanel(tr('Close window'),el('p',t3('Ci sono schede in incognito aperte: chiudendo KASE verranno eliminate senza ripristino.','Incognito tabs are open: closing KASE will discard them without restore.','Открыты вкладки инкогнито: при закрытии KASE они будут удалены без восстановления.')),button(t3('Chiudi KASE','Close KASE','Закрыть KASE'),()=>{snapshotNow();send('exit')},'action primary'),button(tr('Cancel'),()=>modal.close()))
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
if($('updateReadyBtn'))$('updateReadyBtn').onclick=restartToApplyUpdate;
$('manageApp').onclick=()=>openPanel(tr('Open Windows settings?'),
 el('p',tr('Select KASE under installed apps. Use a verified installer for updates.')),
 button(tr('Open installed apps'),()=>{modal.close();send('maintenance')},'action primary'),
 button(tr('Cancel'),()=>modal.close()));
$('playBlink').onclick=()=>renderKaseUpdateEyes(true);
if($('openImporter'))$('openImporter').onclick=()=>importPanel(false,null);
if($('checkUpdate'))$('checkUpdate').onclick=()=>{
 autoUpdateSilent=false;
 $('checkUpdate').disabled=true;
 if($('installUpdate'))$('installUpdate').hidden=true;
 if($('updateStatus'))$('updateStatus').textContent=t3('Controllo aggiornamenti in corso…','Checking for updates…','Проверка обновлений…');
 send('update-check')
};
if($('installUpdate'))$('installUpdate').onclick=()=>{
 if(stagedUpdateVersion){restartToApplyUpdate();return}
 if(notWritableReleaseUrl){if(add(false))navigate(notWritableReleaseUrl);return}
 if(!pendingUpdate?.url)return;
 window.__kaseFlushSession?.(true);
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
if(read('onlyHTTPS',null)!==onlyHTTPS)save('onlyHTTPS',onlyHTTPS);
send(onlyHTTPS?'https-on':'https-off');
send('tray-'+language);
document.addEventListener('visibilitychange',()=>{clock();updateMotion();if(!$('updatesPage')?.hidden)renderKaseUpdateEyes(false)});
window.addEventListener('blur',()=>{if(!current?.url&&!current?.updates&&!current?.downloadsPage){winFocused=false;document.documentElement.dataset.winActive='0';clock()}});
window.addEventListener('focus',()=>{winFocused=true;document.documentElement.dataset.winActive=(!winOccluded&&winFocused)?'1':'0';clock()});
if(Array.isArray(visits)&&visits.some(v=>v&&isEphemeralDownloadUrl(v.url))){visits=visits.filter(v=>v&&!isEphemeralDownloadUrl(v.url));save('visits',visits)}
resume();if(read('hasCustomBg',false))applyCustomBg(true);appearance();applyHomeText();bindHomeTextDrag();applyNovaOutfit(novaOutfit);engineState();renderQuick();
if(cleanupFailure)notify(tr('Could not clear the saved session'));
send('volatile-history',volatileHistory);
send('get_settings');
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

