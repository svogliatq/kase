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
 let activeChar='none';
 let debugMode=false,debugBlink=0,debugWind=0,debugSheen=-1;
 function closure(dt){
   if(dt<0||dt>=0.258)return 0;
   return dt<0.092?smooth(dt/0.092):1-smooth((dt-0.121)/0.137);
 }
 function isV3(id){return id==='nova'}
function isNativeNovaAnim(){return activeChar==='nova'&&!debugMode}

 // ==========================================================================
 // Calibrated individual rigs for KASE V3-1..V3-4 (native 864x1152 space)
 // ==========================================================================
 const V3_W=864,V3_H=1152;
 const v3Defs={
   v3_01:{
     eyes:[
       {clip:'M212 400 Q242 374 282 376 L309 398 Q302 454 256 456 Q216 446 212 400Z',
        box:[210,374,104,88],open:[218,402,246,379,282,380,305,400],shut:[222,424,250,438,280,437,302,420],
        wide:11,narrow:5,lash:[[0.14,-9,9],[0.30,-4,7],[0.55,1,6],[0.80,6,5]],star:[271,408],starSize:13,
        fore:[['M262 376 Q266 398 261 420','#1a1a1f',1.3],['M264 378 Q268 398 263 418','#f4f4f6',1.6]]},
       {clip:'M368 400 Q406 374 456 378 L484 402 Q472 458 418 459 Q372 444 368 400Z',
        box:[366,374,122,90],open:[374,402,404,378,448,380,478,401],shut:[377,424,408,439,446,438,474,420],
        wide:12,narrow:5.5,lash:[[0.22,-4,6],[0.50,1,7],[0.76,8,9],[0.90,11,9]],star:[418,408],starSize:14,
        fore:[['M389 376 Q392 400 387 422','#1a1a1f',1.3],['M391 378 Q394 400 389 420','#f4f4f6',1.6]]}
     ],
     moon:{cx:494,cy:304,r:27,cutDx:8,cutDy:-7,cutR:22},
     rim:'M230 132 Q132 252 136 444',
     updatesCrop:{sx:168,sy:252,sw:418,sh:238},
     zones:[
       {clip:'M552 140 L690 120 Q808 250 864 560 L864 965 L698 965 Q644 760 612 560 Q570 350 552 140Z',
        x0:550,y0:120,x1:864,y1:965,rootY:165,fadeEnd:275,slices:28,ampX:15,ampY:6.5,phase:0.4,dir:1,
        wisps:[[632,190,715,355,805,530,842,740,1.4],[660,220,760,400,838,595,858,820,1.0]]},
       {clip:'M152 448 L244 448 L248 665 L152 665Z',
        x0:152,y0:448,x1:248,y1:665,rootY:456,fadeEnd:498,slices:14,ampX:5.0,ampY:2.2,phase:1.15,dir:-1,wisps:[]},
       {clip:'M446 448 L518 448 L518 640 L446 640Z',
        x0:446,y0:448,x1:518,y1:640,rootY:456,fadeEnd:496,slices:14,ampX:4.2,ampY:1.8,phase:1.65,dir:1,wisps:[]}
     ]
   },
   nova:{
     eyes:[
       {clip:'M174 396 C198 365 246 366 271 397 C264 457 196 458 174 396 Z',
        box:[172,370,102,76],open:[179,396,204,372,245,373,269,397],shut:[188,412,212,424,243,424,263,413],
        wide:7.4,narrow:4.8,lash:[[0.07,-9,-3],[0.15,-7,1]],star:[231,405],starSize:12,
        fullLid:true,fore:[]},
       {clip:'M324 370 C354 334 408 334 443 367 C434 436 338 437 324 370 Z',
        box:[322,338,124,86],open:[328,370,358,342,408,343,440,366],shut:[334,385,362,398,399,397,421,382],
        wide:7.8,narrow:5.0,lash:[[0.85,8,1],[0.93,10,-3]],star:[388,378],starSize:13,
        fullLid:true,fore:[]}
     ],
     moon:{cx:429,cy:258,r:25,cutDx:7,cutDy:-7,cutR:20},
     rim:'',
     updatesCrop:{sx:138,sy:232,sw:388,sh:238},
     zones:[],
     strands:[]
   },
   v3_03:{
     eyes:[
       {clip:'M229 322 Q256 298 296 300 L321 319 Q313 374 270 374 Q233 364 229 322Z',
        box:[227,298,98,80],open:[234,324,260,302,294,303,316,321],shut:[238,346,264,358,294,357,313,339],
        wide:10,narrow:4.5,lash:[[0.15,-8,8],[0.35,-3,6],[0.60,2,5],[0.84,6,5]],star:[287,328],starSize:12,
        fore:[['M292 300 Q295 320 291 338','#1a1a1f',1.2],['M294 302 Q297 320 293 336','#f4f4f6',1.5]]},
       {clip:'M370 310 Q406 285 454 287 L477 308 Q466 364 416 364 Q374 352 370 310Z',
        box:[368,285,112,82],open:[376,312,404,289,444,290,472,310],shut:[379,332,406,345,442,344,468,327],
        wide:11,narrow:4.8,lash:[[0.22,-4,6],[0.52,1,7],[0.78,8,8],[0.90,10,8]],star:[418,318],starSize:13,
        fore:[['M396 288 Q399 308 395 326','#1a1a1f',1.2],['M398 290 Q401 308 397 324','#f4f4f6',1.5]]}
     ],
     moon:{cx:475,cy:198,r:24,cutDx:7,cutDy:-6,cutR:19},
     rim:'M268 88 Q178 205 178 370',
     updatesCrop:{sx:186,sy:174,sw:376,sh:224},
     zones:[
       {clip:'M544 166 L660 164 Q766 285 848 560 L842 900 L664 900 Q636 690 606 510 Q568 320 544 166Z',
        x0:544,y0:164,x1:848,y1:900,rootY:186,fadeEnd:282,slices:26,ampX:14.5,ampY:6.5,phase:0.45,dir:1,
        wisps:[[618,225,705,365,786,515,826,685,1.2],[640,255,738,415,818,575,836,755,0.9]]},
       {clip:'M76 385 L234 385 L220 545 L196 835 L76 835Z',
        x0:76,y0:385,x1:234,y1:835,rootY:402,fadeEnd:468,slices:20,ampX:9.5,ampY:4.2,phase:0.95,dir:-1,
        wisps:[[182,475,134,575,98,680,104,785,1.0]]}
     ]
   },
   v3_04:{
     eyes:[
       {clip:'M231 340 Q262 311 304 313 L332 337 Q321 397 276 398 Q236 386 231 340Z',
        box:[229,311,106,92],open:[238,342,266,316,302,317,327,339],shut:[242,366,270,380,300,378,323,360],
        wide:10.5,narrow:4.8,lash:[[0.15,-8,8],[0.34,-3,6],[0.60,2,5],[0.84,6,5]],star:[302,346],starSize:12,
        fore:[['M300 314 Q303 336 298 358','#1a1a1f',1.2],['M302 316 Q305 336 300 356','#f4f4f6',1.5]]},
       {clip:'M380 354 Q418 325 466 329 L492 355 Q480 416 428 416 Q384 402 380 354Z',
        box:[378,325,118,96],open:[387,355,416,331,458,334,487,357],shut:[390,379,420,394,456,393,483,375],
        wide:11.5,narrow:5.2,lash:[[0.22,-4,6],[0.52,1,7],[0.78,8,8],[0.90,11,8]],star:[441,364],starSize:13.5,
        fore:[['M408 328 Q411 350 406 372','#1a1a1f',1.2],['M410 330 Q413 350 408 370','#f4f4f6',1.5]]}
     ],
     moon:{cx:512,cy:258,r:27,cutDx:8,cutDy:-7,cutR:22},
     rim:'M284 102 Q190 212 184 388',
     updatesCrop:{sx:194,sy:218,sw:398,sh:234},
     zones:[
       {clip:'M548 232 L680 220 Q802 370 864 660 L864 1065 L616 1065 Q592 840 578 650 Q556 440 548 232Z',
        x0:548,y0:220,x1:864,y1:1065,rootY:252,fadeEnd:362,slices:28,ampX:15.5,ampY:6.2,phase:0.35,dir:1,
        wisps:[[668,360,750,515,824,675,856,855,1.3],[692,415,772,585,836,745,848,935,0.95]]},
       {clip:'M162 414 L268 414 L274 668 L162 668Z',
        x0:162,y0:414,x1:274,y1:668,rootY:424,fadeEnd:474,slices:14,ampX:5.2,ampY:2.2,phase:1.15,dir:-1,wisps:[]}
     ]
   }
 };

 function buildMoonPath(m){
   const p=new Path2D();
   p.arc(m.cx,m.cy,m.r,0,6.283185307);
   p.arc(m.cx+m.cutDx,m.cy+m.cutDy,m.cutR,0,6.283185307,true);
   return p;
 }
 function buildSocketClip(open,shut){
   const p=new Path2D();
   p.moveTo(open[0]-3,open[1]+1);
   p.bezierCurveTo(open[2],open[3]-1,open[4],open[5]-1,open[6]+3,open[7]+1);
   p.lineTo(shut[6]+3,shut[7]+16);
   p.bezierCurveTo(shut[4],shut[5]+22,shut[2],shut[3]+22,shut[0]-3,shut[1]+16);
   p.closePath();
   return p;
 }
 const V3_RIGS={};
 for(const id of ['nova']){
   const d=v3Defs[id];
   V3_RIGS[id]={
     id,
     src:'avatars/'+id+'.webp',
     moon:d.moon,
     moonPath:buildMoonPath(d.moon),
     rimPath:d.rim?new Path2D(d.rim):null,
     updatesCrop:d.updatesCrop,
     eyes:d.eyes.map(e=>({
       clipPath:new Path2D(e.clip),
       socketClip:buildSocketClip(e.open,e.shut),
       box:e.box,open:e.open,shut:e.shut,wide:e.wide,narrow:e.narrow,lash:e.lash,
       star:e.star,starSize:e.starSize,
       fullLid:!!e.fullLid,
       fore:e.fore.map(f=>[new Path2D(f[0]),f[1],f[2]]),
       grad:null
     })),
     zones:d.zones.map(z=>({
       clipPath:new Path2D(z.clip),
       x0:z.x0,y0:z.y0,x1:z.x1,y1:z.y1,
       rootY:z.rootY,fadeEnd:z.fadeEnd,slices:z.slices,
       ampX:z.ampX,ampY:z.ampY,phase:z.phase,dir:z.dir,
       exp:z.exp||1.55,gustMul:z.gustMul||1.0,noEdgeFade:!!z.noEdgeFade,outward:!!z.outward,
       wisps:z.wisps,fadeGrad:null,srcBuf:null,srcScale:0,srcImgRef:null
     })),
     strands:d.strands||[]
   };
 }

 // Reusable offscreen scratch canvas & typed buffers for artifact-free hi-res V3 hair rendering (zero per-frame allocs).
 const hairBuf=document.createElement('canvas');
 hairBuf.width=V3_W;hairBuf.height=V3_H;
 const hairCtx=hairBuf.getContext('2d');
 let hairEdgeFade=null,v3Scale=1,hairBufScale=1;
 const strandX=new Float32Array(11),strandY=new Float32Array(11);
 const strandNX=new Float32Array(11),strandNY=new Float32Array(11);
 function ensureV3CanvasScale(){
   const target=image.naturalWidth>V3_W?Math.min(2,image.naturalWidth/V3_W):1;
   const cw=Math.round(V3_W*target),ch=Math.round(V3_H*target);
   if(v3Scale!==target){
     v3Scale=target;
     hairEdgeFade=null;
     novaOuterScale=0;novaLeftScale=0;novaEyeForeScale=0;
     for(const id of ['nova']){
       const rg=V3_RIGS[id];
       if(rg)for(let i=0;i<rg.zones.length;i++)rg.zones[i].fadeGrad=null;
     }
   }
   if(canvas.width!==cw||canvas.height!==ch){
     canvas.width=cw;canvas.height=ch;
   }
   ctx.setTransform(v3Scale,0,0,v3Scale,0,0);
   ctx.lineJoin='round';
   ctx.imageSmoothingEnabled=true;
   ctx.imageSmoothingQuality='high';
   if(hairCtx&&(hairBuf.width!==cw||hairBuf.height!==ch||hairBufScale!==v3Scale)){
     hairBuf.width=cw;hairBuf.height=ch;hairBufScale=v3Scale;
     hairCtx.setTransform(v3Scale,0,0,v3Scale,0,0);
     hairCtx.imageSmoothingEnabled=true;
     hairCtx.imageSmoothingQuality='high';
     hairEdgeFade=null;
     novaOuterScale=0;novaLeftScale=0;novaEyeForeScale=0;
     for(const id of ['nova']){
       const rg=V3_RIGS[id];
       if(rg)for(let i=0;i<rg.zones.length;i++)rg.zones[i].fadeGrad=null;
     }
   }
 }

 // ==========================================================================
 // Nova eye-blink engine (864x1152 local space):
 // - 100% opaque pure #ffffff two-lid closure (descending upper lid + rising
 //   lower lid, globalAlpha=1 always — ZERO ghost iris fade, ZERO gray cap,
 //   ZERO floating mid-air crease, ZERO synthetic bangs strokes).
 // - Smooth non-linear organic Bezier progression centered at p0=0.575 so
 //   both top & bottom lash edges stay cleanly convex for 0.20..0.50 and
 //   cleanly concave for 0.65..1.00 (ZERO ruler, ZERO deep bowl).
 // - Pixel-tight clips covering open creases/spikes strictly outside bangs &
 //   hair-border ROIs + seam-matched right vertical hair-strand patch.
 // ==========================================================================
 const NOVA_EYE_BOX={x0:168,y0:326,w:282,h:124};
 const novaEyeShapes=[
   {clip:new Path2D('M192.1 396 C192.3 378 204 371.8 228 371.8 C252 371.8 263.5 373.5 267.4 388 C268.2 407 267.4 430 256 440 C238 442.8 223 440.8 216.5 434 C209.5 426 203.0 416.5 198.4 408.8 C195.4 404.2 194.6 402.2 193.0 399.8 C192.3 398.4 192.1 397.2 192.1 396 Z'),
    rect:[192,371,78,73],
    open:[194.2,398.0,211.0,375.5,245.0,375.5,264.0,399.0],
    shut:[196.4,411.5,216.0,427.5,244.5,427.0,262.2,410.5],
    bot:[196.8,416.0,217.0,444.0,248.0,444.0,264.0,415.0],
    wide:7.0,narrow:3.2,lash:[[0.06,-5.4,-0.3],[0.15,-4.2,0.9]],grad:null},
   {clip:new Path2D('M328.55 377 C329.2 357 340 344.2 370 343.8 C394 343.6 409.5 346.5 420.9 354.2 L420.9 377 C420.3 391 415.5 405.5 402.5 413.5 C384 419 357 418 341 405.5 C331.5 397.2 328.55 388 328.55 377 Z'),
    rect:[328,343,94,77],
    open:[333.0,373.0,359.0,345.0,398.0,345.0,420.5,362.0],
    shut:[334.6,386.5,361.5,399.5,396.0,396.5,420.4,376.0],
    bot:[334.6,390.0,362.0,420.0,398.0,418.0,420.4,381.0],
    wide:7.4,narrow:3.4,lash:[[0.85,4.2,0.9],[0.94,5.4,-0.3]],grad:null}
 ];
 const novaRightWingBox=[422.3,358.6,14.3,8.8];
 let novaEyeForeBuf=null,novaEyeForeScale=0,novaEyeForeImgRef=null;
 function ensureNovaEyeFore(srcImg){
   // Cache a seam-matched patch of the clean vertical hair-strand interior directly below
   // the right outer lash wing (y=369.0..377.8) so covering the protruding open-eye wing
   // preserves the exact left-side hair shading with ZERO white step and ZERO border diff.
   if(!srcImg||!srcImg.naturalWidth)return null;
   const sc=Math.max(1,v3Scale);
   const wx=novaRightWingBox[0],wy=novaRightWingBox[1],ww=novaRightWingBox[2],wh=novaRightWingBox[3];
   const bw=Math.max(1,Math.round(ww*sc)),bh=Math.max(1,Math.round(wh*sc));
   if(novaEyeForeBuf&&novaEyeForeBuf.width===bw&&novaEyeForeBuf.height===bh&&novaEyeForeScale===sc&&novaEyeForeImgRef===srcImg){
     return novaEyeForeBuf;
   }
   const c=novaEyeForeBuf||document.createElement('canvas');
   if(c.width!==bw)c.width=bw;
   if(c.height!==bh)c.height=bh;
   const fc=c.getContext('2d');
   if(!fc)return null;
   const sx=(wx/V3_W)*srcImg.naturalWidth;
   const sy=((wy+10.4)/V3_H)*srcImg.naturalHeight;
   const sw=(ww/V3_W)*srcImg.naturalWidth;
   const sh=(wh/V3_H)*srcImg.naturalHeight;
   fc.setTransform(1,0,0,1,0,0);
   fc.imageSmoothingEnabled=true;
   fc.imageSmoothingQuality='high';
   fc.clearRect(0,0,bw,bh);
   fc.drawImage(srcImg,sx,sy,sw,sh,0,0,bw,bh);
   novaEyeForeBuf=c;novaEyeForeScale=sc;novaEyeForeImgRef=srcImg;
   return c;
 }
 function novaClosure(dt){
   // Asymmetric Luna-grade timing: ~84ms close, ~36ms hold, ~128ms reopen (248ms total)
   if(dt<0||dt>=0.248)return 0;
   if(dt<0.084)return smooth(dt/0.084);
   if(dt<0.120)return 1;
   return 1-smooth((dt-0.120)/0.128);
 }
 function blinkNovaEyes(g,amount,srcImg){
   if(amount<=0.006)return;
   const p=amount>1?1:amount;
   // Crisp inflection centered at p0=0.575: strongly convex for 0.20..0.50 (top_sag<=-13px)
   // and cleanly concave for 0.65..1.00 (top_sag>=+4.7px) — ZERO ruler at 0.50 or 0.65!
   const pc=Math.pow(p,0.85);
   const s0=1/(1+Math.exp(24.0*0.575)),s1=1/(1+Math.exp(-24.0*0.425));
   const sig=(1/(1+Math.exp(-24.0*(p-0.575)))-s0)/(s1-s0);
   const pm=0.38*p+0.62*sig;
   // Strictly opaque lower eyelid rises cleanly for p>0.755 so 0.35..0.75 stay 100%
   // untouched (lowerIrisGhostDiff=0) while 0.85..1.00 seal cleanly with zero residual.
   const q=smooth((p-0.755)/0.105);
   const lashLen=smooth((p-0.64)/0.28);
   g.save();
   for(let si=0;si<novaEyeShapes.length;si++){
     const s=novaEyeShapes[si];
     g.save();g.clip(s.clip);
     const rx=s.rect[0],ry=s.rect[1],rw=s.rect[2],rh=s.rect[3];
     const ax=s.open[0]+(s.shut[0]-s.open[0])*pc,ay=s.open[1]+(s.shut[1]-s.open[1])*pc;
     const bx=s.open[2]+(s.shut[2]-s.open[2])*pm,by=s.open[3]+(s.shut[3]-s.open[3])*pm;
     const cx=s.open[4]+(s.shut[4]-s.open[4])*pm,cy=s.open[5]+(s.shut[5]-s.open[5])*pm;
     const dx=s.open[6]+(s.shut[6]-s.open[6])*pc,dy=s.open[7]+(s.shut[7]-s.open[7])*pc;
     const thick=s.wide+(s.narrow-s.wide)*p;
     // 1. 100% OPAQUE pure #ffffff descending upper eyelid curtain (clean flat manga skin)
     g.globalAlpha=1;
     g.fillStyle='#ffffff';
     g.beginPath();
     g.moveTo(rx,ry);g.lineTo(rx+rw,ry);g.lineTo(rx+rw,dy+2);
     g.lineTo(dx,dy);g.bezierCurveTo(cx,cy+thick*0.40,bx,by+thick*0.40,ax,ay);
     g.lineTo(rx,ay+2);g.closePath();
     g.fill();
     // 2. 100% OPAQUE pure #ffffff rising lower eyelid curtain (zero translucent iris veil!)
     if(q>0.001){
       const lax=s.bot[0]+(ax-s.bot[0])*q,lay=s.bot[1]+(ay-s.bot[1])*q;
       const lbx=s.bot[2]+(bx-s.bot[2])*q,lby=s.bot[3]+(by-s.bot[3])*q;
       const lcx=s.bot[4]+(cx-s.bot[4])*q,lcy=s.bot[5]+(cy-s.bot[5])*q;
       const ldx=s.bot[6]+(dx-s.bot[6])*q,ldy=s.bot[7]+(dy-s.bot[7])*q;
       g.beginPath();
       g.moveTo(rx,ry+rh);g.lineTo(rx+rw,ry+rh);g.lineTo(rx+rw,ldy-1);
       g.lineTo(ldx,ldy);g.bezierCurveTo(lcx,lcy-thick*0.24,lbx,lby-thick*0.24,lax,lay);
       g.lineTo(rx,lay-1);g.closePath();
       g.fill();
     }
     // 3. 100% OPAQUE tapered curved manga lash stroke
     g.fillStyle='#09090b';
     g.beginPath();
     g.moveTo(ax,ay);
     g.bezierCurveTo(bx,by-thick*0.56,cx,cy-thick*0.52,dx,dy);
     g.bezierCurveTo(cx,cy+thick*0.58,bx,by+thick*0.56,ax,ay);
     g.closePath();
     g.fill();
     // 4. Sleek tangential outer lash accents (fine tapered tips along outer tail)
     if(lashLen>0.04){
       for(let li=0;li<s.lash.length;li++){
         const lsh=s.lash[li],u=lsh[0],tx=lsh[1]*lashLen,ty=lsh[2]*lashLen,inv=1-u;
         const xx=ax*inv*inv*inv+3*bx*u*inv*inv+3*cx*u*u*inv+dx*u*u*u;
         const yy=ay*inv*inv*inv+3*by*u*inv*inv+3*cy*u*u*inv+dy*u*u*u+thick*0.10;
         const dir=tx<0?-1:1;
         g.beginPath();
         g.moveTo(xx-dir*0.9,yy-0.75);
         g.quadraticCurveTo(xx+tx*0.55,yy+ty*0.60-0.25,xx+tx,yy+ty);
         g.quadraticCurveTo(xx+tx*0.50,yy+ty*0.55+0.55,xx+dir*0.8,yy+0.75);
         g.closePath();g.fill();
       }
     }
     g.restore();
   }
   // Seam-matched 100% opaque descending wipe over the protruding right outer wing strictly
   // inside the vertical hair strand interior (x=422.4..436.6, zero border pixels touched).
   const wingCov=smooth((p-0.05)/0.25);
   if(wingCov>0.01){
     const patch=ensureNovaEyeFore(srcImg||image);
     if(patch){
       const wx=novaRightWingBox[0],wy=novaRightWingBox[1],ww=novaRightWingBox[2],wh=novaRightWingBox[3];
       const ch=wh*wingCov;
       g.save();
       g.beginPath();g.rect(wx,wy,ww,ch);g.clip();
       g.globalAlpha=1;
       g.drawImage(patch,0,0,patch.width,patch.height,wx,wy,ww,wh);
       g.restore();
     }
   }
   g.restore();
 }

 // ==========================================================================
 // Continuous 2D Affine Triangle Mesh Warp engine for Nova right & left hair
 // (ZERO horizontal slices, ZERO dashed diagonal strands, ZERO vertical seam)
 // ==========================================================================
 function drawAffineTri(g,img,sx0,sy0,sx1,sy1,sx2,sy2,dx0,dy0,dx1,dy1,dx2,dy2){
   const det=(sx1-sx0)*(sy2-sy0)-(sx2-sx0)*(sy1-sy0);
   if(Math.abs(det)<1e-6)return;
   const inv=1/det;
   const a=((dx1-dx0)*(sy2-sy0)-(dx2-dx0)*(sy1-sy0))*inv;
   const b=((dy1-dy0)*(sy2-sy0)-(dy2-dy0)*(sy1-sy0))*inv;
   const c=((sx1-sx0)*(dx2-dx0)-(sx2-sx0)*(dx1-dx0))*inv;
   const d=((sx1-sx0)*(dy2-dy0)-(sx2-sx0)*(dy1-dy0))*inv;
   const e=dx0-a*sx0-c*sy0;
   const f=dy0-b*sx0-d*sy0;
   const cx=(dx0+dx1+dx2)/3,cy=(dy0+dy1+dy2)/3;
   const ex0=dx0-cx,ey0=dy0-cy,l0=Math.hypot(ex0,ey0)||1;
   const ex1=dx1-cx,ey1=dy1-cy,l1=Math.hypot(ex1,ey1)||1;
   const ex2=dx2-cx,ey2=dy2-cy,l2=Math.hypot(ex2,ey2)||1;
   const pad=0.45;
   g.save();
   g.beginPath();
   g.moveTo(dx0+ex0/l0*pad,dy0+ey0/l0*pad);
   g.lineTo(dx1+ex1/l1*pad,dy1+ey1/l1*pad);
   g.lineTo(dx2+ex2/l2*pad,dy2+ey2/l2*pad);
   g.closePath();
   g.clip();
   g.transform(a,b,c,d,e,f);
   g.drawImage(img,0,0);
   g.restore();
 }
 function buildNovaHairSprite(srcImg,x0,y0,w,h,cols,rows,clipPath,minAreaBig,maxStarBox,srcC,matC,matteSkipTop){
   const bw=Math.max(1,Math.round(w*v3Scale)),bh=Math.max(1,Math.round(h*v3Scale));
   if(srcC.width!==bw)srcC.width=bw;
   if(srcC.height!==bh)srcC.height=bh;
   if(matC.width!==bw)matC.width=bw;
   if(matC.height!==bh)matC.height=bh;
   const sc=srcC.getContext('2d'),mc=matC.getContext('2d');
   if(!sc||!mc)return null;
   sc.setTransform(1,0,0,1,0,0);
   sc.imageSmoothingEnabled=true;
   sc.imageSmoothingQuality='high';
   sc.clearRect(0,0,bw,bh);
   sc.save();
   if(clipPath){
     sc.scale(v3Scale,v3Scale);
     sc.translate(-x0,-y0);
     sc.clip(clipPath);
     sc.drawImage(srcImg,0,0,srcImg.naturalWidth,srcImg.naturalHeight,0,0,V3_W,V3_H);
   }else{
     sc.drawImage(srcImg,0,0,srcImg.naturalWidth,srcImg.naturalHeight,-x0*v3Scale,-y0*v3Scale,V3_W*v3Scale,V3_H*v3Scale);
   }
   sc.restore();

   let img;
   try{img=sc.getImageData(0,0,bw,bh)}catch{return null}
   const d=img.data,total=bw*bh;
   const lum=new Uint8Array(total),bin=new Uint8Array(total),vis=new Uint8Array(total);
   const keep=new Uint8Array(total),star=new Uint8Array(total);
   for(let i=0;i<total;i++){
     const p=i<<2;
     if(d[p+3]<16)continue;
     const r=d[p],g=d[p+1],b=d[p+2];
     const v=r>=g?(r>=b?r:b):(g>=b?g:b);
     lum[i]=v;
     if(v>=16)bin[i]=1;
   }

   // Star-proof 8-connected BFS: only bright compact components (maxv>=90) are stars/dots;
   // dim anti-aliased hair fringe specks (<90) are NEVER guarded so 0 holes are cut into thin wisps.
   const q=new Int32Array(total);
   const s2=v3Scale*v3Scale;
   const areaBig=Math.round(minAreaBig*s2);
   const areaThin=Math.round(45*s2);
   const minSpan=Math.round(24*v3Scale);
   const starBox=Math.round(maxStarBox*v3Scale);
   const minStarPx=Math.max(3,Math.round(1.5*s2));
   for(let i=0;i<total;i++){
     if(!bin[i]||vis[i])continue;
     let head=0,tail=0;
     vis[i]=1;q[tail++]=i;
     let minx=bw,maxx=0,miny=bh,maxy=0,maxv=0;
     while(head<tail){
       const idx=q[head++];
       const cy=(idx/bw)|0,cx=idx-cy*bw;
       if(cx<minx)minx=cx;if(cx>maxx)maxx=cx;
       if(cy<miny)miny=cy;if(cy>maxy)maxy=cy;
       if(lum[idx]>maxv)maxv=lum[idx];
       const y0i=cy>0?cy-1:0,y1i=cy+1<bh?cy+1:bh-1;
       const x0i=cx>0?cx-1:0,x1i=cx+1<bw?cx+1:bw-1;
       for(let ny=y0i;ny<=y1i;ny++){
         const row=ny*bw;
         for(let nx=x0i;nx<=x1i;nx++){
           const ni=row+nx;
           if(bin[ni]&&!vis[ni]){vis[ni]=1;q[tail++]=ni}
         }
       }
     }
     const cw=maxx-minx+1,ch=maxy-miny+1;
     const longS=cw>=ch?cw:ch,shortS=cw>=ch?ch:cw;
     const isCompactStar=tail<areaBig&&cw<=starBox&&ch<=starBox&&(longS/(shortS||1))<2.4;
     const isHair=!isCompactStar&&(tail>=areaBig||(tail>=areaThin&&longS>=minSpan&&(longS/(shortS||1))>=2.4));
     if(isHair){
       for(let k=0;k<tail;k++)keep[q[k]]=1;
     }else if(maxv>=90&&tail>=minStarPx){
       for(let k=0;k<tail;k++)star[q[k]]=1;
     }
   }

   // 2px star guard strictly around real bright stars & stardust dots
   const sgR=Math.max(1,Math.round(1.8*v3Scale));
   const starGuard=new Uint8Array(total);
   for(let y=0;y<bh;y++){
     const row=y*bw,y0i=y-sgR>0?y-sgR:0,y1i=y+sgR<bh?y+sgR:bh-1;
     for(let x=0;x<bw;x++){
       if(!star[row+x])continue;
       const x0i=x-sgR>0?x-sgR:0,x1i=x+sgR<bw?x+sgR:bw-1;
       for(let ny=y0i;ny<=y1i;ny++){
         const nr=ny*bw;
         for(let nx=x0i;nx<=x1i;nx++)starGuard[nr+nx]=1;
       }
     }
   }

   // Dilated pure #000000 matte (2px) & crisp 1.5px-rim hair sprite (full native RGB, zero holes!)
   const matR=Math.max(2,Math.round(2.0*v3Scale));
   const rimR=Math.max(1,Math.round(1.5*v3Scale));
   const skipMatY=Math.round((matteSkipTop||0)*v3Scale);
   const dilMat=new Uint8Array(total),dilRim=new Uint8Array(total);
   for(let y=0;y<bh;y++){
     const row=y*bw;
     for(let x=0;x<bw;x++){
       if(!keep[row+x])continue;
       if(y>=skipMatY){
         const my0=y-matR>skipMatY?y-matR:skipMatY,my1=y+matR<bh?y+matR:bh-1;
         const mx0=x-matR>0?x-matR:0,mx1=x+matR<bw?x+matR:bw-1;
         for(let ny=my0;ny<=my1;ny++){
           const nr=ny*bw;
           for(let nx=mx0;nx<=mx1;nx++){
             if(!starGuard[nr+nx])dilMat[nr+nx]=1;
           }
         }
       }
       const ry0=y-rimR>0?y-rimR:0,ry1=y+rimR<bh?y+rimR:bh-1;
       const rx0=x-rimR>0?x-rimR:0,rx1=x+rimR<bw?x+rimR:bw-1;
       for(let ny=ry0;ny<=ry1;ny++){
         const nr=ny*bw;
         for(let nx=rx0;nx<=rx1;nx++){
           if(!starGuard[nr+nx])dilRim[nr+nx]=1;
         }
       }
     }
   }

   const matImg=mc.createImageData(bw,bh);
   const md=matImg.data;
   const cellMask=new Uint8Array(cols*rows);
   for(let y=0;y<bh;y++){
     const row=y*bw;
     const gr=Math.min(rows-1,(y*rows/bh)|0);
     for(let x=0;x<bw;x++){
       const i=row+x,p=i<<2;
       if(dilMat[i]){
         md[p]=0;md[p+1]=0;md[p+2]=0;md[p+3]=255;
       }else{
         md[p+3]=0;
       }
       if(dilRim[i]){
         // Keep pure black exterior transparent so overlapping triangle clips never bite thin strands
         d[p+3]=lum[i]>=4?255:0;
         const gc=Math.min(cols-1,(x*cols/bw)|0);
         cellMask[gr*cols+gc]=1;
       }else{
         d[p+3]=0;
       }
     }
   }
   sc.putImageData(img,0,0);
   mc.putImageData(matImg,0,0);
   return cellMask;
 }

 // Right outer ponytail mesh (10x18 grid, x=696..864, y=200..960, >6px clear of body/sleeve)
 const NOVA_X0=696,NOVA_Y0=200,NOVA_W=168,NOVA_H=760,NOVA_MC=10,NOVA_MR=18;
 const novaRVX=new Float32Array((NOVA_MC+1)*(NOVA_MR+1));
 const novaRVY=new Float32Array((NOVA_MC+1)*(NOVA_MR+1));
 let novaOuterSrc=null,novaOuterMatte=null,novaOuterCells=null,novaOuterScale=0,novaOuterImgRef=null;

 function ensureNovaOuter(srcImg){
   if(!srcImg||!srcImg.naturalWidth)return false;
   if(novaOuterSrc&&novaOuterMatte&&novaOuterCells&&novaOuterScale===v3Scale&&novaOuterImgRef===srcImg)return true;
   const srcC=novaOuterSrc||document.createElement('canvas');
   const matC=novaOuterMatte||document.createElement('canvas');
   const cells=buildNovaHairSprite(srcImg,NOVA_X0,NOVA_Y0,NOVA_W,NOVA_H,NOVA_MC,NOVA_MR,null,320,32,srcC,matC);
   if(!cells)return false;
   novaOuterSrc=srcC;novaOuterMatte=matC;novaOuterCells=cells;
   novaOuterScale=v3Scale;novaOuterImgRef=srcImg;
   return true;
 }
 function evalNovaGroupSwayX(u,phase,amp,freqMul){
   if(u<=0)return 0;
   const tt=debugMode?debugWind:t;
   const gust=1.0+0.16*Math.sin(0.58*tt+phase*0.3)+0.07*Math.sin(0.92*tt+0.4+phase*0.5);
   const f=1.42*freqMul;
   const wave=0.5+0.5*(0.70*Math.sin(tt*f-phase-u*2.2)+0.22*Math.sin(tt*f*1.56-phase*1.3-u*3.3)+0.08*Math.cos(tt*0.64+phase));
   return Math.max(0,gust*power*amp*Math.pow(u,1.20)*wave);
 }
 function paintNovaOuterHair(g,srcImg){
   if(!ensureNovaOuter(srcImg))return;
   // 1. Pure #000000 matte strictly on static mobile outer hair pixels (stars untouched)
   g.drawImage(novaOuterMatte,NOVA_X0,NOVA_Y0,NOVA_W,NOVA_H);

   // 2. Compute smooth 11x19 deformed mesh vertices with C1 smoothstep weight w(x,y)
   const stride=NOVA_MC+1;
   for(let r=0;r<=NOVA_MR;r++){
     const sy=NOVA_Y0+(r/NOVA_MR)*NOVA_H;
     const topEnv=smooth((sy-215)/70);
     const w1=(1-smooth((sy-445)/115))*topEnv;
     const w3=smooth((sy-685)/115);
     const w2=Math.max(0,topEnv-w1-w3);
     const u1=smooth((sy-225)/255);
     const u2=smooth((sy-375)/385);
     const u3=smooth((sy-530)/420);
     const swxBase=w1*evalNovaGroupSwayX(u1,0.00,16.5,1.06)
                  +w2*evalNovaGroupSwayX(u2,0.85,21.0,1.00)
                  +w3*evalNovaGroupSwayX(u3,1.75,21.5,0.94);
     const swyBase=w1*evalWindV3(u1,0.35,3.2,1.20,1.05)
                  +w2*evalWindV3(u2,1.20,3.8,1.20,1.00)
                  +w3*evalWindV3(u3,2.05,4.2,1.20,0.96);
     for(let c=0;c<=NOVA_MC;c++){
       const sx=NOVA_X0+(c/NOVA_MC)*NOVA_W;
       // Smooth organic boundary transition w(x) from x=696 (0.0) to x=768 (1.0) — zero vertical kink!
       const wx=smooth((sx-NOVA_X0)/72);
       const vi=r*stride+c;
       novaRVX[vi]=sx+swxBase*wx;
       novaRVY[vi]=sy+swyBase*wx;
     }
   }

   // 3. Render continuous 2D affine triangle mesh directly onto #actor at full native 2K sharpness
   const sw=novaOuterSrc.width,sh=novaOuterSrc.height;
   for(let r=0;r<NOVA_MR;r++){
     const sv0=(r/NOVA_MR)*sh,sv1=((r+1)/NOVA_MR)*sh;
     const r0=r*stride,r1=(r+1)*stride;
     for(let c=0;c<NOVA_MC;c++){
       if(!novaOuterCells[r*NOVA_MC+c])continue;
       const su0=(c/NOVA_MC)*sw,su1=((c+1)/NOVA_MC)*sw;
       const i00=r0+c,i10=r0+c+1,i01=r1+c,i11=r1+c+1;
       drawAffineTri(g,novaOuterSrc,su0,sv0,su1,sv0,su1,sv1,
         novaRVX[i00],novaRVY[i00],novaRVX[i10],novaRVY[i10],novaRVX[i11],novaRVY[i11]);
       drawAffineTri(g,novaOuterSrc,su0,sv0,su1,sv1,su0,sv1,
         novaRVX[i00],novaRVY[i00],novaRVX[i11],novaRVY[i11],novaRVX[i01],novaRVY[i01]);
     }
   }
 }

 // Left hanging cheek-lock mesh (6x10 grid, x=122..264, y=460..628, strictly clear of cheek, shoulder & stars)
 const NOVAL_X0=122,NOVAL_Y0=460,NOVAL_W=142,NOVAL_H=168,NOVAL_MC=6,NOVAL_MR=10;
 const novaLeftClip=new Path2D('M122 460 L215 460 L221 482 L226 498 L236 514 L250 524 L264 534 L264 628 L122 628 Z');
 const novaLVX=new Float32Array((NOVAL_MC+1)*(NOVAL_MR+1));
 const novaLVY=new Float32Array((NOVAL_MC+1)*(NOVAL_MR+1));
 let novaLeftSrc=null,novaLeftMatte=null,novaLeftCells=null,novaLeftScale=0,novaLeftImgRef=null;

 function ensureNovaLeft(srcImg){
   if(!srcImg||!srcImg.naturalWidth)return false;
   if(novaLeftSrc&&novaLeftMatte&&novaLeftCells&&novaLeftScale===v3Scale&&novaLeftImgRef===srcImg)return true;
   const srcC=novaLeftSrc||document.createElement('canvas');
   const matC=novaLeftMatte||document.createElement('canvas');
   const cells=buildNovaHairSprite(srcImg,NOVAL_X0,NOVAL_Y0,NOVAL_W,NOVAL_H,NOVAL_MC,NOVAL_MR,novaLeftClip,260,40,srcC,matC,20);
   if(!cells)return false;
   novaLeftSrc=srcC;novaLeftMatte=matC;novaLeftCells=cells;
   novaLeftScale=v3Scale;novaLeftImgRef=srcImg;
   return true;
 }
 function paintNovaLeftHair(g,srcImg){
   if(!ensureNovaLeft(srcImg))return;
   // 1. Pure #000000 matte strictly inside clip & below static root (cheek/shoulder/stars untouched)
   g.save();
   g.clip(novaLeftClip);
   g.drawImage(novaLeftMatte,NOVAL_X0,NOVAL_Y0,NOVAL_W,NOVAL_H);
   g.restore();

   // 2. Compute smooth 7x11 deformed mesh vertices (delicate ~38% amplitude, outward left sway)
   const stride=NOVAL_MC+1;
   for(let r=0;r<=NOVAL_MR;r++){
     const sy=NOVAL_Y0+(r/NOVAL_MR)*NOVAL_H;
     const u=smooth((sy-468)/150);
     const swx=-evalNovaGroupSwayX(u,2.45,7.8,0.92);
     const swy=evalWindV3(u,2.85,1.6,1.20,0.95);
     for(let c=0;c<=NOVAL_MC;c++){
       const sx=NOVAL_X0+(c/NOVAL_MC)*NOVAL_W;
       // Keep cheek border anchored (0.0) in upper-right corner (y<520, x>200)
       const cheekLock=1-smooth((sx-195)/38)*(1-smooth((sy-512)/28));
       const w=u*cheekLock;
       const vi=r*stride+c;
       novaLVX[vi]=sx+swx*w;
       novaLVY[vi]=sy+swy*w;
     }
   }

   // 3. Render continuous 2D affine triangle mesh onto #actor
   const sw=novaLeftSrc.width,sh=novaLeftSrc.height;
   for(let r=0;r<NOVAL_MR;r++){
     const sv0=(r/NOVAL_MR)*sh,sv1=((r+1)/NOVAL_MR)*sh;
     const r0=r*stride,r1=(r+1)*stride;
     for(let c=0;c<NOVAL_MC;c++){
       if(!novaLeftCells[r*NOVAL_MC+c])continue;
       const su0=(c/NOVAL_MC)*sw,su1=((c+1)/NOVAL_MC)*sw;
       const i00=r0+c,i10=r0+c+1,i01=r1+c,i11=r1+c+1;
       drawAffineTri(g,novaLeftSrc,su0,sv0,su1,sv0,su1,sv1,
         novaLVX[i00],novaLVY[i00],novaLVX[i10],novaLVY[i10],novaLVX[i11],novaLVY[i11]);
       drawAffineTri(g,novaLeftSrc,su0,sv0,su1,sv1,su0,sv1,
         novaLVX[i00],novaLVY[i00],novaLVX[i11],novaLVY[i11],novaLVX[i01],novaLVY[i01]);
     }
   }
 }
 function ensureV3Grads(g,rig){
   if(!hairEdgeFade&&hairCtx&&rig.id!=='nova'){
     // Full-width horizontal mask: opaque 0..780, smooth fade 780..860 (never applied to nova)
     const ef=hairCtx.createLinearGradient(0,0,V3_W,0);
     ef.addColorStop(0,'rgba(0,0,0,1)');
     ef.addColorStop(780/V3_W,'rgba(0,0,0,1)');
     ef.addColorStop(826/V3_W,'rgba(0,0,0,0.42)');
     ef.addColorStop(860/V3_W,'rgba(0,0,0,0)');
     ef.addColorStop(1,'rgba(0,0,0,0)');
     hairEdgeFade=ef;
   }
   for(let i=0;i<rig.zones.length;i++){
     const z=rig.zones[i];
     if(!z.fadeGrad&&hairCtx){
       // Full-height vertical mask with wide multi-stop root & lower-tail feathering
       const gr=hairCtx.createLinearGradient(0,z.y0,0,z.y1);
       const span=Math.max(1,z.y1-z.y0);
       const r0=Math.max(0,Math.min(0.90,(z.rootY-z.y0)/span));
       const r1=Math.max(r0+0.02,Math.min(0.95,(z.fadeEnd-z.y0)/span));
       gr.addColorStop(0,'rgba(0,0,0,0)');
       gr.addColorStop(r0,'rgba(0,0,0,0)');
       gr.addColorStop(r0+(r1-r0)*0.33,'rgba(0,0,0,0.28)');
       gr.addColorStop(r0+(r1-r0)*0.67,'rgba(0,0,0,0.72)');
       gr.addColorStop(r1,'rgba(0,0,0,1)');
       gr.addColorStop(1,'rgba(0,0,0,1)');
       z.fadeGrad=gr;
     }
   }
 }
 function evalWindV3(u,phase,amp,exp=1.55,gustMul=1.0){
   if(u<=0)return 0;
   const tt=debugMode?debugWind:t;
   const freq=gustMul>1.05?1.68:1.42;
   const gust=(1.0+0.18*Math.sin(0.62*tt)+0.09*Math.sin(0.95*tt+0.4))*gustMul;
   const wave=gustMul>1.05
     ? (0.68*Math.sin(tt*freq-phase-u*2.5)+0.26*Math.sin(tt*(freq*1.62)-phase*1.4-u*3.8)+0.10*Math.cos(tt*0.68+phase))
     : (0.70*Math.sin(tt*freq-phase-u*2.1)+0.24*Math.sin(tt*(freq*1.58)-phase*1.4-u*3.2)+0.08*Math.cos(tt*0.62+phase));
   return gust*power*amp*Math.pow(u,exp)*wave;
 }
 function paintV3Strands(g,rig){
   const list=rig.strands;
   if(!list||!list.length)return;
   g.save();
   g.lineJoin='round';
   g.lineCap='round';
   for(let si=0;si<list.length;si++){
     const s=list[si];
     const x0=s[0],y0=s[1],c1x=s[2],c1y=s[3],c2x=s[4],c2y=s[5],x1=s[6],y1=s[7];
     const maxW=s[8],ampX=s[9],ampY=s[10],phase=s[11],dir=s[12];
     const steps=10;
     for(let i=0;i<=steps;i++){
       const u=i/steps,inv=1-u;
       const bx=inv*inv*inv*x0+3*inv*inv*u*c1x+3*inv*u*u*c2x+u*u*u*x1;
       const by=inv*inv*inv*y0+3*inv*inv*u*c1y+3*inv*u*u*c2y+u*u*u*y1;
       const dx=evalWindV3(u,phase,ampX,1.15,1.25)*dir;
       const dy=evalWindV3(u,phase+0.55,ampY,1.15,1.20);
       strandX[i]=bx+dx;strandY[i]=by+dy;
     }
     for(let i=0;i<=steps;i++){
       const i0=i>0?i-1:0,i1=i<steps?i+1:steps;
       const tx=strandX[i1]-strandX[i0],ty=strandY[i1]-strandY[i0];
       const len=Math.hypot(tx,ty)||1;
       strandNX[i]=-ty/len;strandNY[i]=tx/len;
     }
     g.beginPath();
     for(let i=0;i<=steps;i++){
       const u=i/steps;
       const hw=maxW*0.5*Math.pow(1-u,0.85)*smooth(u/0.12);
       const px=strandX[i]+strandNX[i]*hw,py=strandY[i]+strandNY[i]*hw;
       if(i===0)g.moveTo(px,py);else g.lineTo(px,py);
     }
     for(let i=steps;i>=0;i--){
       const u=i/steps;
       const hw=maxW*0.5*Math.pow(1-u,0.85)*smooth(u/0.12);
       g.lineTo(strandX[i]-strandNX[i]*hw,strandY[i]-strandNY[i]*hw);
     }
     g.closePath();
     g.fillStyle='#ffffff';
     g.strokeStyle='#09090b';
     g.lineWidth=1.15;
     g.fill();
     g.stroke();
   }
   g.restore();
 }
 function clearZoneSrcs(){
   for(const id of ['nova']){
     const rg=V3_RIGS[id];
     if(!rg)continue;
     for(let i=0;i<rg.zones.length;i++){
       const z=rg.zones[i];
       z.srcBuf=null;z.srcScale=0;z.srcImgRef=null;
     }
   }
   novaOuterSrc=null;novaOuterMatte=null;novaOuterCells=null;novaOuterScale=0;novaOuterImgRef=null;
   novaLeftSrc=null;novaLeftMatte=null;novaLeftCells=null;novaLeftScale=0;novaLeftImgRef=null;
   novaEyeForeBuf=null;novaEyeForeScale=0;novaEyeForeImgRef=null;
 }
 function ensureZoneSrc(z,srcImg){
   if(!srcImg||!srcImg.naturalWidth)return null;
   const sw=z.x1-z.x0,totH=z.y1-z.y0;
   const bw=Math.max(1,Math.round(sw*v3Scale)),bh=Math.max(1,Math.round(totH*v3Scale));
   if(z.srcBuf&&z.srcBuf.width===bw&&z.srcBuf.height===bh&&z.srcScale===v3Scale&&z.srcImgRef===srcImg){
     return z.srcBuf;
   }
   const c=z.srcBuf||document.createElement('canvas');
   if(c.width!==bw)c.width=bw;
   if(c.height!==bh)c.height=bh;
   const sc=c.getContext('2d');
   if(!sc)return null;
   sc.setTransform(v3Scale,0,0,v3Scale,0,0);
   sc.imageSmoothingEnabled=true;
   sc.imageSmoothingQuality='high';
   sc.clearRect(0,0,sw,totH);
   sc.save();
   sc.translate(-z.x0,-z.y0);
   sc.clip(z.clipPath);
   sc.drawImage(srcImg,0,0,srcImg.naturalWidth,srcImg.naturalHeight,0,0,V3_W,V3_H);
   sc.restore();
   z.srcBuf=c;z.srcScale=v3Scale;z.srcImgRef=srcImg;
   return c;
 }
 function paintV3Hair(g,rig,srcImg){
   if(!srcImg||!srcImg.naturalWidth||!hairCtx)return;
   ensureV3Grads(g,rig);
   for(let zi=0;zi<rig.zones.length;zi++){
     const z=rig.zones[zi];
     const zSrc=ensureZoneSrc(z,srcImg);
     if(!zSrc)continue;
     const sw=z.x1-z.x0,totH=z.y1-z.y0,sliceH=totH/z.slices;
     // 1. Draw pure OLED #000000 matte strictly below fadeEnd inside clipped zone (zero root/tail ghosting)
     g.save();
     g.clip(z.clipPath);
     g.fillStyle=black;
     g.fillRect(z.x0,z.fadeEnd,sw,z.y1-z.fadeEnd);
     g.restore();

     // 2. Render warped pre-masked hair slices onto isolated hi-res scratch canvas (zero sleeve/shoulder leak)
     hairCtx.save();
     hairCtx.setTransform(v3Scale,0,0,v3Scale,0,0);
     hairCtx.clearRect(z.x0-52,z.y0-20,sw+104,totH+40);
     hairCtx.beginPath();
     hairCtx.rect(z.x0-52,z.y0-10,sw+104,totH+20);
     hairCtx.clip();
     for(let i=0;i<z.slices;i++){
       const sy=z.y0+i*sliceH;
       // Strictly zero motion inside [rootY .. fadeEnd] so root blends seamlessly with static crown
       const u=sy<=z.fadeEnd?0:smooth((sy-z.fadeEnd)/(z.y1-z.fadeEnd));
       const rawDx=evalWindV3(u,z.phase,z.ampX,z.exp,z.gustMul);
       const dx=(z.outward?Math.max(0,rawDx*0.55+z.ampX*0.45*Math.pow(u,z.exp)*power):rawDx)*z.dir;
       const dy=evalWindV3(u,z.phase+0.55,z.ampY,z.exp,z.gustMul);
       hairCtx.drawImage(zSrc,0,(i*sliceH)*v3Scale,sw*v3Scale,(sliceH+0.35)*v3Scale,z.x0+dx,sy+dy,sw,sliceH+0.5);
     }
     // Optional delicate wisps (kept empty on nova for pure OLED #000000 gaps)
     if(z.wisps.length){
       hairCtx.lineCap='round';
       for(let wi=0;wi<z.wisps.length;wi++){
         const w=z.wisps[wi];
         const d1=evalWindV3(0.45,z.phase+wi*0.4,z.ampX,z.exp,z.gustMul)*z.dir;
         const d2=evalWindV3(0.95,z.phase+wi*0.6,z.ampX*1.25,z.exp,z.gustMul)*z.dir;
         hairCtx.beginPath();
         hairCtx.moveTo(w[0],w[1]);
         hairCtx.bezierCurveTo(w[2]+d1*0.6,w[3],w[4]+d1,w[5],w[6]+d2,w[7]);
         hairCtx.strokeStyle='rgba(255,255,255,0.36)';
         hairCtx.lineWidth=w[8];
         hairCtx.stroke();
       }
     }
     // 3. Apply full-bounds root feather strictly inside hairBuf (hairEdgeFade disabled on nova)
     hairCtx.globalCompositeOperation='destination-in';
     hairCtx.fillStyle=z.fadeGrad;
     hairCtx.fillRect(0,0,V3_W,V3_H);
     if(rig.id!=='nova'&&!z.noEdgeFade&&z.x1>=860&&hairEdgeFade){
       hairCtx.fillStyle=hairEdgeFade;
       hairCtx.fillRect(0,0,V3_W,V3_H);
     }
     hairCtx.restore();

     // 4. Composite clean feathered hair back onto #actor inside z.clipPath (source coords in raw hairBuf pixels)
     g.save();
     g.clip(z.clipPath);
     g.drawImage(hairBuf,z.x0*v3Scale,z.y0*v3Scale,sw*v3Scale,totH*v3Scale,z.x0,z.y0,sw,totH);
     g.restore();
   }
 }
 function blinkV3Eyes(g,rig,amount){
   if(amount<=0.006)return;
   const p=amount>1?1:amount;
   for(let si=0;si<rig.eyes.length;si++){
     const e=rig.eyes[si];
     const bx=e.box[0],by=e.box[1],bw=e.box[2],bh=e.box[3];
     if(!e.grad){
       const gr=g.createLinearGradient(0,Math.min(e.open[3],e.open[5]),0,Math.max(e.shut[3],e.shut[5])+18);
       gr.addColorStop(0,'rgba(244,244,247,0.92)');
       gr.addColorStop(0.45,'#f8f8fa');
       gr.addColorStop(1,'#ffffff');
       e.grad=gr;
     }
     for(let i=0;i<8;i++)eyePts[i]=e.open[i]+(e.shut[i]-e.open[i])*p;
     const ax=eyePts[0],ay=eyePts[1],b1x=eyePts[2],b1y=eyePts[3],c1x=eyePts[4],c1y=eyePts[5],dx=eyePts[6],dy=eyePts[7];
     const thick=e.wide+(e.narrow-e.wide)*p;
     if(e.fullLid){
       const arch=Math.sin(Math.PI*p)*7.5;
       const lb1y=b1y-arch,lc1y=c1y-arch;
       if(!e.lidGrad){
         const lg=g.createLinearGradient(0,by,0,by+bh*0.45);
         lg.addColorStop(0,'#f7f7fa');
         lg.addColorStop(1,'#ffffff');
         e.lidGrad=lg;
       }
       g.save();
       // Full-eye clip strictly below eyebrow: covers original upper lash & lower lash ticks cleanly
       g.clip(e.clipPath);
       g.globalAlpha=smooth(p/0.14);
       g.fillStyle=e.lidGrad;
       g.beginPath();
       g.moveTo(bx,by);
       g.lineTo(bx+bw,by);
       g.lineTo(bx+bw,dy+2);
       g.lineTo(dx+2,dy+2);
       g.bezierCurveTo(c1x,lc1y+thick*0.42,b1x,lb1y+thick*0.42,ax-2,ay+2);
       g.lineTo(bx,ay+2);
       g.closePath();
       g.fill();
       if(p>0.50){
         g.globalAlpha=smooth((p-0.50)/0.28);
         g.fill(e.clipPath);
       }
       // Single smooth tapered anime lash curve pinching cleanly to both corners
       g.globalAlpha=smooth(p/0.14);
       g.fillStyle='#09090b';
       g.beginPath();
       g.moveTo(ax,ay);
       g.bezierCurveTo(b1x,lb1y-thick*0.58,c1x,lc1y-thick*0.58,dx,dy);
       g.bezierCurveTo(c1x,lc1y+thick*0.44,b1x,lb1y+thick*0.44,ax,ay);
       g.closePath();
       g.fill();
       // Delicate outer-corner flicks only (sweeping gently outward, zero spider-leg lower ticks)
       for(let li=0;li<e.lash.length;li++){
         const lsh=e.lash[li],u=lsh[0],tx=lsh[1],ty=lsh[2],inv=1-u;
         const xx=ax*inv*inv*inv+3*b1x*u*inv*inv+3*c1x*u*u*inv+dx*u*u*u;
         const yy=ay*inv*inv*inv+3*lb1y*u*inv*inv+3*lc1y*u*u*inv+dy*u*u*u;
         const nx=tx<0?0.45:-0.45;
         g.beginPath();
         g.moveTo(xx-nx*1.8,yy-1.1);
         g.quadraticCurveTo(xx+tx*0.55,yy+ty*0.65-0.4,xx+tx,yy+ty);
         g.quadraticCurveTo(xx+tx*0.50,yy+ty*0.55+0.9,xx+nx*1.2,yy+1.0);
         g.closePath();
         g.fill();
       }
       // Whisper-thin upper eyelid crease fading in as lid closes
       const crAlpha=smooth((p-0.35)/0.50)*0.34;
       if(crAlpha>0.01){
         g.globalAlpha=crAlpha;
         g.strokeStyle='rgba(50,48,56,1)';
         g.lineWidth=0.9;
         g.lineCap='round';
         const u0=0.22,i0=1-u0,u1=0.78,i1=1-u1;
         const x0=ax*i0*i0*i0+3*b1x*u0*i0*i0+3*c1x*u0*u0*i0+dx*u0*u0*u0;
         const y0=ay*i0*i0*i0+3*lb1y*u0*i0*i0+3*lc1y*u0*u0*i0+dy*u0*u0*u0-9;
         const x1=ax*i1*i1*i1+3*b1x*u1*i1*i1+3*c1x*u1*u1*i1+dx*u1*u1*u1;
         const y1=ay*i1*i1*i1+3*lb1y*u1*i1*i1+3*lc1y*u1*u1*i1+dy*u1*u1*u1-9;
         g.beginPath();
         g.moveTo(x0,y0);
         g.bezierCurveTo(b1x,lb1y-9,c1x,lc1y-9,x1,y1);
         g.stroke();
       }
       g.restore();
       continue;
     }
     g.save();
     // Strict eye-socket clip bounded on top by the upper lash curve (zero pixels painted into bangs)
     g.clip(e.socketClip);
     g.globalAlpha=smooth(p/0.16);
     g.fillStyle=e.grad;
     g.beginPath();
     g.moveTo(e.open[0]-3,e.open[1]+1);
     g.bezierCurveTo(e.open[2],e.open[3]-1,e.open[4],e.open[5]-1,e.open[6]+3,e.open[7]+1);
     g.lineTo(dx+4,dy+4);
     g.bezierCurveTo(c1x,c1y+thick*0.42,b1x,b1y+thick*0.42,ax-4,ay+4);
     g.closePath();g.fill();
     if(p>0.55){
       g.globalAlpha=smooth((p-0.55)/0.30);
       g.fill(e.socketClip);
     }
     // Upper/closing dark lash curve
     g.globalAlpha=smooth(p/0.15);
     g.fillStyle='#09090b';
     g.beginPath();
     g.moveTo(ax,ay);
     g.bezierCurveTo(b1x,b1y-thick*0.58,c1x,c1y-thick*0.54,dx,dy);
     g.bezierCurveTo(c1x,c1y+thick*0.58,b1x,b1y+thick*0.60,ax,ay);
     g.closePath();g.fill();
     // Outer lash flicks
     for(let li=0;li<e.lash.length;li++){
       const lsh=e.lash[li],u=lsh[0],tx=lsh[1],ty=lsh[2],inv=1-u;
       const xx=ax*inv*inv*inv+3*b1x*u*inv*inv+3*c1x*u*u*inv+dx*u*u*u;
       const yy=ay*inv*inv*inv+3*b1y*u*inv*inv+3*c1y*u*u*inv+dy*u*u*u+thick*0.22;
       g.beginPath();g.moveTo(xx-2.5,yy-1);
       g.quadraticCurveTo(xx+tx*0.52,yy+ty*0.66,xx+tx,yy+ty);
       g.quadraticCurveTo(xx+tx*0.45+1.5,yy+ty*0.36,xx+2.5,yy-1.2);
       g.fill();
     }
     // Subtle eyelid crease
     g.globalAlpha*=0.40;g.strokeStyle='#4a4850';g.lineWidth=1.0;
     g.beginPath();
     const i0=0.84,u0=0.16,i1=0.14,u1=0.86;
     g.moveTo(ax*i0*i0*i0+3*b1x*u0*i0*i0+3*c1x*u0*u0*i0+dx*u0*u0*u0,ay*i0*i0*i0+3*b1y*u0*i0*i0+3*c1y*u0*u0*i0+dy*u0*u0*u0-thick-5);
     g.bezierCurveTo(b1x,b1y-thick-5,c1x,c1y-thick-4,ax*i1*i1*i1+3*b1x*u1*i1*i1+3*c1x*u1*u1*i1+dx*u1*u1*u1,ay*i1*i1*i1+3*b1y*u1*i1*i1+3*c1y*u1*u1*i1+dy*u1*u1*u1-thick-3);
     g.stroke();
     g.restore();
     // Redraw bangs tips overlapping closed eyelid
     g.save();
     g.globalAlpha=smooth(p/0.22);
     g.lineCap='round';
     for(let fi=0;fi<e.fore.length;fi++){
       const f=e.fore[fi];
       g.strokeStyle=f[1];g.lineWidth=f[2];g.stroke(f[0]);
     }
     g.restore();
   }
 }
 function paintV3Sparkle(g,rig,blinkAmt){
   const vis=Math.max(0,1-blinkAmt*1.4);
   if(vis<=0.02)return;
   const clk=debugMode?0.9:clock;
   for(let i=0;i<rig.eyes.length;i++){
     const e=rig.eyes[i];
     const pulse=0.18+0.36*(0.5+0.5*Math.sin(clk*1.65+i*1.2));
     const sz=e.starSize*(0.92+0.20*pulse);
     g.save();
     g.globalAlpha=vis*pulse;
     g.drawImage(sparkleSprite,e.star[0]-sz*0.5,e.star[1]-sz*0.5,sz,sz);
     g.restore();
   }
 }
 function paintV3MoonSheen(g,rig,phaseOverride=-1){
   let p=phaseOverride;
   if(p<0){
     const period=8.5,activeWin=0.95;
     const cyc=(clock+2.1)%period;
     if(cyc>activeWin)return;
     p=cyc/activeWin;
   }
   if(p<0||p>1)return;
   const m=rig.moon;
   g.save();
   g.clip(rig.moonPath,'evenodd');
   const sx=m.cx-m.r*1.8+p*m.r*3.6;
   const gr=g.createLinearGradient(sx-12,m.cy-m.r,sx+12,m.cy+m.r);
   gr.addColorStop(0,'rgba(255,255,255,0)');
   gr.addColorStop(0.5,'rgba(255,255,255,0.44)');
   gr.addColorStop(1,'rgba(255,255,255,0)');
   g.fillStyle=gr;
   g.fillRect(m.cx-m.r-4,m.cy-m.r-4,m.r*2+8,m.r*2+8);
   g.restore();
 }
 function paintV3Rim(g,rig){
   if(!rig.rimPath||rig.id==='nova')return;
   const pulse=window.__kaseMeteorRim||0;
   if(pulse<=0.02)return;
   g.save();
   g.globalAlpha=Math.min(0.18,0.14*pulse);
   g.strokeStyle='#e8eeff';
   g.lineWidth=3.2;
   g.lineCap='round';
   g.stroke(rig.rimPath);
   g.restore();
 }
 function paintV3Frame(blinkAmt,sheenOverride=-1){
   if(!ready||!canvas.width||!isV3(activeChar))return;
   // Native animated nova_anim.webp handles blink + hair motion on GPU — bypass canvas blinkNovaEyes/hair to prevent double-blink!
   if(isNativeNovaAnim()){
     ctx.clearRect(0,0,V3_W,V3_H);
     return;
   }
   const rig=V3_RIGS[activeChar];
   if(!rig)return;
   ensureV3CanvasScale();
   ctx.clearRect(0,0,V3_W,V3_H);
   if(enabled||debugMode){
     if(activeChar==='nova'){
       paintNovaOuterHair(ctx,image);
       paintNovaLeftHair(ctx,image);
     }else{
       paintV3Hair(ctx,rig,image);
       paintV3Strands(ctx,rig);
     }
   }
   paintV3Sparkle(ctx,rig,blinkAmt);
   if(blinkAmt>0.006){
     if(activeChar==='nova')blinkNovaEyes(ctx,blinkAmt,image);
     else blinkV3Eyes(ctx,rig,blinkAmt);
   }
   paintV3MoonSheen(ctx,rig,sheenOverride);
   if(!debugMode)paintV3Rim(ctx,rig);
 }
 function eyes(amount){
   if(isV3(activeChar)){return}
   ctx.clearRect(700,248,316,220);
   blinkEyes(ctx,amount);
 }

 // Dynamic Updates hero preview (#sampleEyes, 1180x640) for Nova.
 const previewImgs={};
 function getPreviewImg(id){
   const key=isV3(id)?id:'nova';
   const src='avatars/'+key+'.webp';
   let im=previewImgs[key];
   if(!im){
     im=new Image();
     im.decoding='async';
     im.src=src;
     im.addEventListener('load',()=>{
       if(!document.getElementById('updatesPage')?.hidden&&activeChar===key){
         releasePreview(false)
       }
     },{once:true});
     previewImgs[key]=im;
   }
   return im;
 }
 function drawV3UpdatesFrame(g,c,rig,im,blinkAmt,sheenP){
   const W=c.width||1180,H=c.height||640;
   const cr=rig.updatesCrop;
   g.setTransform(1,0,0,1,0,0);
   g.fillStyle=black;
   g.fillRect(0,0,W,H);
   // Draw cleanly inside the central visible vertical band (works with object-fit: cover on desktop & mobile)
   const sc=Math.min(720/cr.sw,420/cr.sh);
   const drawW=cr.sw*sc,drawH=cr.sh*sc;
   const dx=W-drawW-28;
   const dy=(H-drawH)*0.5+14;
   g.save();
   g.translate(dx,dy);
   g.scale(sc,sc);
   g.translate(-cr.sx,-cr.sy);
   g.drawImage(im,0,0,im.naturalWidth,im.naturalHeight,0,0,V3_W,V3_H);
   paintV3Sparkle(g,rig,blinkAmt);
   if(blinkAmt>0.006){
     if(rig.id==='nova')blinkNovaEyes(g,blinkAmt,im);
     else blinkV3Eyes(g,rig,blinkAmt);
   }
   if(sheenP>=0)paintV3MoonSheen(g,rig,sheenP);
   g.restore();
 }
 function sceneReleasePreview(charId,play=false){
   const c=document.getElementById('sampleEyes');
   if(!c)return;
   const id=isV3(charId)?charId:'nova';
   const im=getPreviewImg(id);
   if(!im.complete||!im.naturalWidth)return;
   cancelAnimationFrame(replay);replay=0;
   const g=c.getContext('2d');
   if(!g)return;
   const start=performance.now();
   function draw(now){
     if(document.hidden||document.getElementById('updatesPage')?.hidden){replay=0;return}
     const dt=(now-start)/1000;
     const rig=V3_RIGS[id]||V3_RIGS.nova;
     const bAmt=play?closure(dt-0.08):0;
     const shP=play&&dt<=0.58?dt/0.58:-1;
     drawV3UpdatesFrame(g,c,rig,im,bAmt,shP);
     if(play&&dt<0.60){replay=requestAnimationFrame(draw)}
     else{drawV3UpdatesFrame(g,c,rig,im,0,-1);replay=0}
   }
   draw(start);
 }
 function releasePreview(play=false){
   const dm=document.documentElement.dataset.bgMode;
   const aid=document.documentElement.dataset.avatarId;
   if(dm==='avatar'&&isV3(aid))sceneReleasePreview(aid,play);
   else sceneReleasePreview('nova',play);
 }
 window.sceneReleasePreview=sceneReleasePreview;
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
   if(isV3(activeChar)){
     const bAmt=blinkTime>=0?(activeChar==='nova'?novaClosure(clock-blinkTime):closure(clock-blinkTime)):0;
     paintV3Frame(debugMode?debugBlink:bAmt,debugMode?debugSheen:-1);
     return;
   }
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

 let lastSkyMode='';
 function buildSky(w,h){
   if(!starCacheCtx||w<=0||h<=0)return;
   const fullSky=document.documentElement.dataset.homePos==='center';
   const bgMode=document.documentElement.dataset.bgMode||'';
   if(lastSkyW===w&&lastSkyH===h&&lastFullSky===fullSky&&lastSkyMode===bgMode)return;
   lastSkyW=w;lastSkyH=h;lastFullSky=fullSky;lastSkyMode=bgMode;
   starCache.width=w;starCache.height=h;
   starCacheCtx.clearRect(0,0,w,h);
   let seed=9109;
   const total=Math.floor(w*h/1150);
   for(let i=0;i<total;i++){
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const u=seed/4294967296;
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const v=seed/4294967296;
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const r1=seed/4294967296;
     if(!fullSky&&u<0.50){
       const keep=smooth((u-0.30)/0.20);
       if(r1>keep*0.85)continue;
     }
     if(fullSky){
       if(u>0.27&&u<0.73&&v>0.24&&v<0.74&&r1<0.62)continue;
     }else{
       if(v>0.24&&v<0.74&&u>0.51&&u<0.95&&r1<0.62)continue;
     }
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const r2=seed/4294967296;
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;const r3=seed/4294967296;
     const x=u*w,y=v*h,r=0.4+Math.pow(r2,3.4)*1.5;
     starCacheCtx.fillStyle='rgba(238,242,255,'+(0.26+r3*0.68)+')';
     starCacheCtx.beginPath();starCacheCtx.arc(x,y,r,0,6.283185307);starCacheCtx.fill();
     if(r>1.18){
       const sz=r*7.8;
       starCacheCtx.drawImage(sparkleSprite,x-sz*0.5,y-sz*0.5,sz,sz);
     }
   }
 }

 function resize(forceBlit=false){
   const w=sky.clientWidth|0,h=sky.clientHeight|0;
   // Ignore 0x0 minimize dimensions so background never jumps or wipes cache.
   if(!ready||w<=0||h<=0)return;
   const fullSky=document.documentElement.dataset.homePos==='center';
   const curMode=document.documentElement.dataset.bgMode||'';
   if(lastSkyW!==w||lastSkyH!==h||lastFullSky!==fullSky||lastSkyMode!==curMode||sky.width!==w||sky.height!==h||forceBlit){
     buildSky(w,h);
     if(sky.width!==w)sky.width=w;
     if(sky.height!==h)sky.height=h;
     stars.clearRect(0,0,w,h);
     stars.drawImage(starCache,0,0);
   }
   if(!enabled&&!eyelids){
     if(canvas.width){canvas.width=0;canvas.height=0;fades=[];clearZoneSrcs()}
     return;
   }
   const iw=image.clientWidth|0;
   if(iw<=0)return;
   if(isV3(activeChar)){
     if(isNativeNovaAnim()){
       if(canvas.width){canvas.width=0;canvas.height=0;clearZoneSrcs()}
       return;
     }
     ensureV3CanvasScale();
     if(visible)paintV3Frame(debugMode?debugBlink:0,debugMode?debugSheen:-1);
     return;
   }
   const n=Math.min(1600,Math.max(size,Math.ceil(iw*1.2)));
   if(canvas.width===n&&canvas.height===n&&fades.length){
     if(forceBlit&&enabled&&visible)paint();
     return;
   }
   canvas.width=n;canvas.height=n;
   ctx.setTransform(n/size,0,0,n/size,0,0);
   ctx.lineJoin='round';
   makeFades();
   if(enabled&&visible)paint();
 }

 // Lightweight cursor parallax (max ±4px X / ±2.5px Y), active ONLY on V3 Home while animating.
 const portraitEl=document.getElementById('portrait');
 const homeMain=document.querySelector('main');
 let pxCur=0,pyCur=0,pxTgt=0,pyTgt=0,parallaxAttached=false;
 function onParallaxMove(e){
   const iw=window.innerWidth||1,ih=window.innerHeight||1;
   pxTgt=Math.max(-4,Math.min(4,(e.clientX/iw-0.5)*8));
   pyTgt=Math.max(-2.5,Math.min(2.5,(e.clientY/ih-0.5)*5));
 }
 function resetParallax(){
   pxCur=0;pyCur=0;pxTgt=0;pyTgt=0;
   if(portraitEl){portraitEl.style.setProperty('--px','0px');portraitEl.style.setProperty('--py','0px')}
 }
 function syncParallax(want){
   if(want&&!parallaxAttached&&homeMain){
     homeMain.addEventListener('pointermove',onParallaxMove,{passive:true});
     homeMain.addEventListener('pointerleave',resetParallax,{passive:true});
     window.addEventListener('blur',resetParallax,{passive:true});
     parallaxAttached=true;
   }else if(!want&&parallaxAttached&&homeMain){
     homeMain.removeEventListener('pointermove',onParallaxMove);
     homeMain.removeEventListener('pointerleave',resetParallax);
     window.removeEventListener('blur',resetParallax);
     parallaxAttached=false;
     resetParallax();
   }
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
   syncParallax(false);
 }

 function tick(now){
   frame=0;
   if(!visible||document.hidden||fpsMode==='off'){stopLoop();return}
   const dt=last?Math.min(0.05,Math.max(0,(now-last)/1000)):0;
   last=now;
   clock+=dt;
   if(isNativeNovaAnim()){
     // Native animated WebP drives Nova's blink & hair on GPU — bypass blink timer & canvas draw completely!
     const shouldStep=minStep===0||!lastPaint||(now-lastPaint)>=minStep-0.4;
     if(shouldStep){
       lastPaint=now;
       if(parallaxAttached&&portraitEl){
         const k=Math.min(1,dt*8);
         pxCur+=(pxTgt-pxCur)*k;pyCur+=(pyTgt-pyCur)*k;
         portraitEl.style.setProperty('--px',pxCur.toFixed(2)+'px');
         portraitEl.style.setProperty('--py',pyCur.toFixed(2)+'px');
       }
     }
     schedule();
     return;
   }
   if(enabled)t+=dt;
   if(eyelids&&clock>=nextBlink){
     blinkTime=clock;nextBlink=clock+3.0+Math.random()*2.5;
   }
   const shouldPaint=minStep===0||!lastPaint||(now-lastPaint)>=minStep-0.4;
   if(shouldPaint){
     lastPaint=now;
     if(isV3(activeChar)){
       if(parallaxAttached&&portraitEl){
         const k=Math.min(1,dt*8);
         pxCur+=(pxTgt-pxCur)*k;pyCur+=(pyTgt-pyCur)*k;
         portraitEl.style.setProperty('--px',pxCur.toFixed(2)+'px');
         portraitEl.style.setProperty('--py',pyCur.toFixed(2)+'px');
       }
       const bAmt=blinkTime>=0?closure(clock-blinkTime):0;
       paintV3Frame(debugMode?debugBlink:bAmt,debugMode?debugSheen:-1);
       if(blinkTime>=0&&clock-blinkTime>=0.258)blinkTime=-1;
     }else{
       if(enabled)paint();
       if(blinkTime>=0){
         const elapsed=clock-blinkTime;
         eyes(closure(elapsed));
         if(elapsed>=0.258)blinkTime=-1;
       }
     }
   }
   schedule();
 }

 function schedule(){
   if(!visible||document.hidden||fpsMode==='off')return;
   if(!enabled&&blinkTime<0&&eyelids&&!isV3(activeChar)){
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
   const wantAnim=ready&&visible&&!document.hidden&&fpsMode!=='off'&&(enabled||eyelids);
   if(ready&&visible&&!document.hidden){
     resize(forceBlit);
     if(wantAnim){
       syncParallax(isV3(activeChar));
       schedule();
     }else if(canvas.width&&(fpsMode==='off'||(!enabled&&!eyelids))){
       canvas.width=0;canvas.height=0;fades=[];clearZoneSrcs();
     }
   }else if(fpsMode==='off'&&canvas.width){
     canvas.width=0;canvas.height=0;fades=[];clearZoneSrcs();
   }
 }

 window.sceneCharacter=id=>{
   const next=id||'none';
   if(next===activeChar)return;
   activeChar=next;
   debugMode=false;
   if(canvas.width){canvas.width=0;canvas.height=0;fades=[];clearZoneSrcs()}
   if(ready&&visible&&!document.hidden)sync(true);
 };
 window.__kaseDebugPose=(blinkAmt=0,windT=0.65,sheenPhase=-1)=>{
   if(!isV3(activeChar))return false;
   debugMode=true;debugBlink=Number(blinkAmt)||0;debugWind=Number(windT)||0;debugSheen=Number(sheenPhase);
   if(!ready&&image.naturalWidth){ready=true;canvas.hidden=false}
   ensureV3CanvasScale();
   paintV3Frame(debugBlink,debugSheen);
   return true;
 };
 window.__kaseSceneState=()=>({
   activeChar,enabled,visible,eyelids,fpsMode,
   canvasW:canvas.width,canvasH:canvas.height,
   rafActive:!!frame,wakeActive:!!wake,parallaxAttached
 });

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
   const dm=document.documentElement.dataset.bgMode;
   const aid=document.documentElement.dataset.avatarId;
   if(dm==='avatar'&&isV3(aid))activeChar=aid;
   else activeChar='none';
   if(enabled&&!isOn&&isShow&&canvas.width){
     if(isV3(activeChar))ctx.clearRect(0,0,V3_W,V3_H);
     else{ctx.clearRect(0,0,430,900);ctx.clearRect(1106,295,128,300)}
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
 posObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-home-pos','data-bg-mode']});

 function start(){
   if(!image.naturalWidth)return;
   ready=true;canvas.hidden=false;sync(true);
   if(!document.getElementById('updatesPage')?.hidden)releasePreview(false);
 }
 image.addEventListener('load',()=>{ready=true;canvas.hidden=false;sync(true)});
 if(image.complete&&image.naturalWidth)start();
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
 let rimTimer=0;
 window.__kaseMeteorRim=0;
 function updateRim(){
   if(!active||document.hidden){window.__kaseMeteorRim=0;return}
   const nowSec=performance.now()/1000;
   let peak=0;
   for(let i=0;i<paths.length;i++){
     const p=paths[i],span=p[6]+p[7];
     const pos=((nowSec+p[8])%span+span)%span;
     if(pos<p[6]){
       const u=pos/p[6];
       const env=u<0.2?u/0.2:(1-u)/0.8;
       if(env*p[5]>peak)peak=env*p[5];
     }
   }
   window.__kaseMeteorRim=peak;
 }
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
   if(show&&!rimTimer){
     rimTimer=setInterval(updateRim,120);
     updateRim();
   }else if(!show&&rimTimer){
     clearInterval(rimTimer);rimTimer=0;window.__kaseMeteorRim=0;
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
