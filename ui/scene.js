'use strict';
// The portrait is a normal still PNG, never a texture on a moving mesh.
// Free locks and eyelids are drawn separately from the face. All of
// the paths use the reference drawing's coordinates and fixed attachments.
(()=>{
 const canvas=document.getElementById('actor'), ctx=canvas.getContext('2d'),
       image=document.getElementById('art'), sky=document.getElementById('sky'),
       stars=sky.getContext('2d');
 let clock=0,enabled=false,visible=false,power=1,frame=0,last=0,t=0,ready=false;
 const size=1254,white='#fff',black='#000';
 const smooth=x=>{x=Math.max(0,Math.min(x,1));return x*x*(3-2*x)};
 // Cross sections of each lock, from the left edge toward the fixed root.
 const midBack=[[0,651,666],[40,651,668],[80,649,666],[120,642,661],[160,633,652],[200,618,639],[240,605,627],[280,585,611],[320,562,587],[360,532,555],[380,515,537],[402,495,516]];
 const midFront=[[0,552,580],[40,574,595],[80,591,606],[120,604,616],[160,614,627],[200,620,638],[240,622,644],[280,621,645],[320,616,643],[360,606,637],[380,598,633],[400,590,628]];
 const lowBack=[[0,766,775],[40,739,748],[80,717,728],[120,693,707],[160,668,684],[200,643,660],[240,621,637]];
 const low=[[0,715,766],[40,721,770],[80,728,773],[120,734,773],[160,741,770],[190,743,767],[220,741,762],[250,733,757],[280,720,750],[300,711,740],[320,702,720]];
 const thin=[[0,798,811],[40,817,825],[80,825,832],[110,827,834],[140,823,831],[180,815,822],[200,809,815],[220,802,808],[240,794,798],[255,786,790]];
 const upper=[[0,427,430],[40,449,451],[80,464,466],[120,475,477],[160,482,486],[200,492,496],[240,495,501],[260,495,502],[300,490,501],[340,480,493],[380,464,479],[402,453,469]];
 const curl=[[21,353,358],[25,370,377],[40,398,404],[60,421,428],[80,439,445],[100,453,459],[120,466,470],[140,475,479],[160,482,486],[180,488,491],[200,492,495],[220,494,498],[240,495,501]];
 // Reusable typed buffers eliminate per-frame heap/GC churn at 120–144fps.
 const bufX=new Float32Array(16),bufY1=new Float32Array(16),bufY2=new Float32Array(16);
 function wind(x,root,lag,travel,amount){
   const u=smooth((root-x)/root),q=t*1.53-lag-travel*u;
   const gust=2.23+.24*Math.sin(.63*t)+.12*Math.sin(.91*t+.35);
   return gust*power*amount*u*(.76*Math.sin(q)+.19*Math.sin(q*1.72+.65)+.10*Math.cos(.53*t+lag));
 }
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
 function strip(section,offset,stroke=0){
   const n=section.length;
   for(let i=0;i<n;i++){
     const s=section[i],x=s[0],d=offset(x);
     bufX[i]=x;bufY1[i]=s[1]+d;bufY2[i]=s[2]+d;
   }
   ctx.beginPath();edgeFwd(n,bufY1,true);edgeRev(n,bufY2);ctx.closePath();
   if(stroke){ctx.lineWidth=stroke;ctx.strokeStyle=black;ctx.stroke()}
   ctx.fillStyle=white;ctx.fill()
 }
 function stripCurl(kink,offset){
   const n=curl.length;
   for(let i=0;i<n;i++){
     const s=curl[i],x=s[0]+kink*(1-smooth((s[0]-21)/100)),d=offset(x);
     bufX[i]=x;bufY1[i]=s[1]+d;bufY2[i]=s[2]+d;
   }
   ctx.beginPath();edgeFwd(n,bufY1,true);edgeRev(n,bufY2);ctx.closePath();
   ctx.fillStyle=white;ctx.fill()
 }
 function quadCurve(x0,y0,cx,cy,x1,y1,width,color=white){
   ctx.beginPath();ctx.moveTo(x0,y0);ctx.quadraticCurveTo(cx,cy,x1,y1);
   ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
 }
 function bezierCurve(x0,y0,c1x,c1y,c2x,c2y,x1,y1,width,color=white){
   ctx.beginPath();ctx.moveTo(x0,y0);ctx.bezierCurveTo(c1x,c1y,c2x,c2y,x1,y1);
   ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
 }
 const layer=new Path2D(
   'M0 315 Q29 252 152 255 L150 297 Q20 307 44 380 Q80 441 180 469 Q286 488 396 433 L396 480 Q234 539 136 483 L0 442Z '+
   'M0 514 L150 589 L248 584 L384 498 L384 546 L316 609 L384 581 L384 635 L236 657 L102 720 L41 690 L0 687Z '+
   'M0 685 L135 721 L219 724 L284 701 L284 754 L180 787 L0 780Z '+
   'M0 787 Q83 849 225 792 L225 815 Q82 862 0 818Z');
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
   lash:[[.12,-29,36],[.21,-21,37],[.35,-8,24],[.57,7,17]],grad:null},
  {clip:cutRight,rect:[660,265,299,397],open:[709,429,778,341,865,342,953,408],shut:[710,538,752,614,865,585,941,457],wide:39,narrow:16,
   lash:[[.62,-2,18],[.78,14,24],[.88,20,28],[.95,21,24]],grad:null}
 ];
 const eyePts=new Float64Array(8);
 function blinkEyes(g,amount){
   if(amount<=.006)return;
   g.save();g.translate(690,240);g.scale(1/3,1/3);
   const p=amount;
   for(const s of shapes){
      g.save();g.clip(s.clip);
      const [x,y,w,h]=s.rect;
      if(!s.grad){
        const shade=g.createLinearGradient(0,y+h*.32,0,y+h*.84);
        shade.addColorStop(0,'#efefef');shade.addColorStop(.64,'#f2f2f2');shade.addColorStop(1,'#f1f1f1');
        s.grad=shade;
      }
      for(let i=0;i<8;i++)eyePts[i]=s.open[i]+(s.shut[i]-s.open[i])*p;
      const ax=eyePts[0],ay=eyePts[1],bx=eyePts[2],by=eyePts[3],cx=eyePts[4],cy=eyePts[5],dx=eyePts[6],dy=eyePts[7];
      const thick=s.wide+(s.narrow-s.wide)*p;
      g.globalAlpha=smooth(p/.22);g.fillStyle=s.grad;
      g.beginPath();g.moveTo(x,y);g.lineTo(x+w,y);g.lineTo(x+w,dy);
      g.lineTo(dx,dy);g.bezierCurveTo(cx,cy+thick*.45,bx,by+thick*.45,ax,ay);g.lineTo(x,ay);g.fill();
      g.globalAlpha=smooth((p-.67)/.25);g.fillRect(x,y,w,h);
      g.globalAlpha=smooth(p/.19);
      g.fillStyle='#080809';g.beginPath();g.moveTo(ax,ay);
      g.bezierCurveTo(bx,by-thick*.7,cx,cy-thick*.6,dx,dy);
      g.bezierCurveTo(cx,cy+thick*.68,bx,by+thick*.69,ax,ay);g.fill();
      const f=(a,b,c,d,u)=>a*(1-u)**3+3*b*u*(1-u)**2+3*c*u*u*(1-u)+d*u**3;
      for(const [u,tx,ty] of s.lash){
         const xx=f(ax,bx,cx,dx,u),yy=f(ay,by,cy,dy,u)+thick*.24;
         g.beginPath();g.moveTo(xx-10,yy-3);g.quadraticCurveTo(xx+tx*.52,yy+ty*.69,xx+tx,yy+ty);
         g.quadraticCurveTo(xx+tx*.48+5,yy+ty*.4,xx+9,yy-4);g.fill()
      }
      g.globalAlpha*=.55;g.strokeStyle='#363438';g.lineWidth=3.5;g.beginPath();
      g.moveTo(f(ax,bx,cx,dx,.16),f(ay,by,cy,dy,.16)-thick-17);
      g.bezierCurveTo(bx,by-thick-16,cx,cy-thick-14,f(ax,bx,cx,dx,.86),f(ay,by,cy,dy,.86)-thick-11);g.stroke();
      g.restore()
   }
   g.globalAlpha=smooth(p/.22);
   for(const [path,color,width] of eyeForePaths){
     g.lineWidth=width;g.strokeStyle=color;g.stroke(path)
   }
   g.restore()
 }
 let eyelids=false,nextBlink=2.25,blinkTime=-1,replay=0;
 function closure(dt){
    if(dt<0||dt>=.258)return 0;
    return dt<.092?smooth(dt/.092):1-smooth((dt-.121)/.137)
 }
 function eyes(amount){
    ctx.clearRect(700,248,316,220);
    blinkEyes(ctx,amount)
 }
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
    cancelAnimationFrame(replay);
    const g=c.getContext('2d'),start=performance.now();
    function draw(now){
       if(document.hidden||document.getElementById('updatesPage')?.hidden){replay=0;return}
       const dt=(now-start)/1000;
       g.setTransform(2,0,0,2,-1090,-390);
       g.drawImage(previewImg,0,0);
       if(play&&dt<.39){
          blinkEyes(g,closure(dt-.10));replay=requestAnimationFrame(draw)
       }else{replay=0}
    }
    draw(start)
 }
 window.releasePreview=releasePreview;
 const rightMatte=new Path2D('M300 1127 L300 1143 L371 1169 L460 1198 L520 1197 L580 1179 L580 1157 L537 1165 L472 1165 L416 1159 L367 1148Z');
 const subBack=[[175,620,621],[200,615,617],[240,605,607],[280,585,587],[320,562,564],[360,532,534],[390,508,510]];
 const subMid=[[0,553,557],[40,562,567],[80,577,581],[120,600,602],[153,614,615]];
 const subLow1=[[0,696,701],[40,710,714],[74,720,723],[108,730,731]];
 const subLow2=[[157,742,743],[200,738,741],[240,728,731],[280,713,716],[300,703,707]];
 const rightArc=[[300,1128,1139],[320,1136,1146],[340,1143,1153],[360,1151,1160],[380,1158,1168],[400,1165,1174],[420,1170,1180],[440,1175,1185],[460,1178,1188],[480,1180,1190],[500,1180,1191],[520,1179,1190],[540,1176,1188],[560,1170,1178],[580,1160,1169]];
 const rightTail=[[540,1182,1187],[560,1179,1183],[580,1172,1174]];
 let fades=[];
 function makeFades(){
   fades=[[349,383,230,263],[325,377,493,177],[239,278,670,111],[185,221,781,78]].map(([a,b,y,h])=>{
     const g=ctx.createLinearGradient(a,0,b,0);
     g.addColorStop(0,black);g.addColorStop(1,'transparent');return [g,y,h]
   })
 }
 function paint(){
    if(!ready)return;
    ctx.clearRect(0,0,430,900);
    ctx.save();ctx.fillStyle=black;ctx.fill(layer);
    const top=x=>wind(x,367,.4,1.52,17.5),near=x=>wind(x,345,.62,1.39,21),
       back=x=>wind(x,362,1.1,1.7,15),bottom=x=>wind(x,257,1.25,1.5,12),
       tail=x=>wind(x,211,1.54,1.17,11);
    const swing=top(21),kink=wind(0,345,.62,1.35,3);
    ctx.save();ctx.translate(kink,swing);
    bezierCurve(21,356,10,306,61,282,135,268,.85,'#dcdcdc');
    quadCurve(21,356,22,320,66,302,2.4);
    ctx.restore();
    stripCurl(kink,top);strip(upper,top);
    quadCurve(152,483+top(152),269,508+top(270),396,450,1.22,'#f8f8f8');
    strip(lowBack,x=>wind(x,202,.86,1.08,14));
    strip(midBack,back,1.1);
    strip(subBack,back);
    strip(midFront,near,2.7);
    bezierCurve(0,536+near(0),52,548+near(52),83,588+near(83),159,616+near(159),1.6);
    strip(subMid,near);
    strip(low,bottom,2.5);
    strip(subLow1,bottom);
    bezierCurve(0,740+bottom(0),81,759+bottom(81),162,740+bottom(162),305,754,1.35,black);
    strip(subLow2,bottom);
    strip(thin,tail);
    ctx.globalCompositeOperation='destination-in';
    for(const [g,y,h] of fades){
        ctx.save();ctx.beginPath();ctx.rect(0,y,430,h);ctx.clip();ctx.fillStyle=g;ctx.fillRect(0,y,430,h);ctx.restore()
    }
    ctx.restore();
    ctx.clearRect(1106,295,128,300);
    ctx.save();ctx.transform(0,1,1,0,0,0);
    const bend=y=>power*Math.pow(Math.sin(Math.PI*(y-300)/280),2)*
        (19*Math.sin(t*1.48-y*.005)+3*Math.sin(t*2.15-y*.008));
    ctx.beginPath();ctx.rect(300,1107,280,126);ctx.clip();
    ctx.fillStyle=black;ctx.fill(rightMatte);
    strip(rightArc,bend);
    strip(rightTail,bend);
    ctx.restore()
 }
 let previousSize=null;
 function resize(){
   const w=sky.clientWidth,h=sky.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
   if(!ready||!visible||!w||!h||!image.clientWidth)return;
   const key=[w,h,dpr,image.clientWidth].join();
   if(previousSize!==key){
     previousSize=key;
     sky.width=Math.round(w*dpr);sky.height=Math.round(h*dpr);stars.setTransform(dpr,0,0,dpr,0,0);
     let seed=9109;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
     for(let i=0;i<w*h/3550;i++){
        const u=rand(),v=rand();
        if(u<.48||(v>.24&&v<.74&&u>.51&&u<.95&&rand()<.88))continue;
        const x=u*w,y=v*h,r=.25+Math.pow(rand(),4)*1.34;
        stars.fillStyle='rgba(232,236,255,'+(.17+rand()*.53)+')';
        stars.beginPath();stars.arc(x,y,r,0,2*Math.PI);stars.fill();
        if(r>1.3){
           const len=r*3.25;
           stars.beginPath();stars.moveTo(x-len,y);stars.lineTo(x-.67,y-.67);stars.lineTo(x,y-len*1.35);
           stars.lineTo(x+.67,y-.67);stars.lineTo(x+len,y);stars.lineTo(x+.67,y+.67);
           stars.lineTo(x,y+len*1.35);stars.lineTo(x-.67,y+.67);stars.fill()
        }
     }
   }
   if(!enabled&&!eyelids){
     if(canvas.width){canvas.width=canvas.height=0;fades=[]}
     return
   }
   // Smart cap at 1920px keeps crispness while reducing backing store VRAM by ~44%.
   const n=Math.min(1920,Math.max(size,Math.ceil(image.clientWidth*Math.max(1.3,dpr))));
   if(canvas.width===n&&fades.length)return;
   canvas.width=n;canvas.height=n;ctx.setTransform(n/size,0,0,n/size,0,0);
   ctx.lineJoin='round';makeFades();if(enabled&&visible)paint()
 }
 // Follow native display vsync cleanly (true 120–144fps; pauses when hidden/off-home).
 function tick(now){
   const dt=last?Math.max(0,(now-last)/1000):0;
   last=now;clock+=dt;
   if(enabled){t+=Math.min(.05,dt);paint()}
   if(eyelids&&clock>=nextBlink){
      blinkTime=clock;nextBlink=clock+2.9+Math.random()*2.2
   }
   if(blinkTime>=0){
      const elapsed=clock-blinkTime;eyes(closure(elapsed));
      if(elapsed>=.258)blinkTime=-1
   }
   schedule()
 }
 let wake=0;
 function schedule(){
   if(!enabled&&blinkTime<0&&eyelids){
     wake=setTimeout(()=>{clock=nextBlink;last=0;frame=requestAnimationFrame(tick)},Math.max(0,nextBlink-clock)*1000)
   }else frame=requestAnimationFrame(tick)
 }
 function sync(){
   clearTimeout(wake);cancelAnimationFrame(frame);cancelAnimationFrame(replay);replay=0;last=0;
   if(blinkTime>=0){eyes(0);blinkTime=-1}
   if(ready&&visible&&!document.hidden){
     resize();
     if(enabled||eyelids)schedule()
   }
 }
 window.scene=(on,show,k,blink)=>{
   if(on===enabled&&show===visible&&k===power&&eyelids===blink)return;
   if(blink&&!eyelids)nextBlink=clock+2.25;
   if(blink&&show&&!visible&&clock>0)nextBlink=clock+1.05;
   eyelids=blink;
   if(enabled&&!on){
      ctx.clearRect(0,0,430,900);
      ctx.clearRect(1106,295,128,300)
   }
   enabled=on;visible=show;power=k;sync()
 };
 document.addEventListener('visibilitychange',sync);
 const observer=new ResizeObserver(resize);observer.observe(image);observer.observe(sky);
 function start(){
   if(ready||!image.naturalWidth)return;
   ready=true;canvas.hidden=false;sync();
   if(!document.getElementById('updatesPage').hidden)releasePreview()
 }
 image.addEventListener('load',start,{once:true});
 if(image.complete)start();else image.decode().then(start).catch(()=>{if(image.complete)start()})
})();

// Le meteore si muovono solo nella pagina iniziale (transform + opacity su GPU).
(()=>{
 const sky=document.getElementById('meteors');
 let active=false;
 const paths=[
  [89, -4,32,36,163,.98,1.48,3.8,.72],
  [73, -6,36,32,102,.72,1.29,4.7,-.32],
  [108,13,30,31,128,.78,1.44,4.8,-1.30],
  [66,-3,31,28, 72,.58,1.62,5.1,.26],
  [98, 3,35,38,151,.91,1.61,4.3,-2.62],
  [80, 2,33,30, 82,.82,1.49,4.1,-3.65],
  [96,59,32,38,108,.82,1.64,4.4,.91],
  [78,62,34,32,154,.93,1.33,4.1,-.60],
  [109,57,30,33, 75,.62,1.84,4.5,-1.56],
  [88,65,33,31, 99,.73,1.46,4.2,-2.55],
  [104,54,30,41,176,.96,1.64,5.4,-3.60],
  [65,57,35,23, 80,.57,1.44,4.4,-4.59]
 ];
 const tracks=[];
 function build(){
   for(const [x,y,a,d,w,b,flight,rest,phase] of paths){
     const n=document.createElement('i');
     n.style.left=x+'%';n.style.top=y+'%';n.style.width='min('+w+'px,'+(w/12)+'vw)';
     n.style.opacity=b;sky.append(n);
     const span=flight+rest;
     const frames=[[0,0],[.15,.98],[.43,1],[.74,.88],[1,0]].map(([p,alpha])=>({
       offset:p*flight/span,opacity:alpha*b,
       transform:'rotate(-'+a+'deg) translateX('+(-p*d)+'vw)'
     }));
     frames.push({...frames[4],offset:1});
     tracks.push(n.animate(frames,{duration:1000*span,delay:-phase*1000,iterations:Infinity,fill:'both'}));
   }
 }
 function sync(){
   const show=active&&!document.hidden;
   sky.hidden=!show;
   if(show&&!tracks.length)build();
   for(const anim of tracks)show?anim.play():anim.pause()
 }
 window.starfall=on=>{if(active!==on){active=on;sync()}};
 document.addEventListener('visibilitychange',sync);
})();
