'use strict';
// Lightweight KASE 0.5.1 Home background & portrait renderer:
// - Real delta-time (clamped <= 50ms) so animation speed matches across 15/24/30/60/120/Max FPS.
// - Forced dpr = 1 on background sky canvas + pre-rendered offscreen star cache (zero per-frame star loop).
// - Zero heap/object allocations inside per-frame loop; full cancelAnimationFrame on Off/hidden/unfocused/tab-covered.
// - Dedicated luna.webp Image for Updates hero preview so custom backgrounds never corrupt it.
(()=>{
 const canvas=document.getElementById('actor'),ctx=canvas.getContext('2d'),
       image=document.getElementById('art'),sky=document.getElementById('sky'),
       stars=sky.getContext('2d');
 if(!canvas||!ctx||!image||!sky||!stars)return;

 let clock=0,enabled=false,visible=false,power=1,frame=0,last=0,lastPaint=0,t=0,ready=false;
 let fpsMode='30',minStep=1000/30,wasVisible=false;
 const size=1254,white='#fff',black='#000';
 const smooth=x=>{x=x<=0?0:x>=1?1:x;return x*x*(3-2*x)};

 // Static lock cross-sections (reference drawing coordinates).
 const midBack=[[0,651,666],[40,651,668],[80,649,666],[120,642,661],[160,633,652],[200,618,639],[240,605,627],[280,585,611],[320,562,587],[360,532,555],[380,515,537],[402,495,516]];
 const midFront=[[0,552,580],[40,574,595],[80,591,606],[120,604,616],[160,614,627],[200,620,638],[240,622,644],[280,621,645],[320,616,643],[360,606,637],[380,598,633],[400,590,628]];
 const lowBack=[[0,766,775],[40,739,748],[80,717,728],[120,693,707],[160,668,684],[200,643,660],[240,621,637]];
 const low=[[0,715,766],[40,721,770],[80,728,773],[120,734,773],[160,741,770],[190,743,767],[220,741,762],[250,733,757],[280,720,750],[300,711,740],[320,702,720]];
 const thin=[[0,798,811],[40,817,825],[80,825,832],[110,827,834],[140,823,831],[180,815,822],[200,809,815],[220,802,808],[240,794,798],[255,786,790]];
 const upper=[[0,427,430],[40,449,451],[80,464,466],[120,475,477],[160,482,486],[200,492,496],[240,495,501],[260,495,502],[300,490,501],[340,480,493],[380,464,479],[402,453,469]];
 const curl=[[21,353,358],[25,370,377],[40,398,404],[60,421,428],[80,439,445],[100,453,459],[120,466,470],[140,475,479],[160,482,486],[180,488,491],[200,492,495],[220,494,498],[240,495,501]];

 // Reusable typed buffers (zero per-frame heap/GC churn).
 const bufX=new Float32Array(16),bufY1=new Float32Array(16),bufY2=new Float32Array(16);
 const eyePts=new Float64Array(8);

 // Current-frame wind offsets computed without allocating closures inside hot loops.
 let wRoot=367,wLag=0.4,wTravel=1.52,wAmp=17.5,wMode=0;
 function evalWind(x){
   if(wMode===1){
     const s=Math.sin(Math.PI*(x-300)/280);
     return power*s*s*(19*Math.sin(t*1.48-x*0.005)+3*Math.sin(t*2.15-x*0.008));
   }
   const u=smooth((wRoot-x)/wRoot),q=t*1.53-wLag-wTravel*u;
   const gust=2.23+0.24*Math.sin(0.63*t)+0.12*Math.sin(0.91*t+0.35);
   return gust*power*wAmp*u*(0.76*Math.sin(q)+0.19*Math.sin(q*1.72+0.65)+0.10*Math.cos(0.53*t+wLag));
 }
 function setWind(root,lag,travel,amp){wMode=0;wRoot=root;wLag=lag;wTravel=travel;wAmp=amp}
 function edgeFwd(n,ys,start){
   if(start)ctx.moveTo(bufX[0],ys[0]);else ctx.lineTo(bufX[0],ys[0]);
   for(let i=1;i<n;i++){
     const ax=bufX[i-1],ay=ys[i-1],bx=bufX[i],by=ys[i];
     const pi=i>1?i-2:0,qi=i+1<n?i+1:n-1;
     const dx=(bx-ax)/3;
     ctx.bezierCurveTo(
       ax+dx,ay+dx*(by-ys[pi])/(bx-bufX[pi]),
       bx-dx,by-dx*(ys[qi]-ay)/(bufX[qi]-ax),
       bx,by
     );
   }
 }
 function edgeRev(n,ys){
   ctx.lineTo(bufX[n-1],ys[n-1]);
   for(let i=n-2;i>=0;i--){
     const ax=bufX[i+1],ay=ys[i+1],bx=bufX[i],by=ys[i];
     const pi=i+2<n?i+2:n-1,qi=i>0?i-1:0;
     const dx=(bx-ax)/3;
     ctx.bezierCurveTo(
       ax+dx,ay+dx*(by-ys[pi])/(bx-bufX[pi]),
       bx-dx,by-dx*(ys[qi]-ay)/(bufX[qi]-ax),
       bx,by
     );
   }
 }
 function strip(section,stroke=0){
   const n=section.length;
   for(let i=0;i<n;i++){
     const s=section[i],x=s[0],d=evalWind(x);
     bufX[i]=x;bufY1[i]=s[1]+d;bufY2[i]=s[2]+d;
   }
   ctx.beginPath();edgeFwd(n,bufY1,true);edgeRev(n,bufY2);ctx.closePath();
   if(stroke){ctx.lineWidth=stroke;ctx.strokeStyle=black;ctx.stroke()}
   ctx.fillStyle=white;ctx.fill();
 }
 function stripCurl(kink){
   const n=curl.length;
   for(let i=0;i<n;i++){
     const s=curl[i],x=s[0]+kink*(1-smooth((s[0]-21)/100)),d=evalWind(x);
     bufX[i]=x;bufY1[i]=s[1]+d;bufY2[i]=s[2]+d;
   }
   ctx.beginPath();edgeFwd(n,bufY1,true);edgeRev(n,bufY2);ctx.closePath();
   ctx.fillStyle=white;ctx.fill();
 }
 function quadCurve(x0,y0,cx,cy,x1,y1,width,color=white){
   ctx.beginPath();ctx.moveTo(x0,y0);ctx.quadraticCurveTo(cx,cy,x1,y1);
   ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
 }
 function bezierCurve(x0,y0,c1x,c1y,c2x,c2y,x1,y1,width,color=white){
   ctx.beginPath();ctx.moveTo(x0,y0);ctx.bezierCurveTo(c1x,c1y,c2x,c2y,x1,y1);
   ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
 }

 const layer=new Path2D(
   'M0 315 Q29 252 152 255 L150 297 Q20 307 44 380 Q80 441 180 469 Q286 488 396 433 L396 480 Q234 539 136 483 L0 442Z '+
   'M0 514 L150 589 L248 584 L384 498 L384 546 L316 609 L384 581 L384 635 L236 657 L102 720 L41 690 L0 687Z '+
   'M0 685 L135 721 L219 724 L284 701 L284 754 L180 787 L0 780Z '+
   'M0 787 Q83 849 225 792 L225 815 Q82 862 0 818Z'
 );
 const eyeForePaths=[
   [new Path2D('M338 42 Q356 189 352 251 Q397 159 433 30'),'#161619',6],
   [new Path2D('M344 53 Q356 177 356 229 Q386 163 423 22'),'#fff',7],
   [new Path2D('M823 267 Q824 372 811 417 Q832 385 834 269'),'#161619',6],
   [new Path2D('M828 270 Q828 361 817 400'),'#fff',7]
 ];
 const cutLeft=new Path2D('M82 201 Q109 171 163 134 L168 105 190 118 216 135 245 133 303 68 297 146 Q412 173 475 238 L454 330 400 360 318 489 155 490 Q94 402 82 286Z');
 const cutRight=new Path2D('M671 428 Q743 374 759 352 L770 324 798 331 845 325 892 277 892 339 927 321 937 371 947 380 Q939 530 846 621 L851 655 741 645 685 550Z');
 const shapes=[
   {clip:cutLeft,rect:[65,60,412,445],open:[77,219,179,128,365,136,438,294],shut:[82,312,161,437,301,449,384,379],wide:48,narrow:18,
    lash:[[0.12,-29,36],[0.21,-21,37],[0.35,-8,24],[0.57,7,17]],grad:null},
   {clip:cutRight,rect:[660,265,299,397],open:[709,429,778,341,865,342,953,408],shut:[710,538,752,614,865,585,941,457],wide:39,narrow:16,
    lash:[[0.62,-2,18],[0.78,14,24],[0.88,20,28],[0.95,21,24]],grad:null}
 ];
 const rightMatte=new Path2D('M300 1127 L300 1143 L371 1169 L460 1198 L520 1197 L580 1179 L580 1157 L537 1165 L472 1165 L416 1159 L367 1148Z');
 const subBack=[[175,620,621],[200,615,617],[240,605,607],[280,585,587],[320,562,564],[360,532,534],[390,508,510]];
 const subMid=[[0,553,557],[40,562,567],[80,577,581],[120,600,602],[153,614,615]];
 const subLow1=[[0,696,701],[40,710,714],[74,720,723],[108,730,731]];
 const subLow2=[[157,742,743],[200,738,741],[240,728,731],[280,713,716],[300,703,707]];
 const rightArc=[[300,1128,1139],[320,1136,1146],[340,1143,1153],[360,1151,1160],[380,1158,1168],[400,1165,1174],[420,1170,1180],[440,1175,1185],[460,1178,1188],[480,1180,1190],[500,1180,1191],[520,1179,1190],[540,1176,1188],[560,1170,1178],[580,1160,1169]];
 const rightTail=[[540,1182,1187],[560,1179,1183],[580,1172,1174]];

 function blinkEyes(g,amount){
   if(amount<=0.006)return;
   g.save();g.translate(690,240);g.scale(1/3,1/3);
   const p=amount;
   for(let si=0;si<shapes.length;si++){
     const s=shapes[si];
     g.save();g.clip(s.clip);
     const rx=s.rect[0],ry=s.rect[1],rw=s.rect[2],rh=s.rect[3];
     if(!s.grad){
       const shade=g.createLinearGradient(0,ry+rh*0.32,0,ry+rh*0.84);
       shade.addColorStop(0,'#efefef');shade.addColorStop(0.64,'#f2f2f2');shade.addColorStop(1,'#f1f1f1');
       s.grad=shade;
     }
     for(let i=0;i<8;i++)eyePts[i]=s.open[i]+(s.shut[i]-s.open[i])*p;
     const ax=eyePts[0],ay=eyePts[1],bx=eyePts[2],by=eyePts[3],cx=eyePts[4],cy=eyePts[5],dx=eyePts[6],dy=eyePts[7];
     const thick=s.wide+(s.narrow-s.wide)*p;
     g.globalAlpha=smooth(p/0.22);g.fillStyle=s.grad;
     g.beginPath();g.moveTo(rx,ry);g.lineTo(rx+rw,ry);g.lineTo(rx+rw,dy);
     g.lineTo(dx,dy);g.bezierCurveTo(cx,cy+thick*0.45,bx,by+thick*0.45,ax,ay);g.lineTo(rx,ay);g.fill();
     g.globalAlpha=smooth((p-0.67)/0.25);g.fillRect(rx,ry,rw,rh);
     g.globalAlpha=smooth(p/0.19);
     g.fillStyle='#080809';g.beginPath();g.moveTo(ax,ay);
     g.bezierCurveTo(bx,by-thick*0.7,cx,cy-thick*0.6,dx,dy);
     g.bezierCurveTo(cx,cy+thick*0.68,bx,by+thick*0.69,ax,ay);g.fill();
     for(let li=0;li<s.lash.length;li++){
       const lsh=s.lash[li],u=lsh[0],tx=lsh[1],ty=lsh[2],inv=1-u;
       const xx=ax*inv*inv*inv+3*bx*u*inv*inv+3*cx*u*u*inv+dx*u*u*u;
       const yy=ay*inv*inv*inv+3*by*u*inv*inv+3*cy*u*u*inv+dy*u*u*u+thick*0.24;
       g.beginPath();g.moveTo(xx-10,yy-3);g.quadraticCurveTo(xx+tx*0.52,yy+ty*0.69,xx+tx,yy+ty);
       g.quadraticCurveTo(xx+tx*0.48+5,yy+ty*0.4,xx+9,yy-4);g.fill();
     }
     g.globalAlpha*=0.55;g.strokeStyle='#363438';g.lineWidth=3.5;g.beginPath();
     const u0=0.16,i0=1-u0,u1=0.86,i1=1-u1;
     g.moveTo(ax*i0*i0*i0+3*bx*u0*i0*i0+3*cx*u0*u0*i0+dx*u0*u0*u0,ay*i0*i0*i0+3*by*u0*i0*i0+3*cy*u0*u0*i0+dy*u0*u0*u0-thick-17);
     g.bezierCurveTo(bx,by-thick-16,cx,cy-thick-14,ax*i1*i1*i1+3*bx*u1*i1*i1+3*cx*u1*u1*i1+dx*u1*u1*u1,ay*i1*i1*i1+3*by*u1*i1*i1+3*cy*u1*u1*i1+dy*u1*u1*u1-thick-11);
     g.stroke();
     g.restore();
   }
   g.globalAlpha=smooth(p/0.22);
   for(let i=0;i<eyeForePaths.length;i++){
     const ef=eyeForePaths[i];
     g.lineWidth=ef[2];g.strokeStyle=ef[1];g.stroke(ef[0]);
   }
   g.restore();
 }

 let eyelids=false,nextBlink=2.25,blinkTime=-1,replay=0;
 function closure(dt){
   if(dt<0||dt>=0.258)return 0;
   return dt<0.092?smooth(dt/0.092):1-smooth((dt-0.121)/0.137);
 }
 function eyes(amount){
   ctx.clearRect(700,248,316,220);
   blinkEyes(ctx,amount);
 }

 // Dedicated luna.webp Image for Updates hero card (independent from custom New Tab bg).
 let previewImg=null;
 function releasePreview(play=false){
   const c=document.getElementById('sampleEyes');
   if(!c)return;
   if(!previewImg){
     previewImg=new Image();
     previewImg.decoding='async';
     previewImg.src='luna.webp';
     previewImg.addEventListener('load',()=>{if(!document.getElementById('updatesPage')?.hidden)releasePreview(false)},{once:true});
   }
   if(!previewImg.complete||!previewImg.naturalWidth)return;
   cancelAnimationFrame(replay);replay=0;
   const g=c.getContext('2d'),start=performance.now();
   function draw(now){
     if(document.hidden||document.getElementById('updatesPage')?.hidden){replay=0;return}
     const dt=(now-start)/1000;
     g.setTransform(2,0,0,2,-1090,-390);
     g.drawImage(previewImg,0,0);
     if(play&&dt<0.39){
       blinkEyes(g,closure(dt-0.10));
       replay=requestAnimationFrame(draw);
     }else{replay=0}
   }
   draw(start);
 }
 window.releasePreview=releasePreview;

 // Offscreen sprite for bright 4-point star sparkle (created once).
 const sparkleSprite=document.createElement('canvas');
 sparkleSprite.width=32;sparkleSprite.height=32;
 (()=>{
   const g=sparkleSprite.getContext('2d');
   if(!g)return;
   g.fillStyle='rgba(232,236,255,0.88)';
   g.beginPath();
   g.moveTo(16,1);g.lineTo(17.5,14.5);g.lineTo(31,16);g.lineTo(17.5,17.5);
   g.lineTo(16,31);g.lineTo(14.5,17.5);g.lineTo(1,16);g.lineTo(14.5,14.5);
   g.closePath();g.fill();
 })();

 let fades=[];
 function makeFades(){
   const specs=[[349,383,230,263],[325,377,493,177],[239,278,670,111],[185,221,781,78]];
   fades=[];
   for(let i=0;i<specs.length;i++){
     const sp=specs[i],g=ctx.createLinearGradient(sp[0],0,sp[1],0);
     g.addColorStop(0,black);g.addColorStop(1,'transparent');
     fades.push([g,sp[2],sp[3]]);
   }
 }

 function paint(){
   if(!ready||!canvas.width)return;
   ctx.clearRect(0,0,430,900);
   ctx.save();ctx.fillStyle=black;ctx.fill(layer);
   setWind(367,0.4,1.52,17.5);
   const swing=evalWind(21);
   setWind(345,0.62,1.35,3);
   const kink=evalWind(0);
   ctx.save();ctx.translate(kink,swing);
   bezierCurve(21,356,10,306,61,282,135,268,0.85,'#dcdcdc');
   quadCurve(21,356,22,320,66,302,2.4);
   ctx.restore();
   setWind(367,0.4,1.52,17.5);
   stripCurl(kink);strip(upper);
   quadCurve(152,483+evalWind(152),269,508+evalWind(270),396,450,1.22,'#f8f8f8');
   setWind(202,0.86,1.08,14);strip(lowBack);
   setWind(362,1.1,1.7,15);strip(midBack,1.1);strip(subBack);
   setWind(345,0.62,1.39,21);strip(midFront,2.7);
   bezierCurve(0,536+evalWind(0),52,548+evalWind(52),83,588+evalWind(83),159,616+evalWind(159),1.6);
   strip(subMid);
   setWind(257,1.25,1.5,12);strip(low,2.5);strip(subLow1);
   bezierCurve(0,740+evalWind(0),81,759+evalWind(81),162,740+evalWind(162),305,754,1.35,black);
   strip(subLow2);
   setWind(211,1.54,1.17,11);strip(thin);
   ctx.globalCompositeOperation='destination-in';
   for(let i=0;i<fades.length;i++){
     const f=fades[i];
     ctx.save();ctx.beginPath();ctx.rect(0,f[1],430,f[2]);ctx.clip();ctx.fillStyle=f[0];ctx.fillRect(0,f[1],430,f[2]);ctx.restore();
   }
   ctx.restore();
   ctx.clearRect(1106,295,128,300);
   ctx.save();ctx.transform(0,1,1,0,0,0);
   wMode=1;
   ctx.beginPath();ctx.rect(300,1107,280,126);ctx.clip();
   ctx.fillStyle=black;ctx.fill(rightMatte);
   strip(rightArc);strip(rightTail);
   ctx.restore();
 }

 // Offscreen starfield cache forced at dpr = 1; ignores 0x0 during window minimize.
 const starCache=document.createElement('canvas');
 const starCacheCtx=starCache.getContext('2d');
 let lastSkyW=0,lastSkyH=0,lastFullSky=null;

 function buildSky(w,h){
   if(!starCacheCtx||w<=0||h<=0)return;
   const fullSky=document.documentElement.dataset.homePos==='center';
   if(lastSkyW===w&&lastSkyH===h&&lastFullSky===fullSky)return;
   lastSkyW=w;lastSkyH=h;lastFullSky=fullSky;
   starCache.width=w;starCache.height=h;
   starCacheCtx.clearRect(0,0,w,h);
   let seed=9109;
   const total=Math.floor(w*h/3600);
   for(let i=0;i<total;i++){
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const u=seed/4294967296;
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const v=seed/4294967296;
     if(!fullSky&&u<0.48)continue;
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const r1=seed/4294967296;
     if(fullSky){
       if(u>0.27&&u<0.73&&v>0.24&&v<0.74&&r1<0.88)continue;
     }else{
       if(v>0.24&&v<0.74&&u>0.51&&u<0.95&&r1<0.88)continue;
     }
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const r2=seed/4294967296;
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const r3=seed/4294967296;
     const x=u*w,y=v*h,r=0.35+Math.pow(r2,4)*1.35;
     starCacheCtx.fillStyle='rgba(232,236,255,'+(0.17+r3*0.53)+')';
     starCacheCtx.beginPath();starCacheCtx.arc(x,y,r,0,6.283185307);starCacheCtx.fill();
     if(r>1.32){
       const sz=r*7.2;
       starCacheCtx.drawImage(sparkleSprite,x-sz*0.5,y-sz*0.5,sz,sz);
     }
   }
 }

 function resize(forceBlit=false){
   const w=sky.clientWidth|0,h=sky.clientHeight|0;
   // Ignore 0x0 minimize dimensions so background never jumps or wipes cache.
   if(!ready||w<=0||h<=0)return;
   const fullSky=document.documentElement.dataset.homePos==='center';
   if(lastSkyW!==w||lastSkyH!==h||lastFullSky!==fullSky||sky.width!==w||sky.height!==h||forceBlit){
     buildSky(w,h);
     if(sky.width!==w)sky.width=w;
     if(sky.height!==h)sky.height=h;
     stars.clearRect(0,0,w,h);
     stars.drawImage(starCache,0,0);
   }
   if(!enabled&&!eyelids){
     if(canvas.width){canvas.width=0;canvas.height=0;fades=[]}
     return;
   }
   const iw=image.clientWidth|0;
   if(iw<=0)return;
   const n=Math.min(1600,Math.max(size,Math.ceil(iw*1.2)));
   if(canvas.width===n&&fades.length){
     if(forceBlit&&enabled&&visible)paint();
     return;
   }
   canvas.width=n;canvas.height=n;
   ctx.setTransform(n/size,0,0,n/size,0,0);
   ctx.lineJoin='round';
   makeFades();
   if(enabled&&visible)paint();
 }

 function parseFpsMode(mode){
   const m=String(mode||'30').toLowerCase();
   if(m==='off'||m==='0')return 0;
   if(m==='max')return -1;
   const v=Number(m);
   if(v===15||v===24||v===30||v===60||v===120)return v;
   return 30;
 }

 let wake=0;
 function stopLoop(){
   if(wake){clearTimeout(wake);wake=0}
   if(frame){cancelAnimationFrame(frame);frame=0}
   last=0;lastPaint=0;
 }

 function tick(now){
   frame=0;
   if(!visible||document.hidden||fpsMode==='off'){stopLoop();return}
   const dt=last?Math.min(0.05,Math.max(0,(now-last)/1000)):0;
   last=now;
   clock+=dt;
   if(enabled)t+=dt;
   if(eyelids&&clock>=nextBlink){
     blinkTime=clock;nextBlink=clock+2.9+Math.random()*2.2;
   }
   const shouldPaint=minStep===0||!lastPaint||(now-lastPaint)>=minStep-0.4;
   if(shouldPaint){
     lastPaint=now;
     if(enabled)paint();
     if(blinkTime>=0){
       const elapsed=clock-blinkTime;
       eyes(closure(elapsed));
       if(elapsed>=0.258)blinkTime=-1;
     }
   }
   schedule();
 }

 function schedule(){
   if(!visible||document.hidden||fpsMode==='off')return;
   if(!enabled&&blinkTime<0&&eyelids){
     if(!wake){
       const waitMs=Math.max(16,(nextBlink-clock)*1000);
       wake=setTimeout(()=>{
         wake=0;
         if(!visible||document.hidden||fpsMode==='off')return;
         clock=nextBlink;last=0;lastPaint=0;
         frame=requestAnimationFrame(tick);
       },waitMs);
     }
   }else if(!frame){
     frame=requestAnimationFrame(tick);
   }
 }

 function sync(forceBlit=false){
   stopLoop();
   if(blinkTime>=0){eyes(0);blinkTime=-1}
   if(ready&&visible&&!document.hidden){
     resize(forceBlit);
     if(fpsMode!=='off'&&(enabled||eyelids))schedule();
   }
 }

 window.scene=(on,show,k,blink,mode)=>{
   const nextMode=mode!==undefined?String(mode||'30').toLowerCase():fpsMode;
   const target=parseFpsMode(nextMode);
   const nextStep=target>0?1000/target:0;
   const isOn=!!on&&target!==0;
   const isBlink=!!blink&&target!==0;
   const isShow=!!show;
   if(isOn===enabled&&isShow===visible&&k===power&&isBlink===eyelids&&nextMode===fpsMode)return;
   const restoring=!wasVisible&&isShow;
   wasVisible=isShow;
   fpsMode=nextMode;minStep=nextStep;
   if(isBlink&&!eyelids)nextBlink=clock+2.25;
   if(isBlink&&restoring&&clock>0)nextBlink=clock+1.05;
   eyelids=isBlink;
   if(enabled&&!isOn&&isShow&&canvas.width){
     ctx.clearRect(0,0,430,900);
     ctx.clearRect(1106,295,128,300);
   }
   enabled=isOn;visible=isShow;power=k;
   sync(restoring);
 };

 document.addEventListener('visibilitychange',()=>sync(!document.hidden));
 let resizeTimer=0;
 const observer=new ResizeObserver(()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(visible&&!document.hidden)resize(false)},100)});
 observer.observe(image);
 observer.observe(sky);
 const posObserver=new MutationObserver(()=>{if(ready)resize(true)});
 posObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-home-pos']});

 function start(){
   if(ready||!image.naturalWidth)return;
   ready=true;canvas.hidden=false;sync(true);
   if(!document.getElementById('updatesPage')?.hidden)releasePreview(false);
 }
 image.addEventListener('load',start,{once:true});
 if(image.complete)start();else image.decode().then(start).catch(()=>{if(image.complete)start()});
})();

// Meteors run on GPU (transform + opacity) only while Home is visible and FPS != Off.
(()=>{
 const sky=document.getElementById('meteors');
 if(!sky)return;
 let active=false,rate=1;
 // Coordinates recalibrated for #meteors positioned at left: 41% (nx = (x - 41) / 59 * 100).
 const paths=[
   [81.36, -4,32,36,163,0.98,1.48,3.8,0.72],
   [54.24, -6,36,32,102,0.72,1.29,4.7,-0.32],
   [113.56,13,30,31,128,0.78,1.44,4.8,-1.30],
   [42.37, -3,31,28, 72,0.58,1.62,5.1,0.26],
   [96.61,  3,35,38,151,0.91,1.61,4.3,-2.62],
   [66.10,  2,33,30, 82,0.82,1.49,4.1,-3.65],
   [93.22, 59,32,38,108,0.82,1.64,4.4,0.91],
   [62.71, 62,34,32,154,0.93,1.33,4.1,-0.60],
   [115.25,57,30,33, 75,0.62,1.84,4.5,-1.56],
   [79.66, 65,33,31, 99,0.73,1.46,4.2,-2.55],
   [106.78,54,30,41,176,0.96,1.64,5.4,-3.60],
   [40.68, 57,35,23, 80,0.57,1.44,4.4,-4.59]
 ];
 const tracks=[];
 function build(){
   for(let i=0;i<paths.length;i++){
     const p=paths[i],x=p[0],y=p[1],a=p[2],d=p[3],w=p[4],b=p[5],flight=p[6],rest=p[7],phase=p[8];
     const n=document.createElement('i');
     n.style.left=x+'%';n.style.top=y+'%';n.style.width='min('+w+'px,'+(w/12)+'vw)';
     n.style.opacity=b;sky.append(n);
     const span=flight+rest;
     const frames=[[0,0],[0.15,0.98],[0.43,1],[0.74,0.88],[1,0]].map(([u,alpha])=>({
       offset:u*flight/span,opacity:alpha*b,
       transform:'rotate(-'+a+'deg) translateX('+(-u*d)+'vw)'
     }));
     frames.push({offset:1,opacity:0,transform:frames[4].transform});
     const anim=n.animate(frames,{duration:1000*span,delay:-phase*1000,iterations:Infinity,fill:'both'});
     anim.playbackRate=rate;
     tracks.push(anim);
   }
 }
 function sync(){
   const show=active&&!document.hidden;
   sky.hidden=!show;
   if(show&&!tracks.length)build();
   for(let i=0;i<tracks.length;i++){
     tracks[i].playbackRate=rate;
     show?tracks[i].play():tracks[i].pause();
   }
 }
 window.starfall=(on,mode)=>{
   const m=mode!==undefined?String(mode||'30').toLowerCase():undefined;
   const nextRate=m==='15'?0.65:m==='24'?0.85:m!==undefined?1.0:rate;
   const nextActive=m==='off'?false:!!on;
   if(active!==nextActive||rate!==nextRate){active=nextActive;rate=nextRate;sync()}
 };
 document.addEventListener('visibilitychange',sync);
})();
