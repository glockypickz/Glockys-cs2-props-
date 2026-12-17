/* Pick of the Day video (admin tab "POTD"). Draws a 1080x1920 vertical video on a canvas and records it
   in the browser with MediaRecorder (MP4 where the browser can, else WebM). No server, no upload.
   Display only: it reads the grade the site already computed and never changes a grade, a lock or a line.
   data = {player, team, opp, statLabel, line, pick, grade, glabel, proj, pPick, edgePP, book, when, event, lan,
           photo, teamLogo, oppLogo, bars:[{v,d}], hits:[{k,x,n}], why:{title,text,bullets:[]}, date} */
(function(root){
'use strict';
var W=1080,H=1920,FPS=30,DUR=22;
var GREEN='#00FF66',RED='#ff4d6d',AMBER='#ffc53d',SILVER='#c8cdd2',MUTED='#8b9297',BG='#030705';
var HEAD='"Russo One",Impact,"Arial Black",sans-serif',MONO='ui-monospace,"SF Mono",Menlo,Consolas,monospace',SANS='system-ui,-apple-system,"Segoe UI",sans-serif';
// scene windows in seconds
var S={intro:[0,3],player:[3,6.5],pick:[6.5,10.5],stats:[10.5,15],why:[15,18.5],outro:[18.5,DUR]};
// Last screen call to action
var CTA='JOIN VIP',CTA_SUB='for access to the beta';
var FADE=0.35;

function clamp(x,a,b){return x<a?a:x>b?b:x}
function prog(t,a,b){return clamp((t-a)/(b-a),0,1)}
function easeOut(x){return 1-Math.pow(1-x,3)}
function easeBack(x){var c=1.7;return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2)}
function sceneAlpha(t,w){if(t<w[0]||t>w[1])return 0;var a=w[0]===0?1:prog(t,w[0],w[0]+FADE),b=w[1]>=DUR?1:1-prog(t,w[1]-FADE,w[1]);return Math.min(a,b)}
function sideColor(pick){return pick==='UNDER'?RED:GREEN}
function gradeColor(g){return /^(A|B)/.test(g||'')?GREEN:/^(C|D)/.test(g||'')?AMBER:RED}

function loadImg(src,cors,cb){if(!src){cb(null);return}var im=new Image();if(cors)im.crossOrigin='anonymous';var done=false;
 function fin(x){if(!done){done=true;cb(x)}}im.onload=function(){fin(im)};im.onerror=function(){fin(null)};setTimeout(function(){fin(im.complete&&im.naturalWidth?im:null)},6000);im.src=src}
function fontsReady(cb){var d=false;function go(){if(!d){d=true;cb()}}setTimeout(go,2000);try{Promise.all([document.fonts.load('80px "Russo One"'),document.fonts.load('40px '+MONO)]).then(go,go)}catch(e){go()}}
// Preload every picture the video uses. Team logos are cross-origin: loaded with CORS so the canvas can still be recorded; a logo that refuses CORS is just left out.
function load(data,cb){fontsReady(function(){var A={},left=4;function one(){if(--left===0)cb(A)}
 loadImg('assets/logo-swing.png',false,function(i){A.logo=i;one()});
 loadImg(data.photo,false,function(i){A.photo=i;one()});
 loadImg(data.teamLogo,true,function(i){A.teamLogo=i;one()});
 loadImg(data.oppLogo,true,function(i){A.oppLogo=i;one()})})}

// ---- matrix rain layer (kept between frames, same look as the site background)
var CH='ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789';
function Rain(){var c=document.createElement('canvas');c.width=W;c.height=H;var x=c.getContext('2d'),FS=30,cols=Math.ceil(W/FS),drops=[],sp=[];
 for(var i=0;i<cols;i++){drops.push(Math.random()*-60);sp.push(.35+Math.random()*.6)}x.fillStyle=BG;x.fillRect(0,0,W,H);
 return{canvas:c,step:function(){x.fillStyle='rgba(3,7,5,.12)';x.fillRect(0,0,W,H);x.font=FS+'px monospace';
  for(var i=0;i<cols;i++){var y=drops[i]*FS;if(y>0){x.fillStyle='rgba(190,255,215,.8)';x.fillText(CH.charAt(Math.random()*CH.length|0),i*FS,y);x.fillStyle='rgba(0,255,102,.5)';x.fillText(CH.charAt(Math.random()*CH.length|0),i*FS,y-FS)}
   drops[i]+=sp[i];if(y>H&&Math.random()>.97)drops[i]=Math.random()*-20}}}}

// ---- drawing helpers
function rr(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath()}
function text(c,s,x,y,o){o=o||{};c.save();c.font=(o.weight||'')+' '+(o.size||40)+'px '+(o.font||SANS);c.fillStyle=o.color||'#fff';c.textAlign=o.align||'center';c.textBaseline=o.base||'alphabetic';
 if(o.ls)try{c.letterSpacing=o.ls+'px'}catch(e){}
 if(o.glow){c.shadowColor=o.glow;c.shadowBlur=o.blur||30}
 if(o.max){var sz=o.size||40;while(sz>12&&c.measureText(s).width>o.max){sz-=2;c.font=(o.weight||'')+' '+sz+'px '+(o.font||SANS)}}
 c.fillText(s,x,y);c.restore()}
function wrap(c,s,maxW,font){c.save();c.font=font;var words=String(s||'').split(/\s+/),lines=[],cur='';
 words.forEach(function(w){var t=cur?cur+' '+w:w;if(c.measureText(t).width>maxW&&cur){lines.push(cur);cur=w}else cur=t});if(cur)lines.push(cur);c.restore();return lines}
function panel(c,x,y,w,h,col){c.save();rr(c,x,y,w,h,36);c.fillStyle='rgba(6,11,8,.86)';c.fill();c.lineWidth=3;c.strokeStyle=col||'rgba(0,255,102,.45)';c.shadowColor=col||GREEN;c.shadowBlur=24;c.stroke();c.restore()}
function pill(c,s,x,y,col,fill){c.save();c.font='800 34px '+MONO;var w=c.measureText(s).width+56;rr(c,x-w/2,y-34,w,68,34);
 if(fill){c.fillStyle=col;c.fill();c.fillStyle='#000'}else{c.fillStyle='rgba(3,7,5,.85)';c.fill();c.lineWidth=3;c.strokeStyle=col;c.stroke();c.fillStyle=col}
 c.textAlign='center';c.textBaseline='middle';c.fillText(s,x,y+2);c.restore();return w}
function drawImgFit(c,im,x,y,w,h,cover){if(!im)return;var r=im.naturalWidth/im.naturalHeight,dw=w,dh=h;if(cover?r>w/h:r<w/h){dh=h;dw=h*r}else{dw=w;dh=w/r}c.drawImage(im,x+(w-dw)/2,y+(h-dh)/2,dw,dh)}
function initials(s){return String(s||'?').replace(/[^A-Za-z0-9 ]/g,'').trim().slice(0,2).toUpperCase()||'?'}

// ---- scenes
function intro(c,d,A,t){var p=easeBack(prog(t,0.1,1.1)),s=0.55+0.45*p;c.save();c.translate(W/2,760);c.scale(s,s);c.shadowColor=GREEN;c.shadowBlur=40+20*Math.sin(t*3);
 if(A.logo)drawImgFit(c,A.logo,-380,-420,760,840);else text(c,'GP',0,0,{size:300,font:HEAD,color:GREEN});c.restore();
 var full='PICK OF THE DAY',n=Math.floor(prog(t,0.9,2.0)*full.length),cur=(Math.floor(t*3)%2)?'_':' ';
 text(c,full.slice(0,n)+cur,W/2,1330,{size:92,font:MONO,weight:800,color:GREEN,glow:GREEN,blur:28,ls:6});
 c.globalAlpha*=prog(t,1.8,2.4);text(c,d.date,W/2,1430,{size:44,font:MONO,weight:700,color:SILVER,ls:8})}

function player(c,d,A,t){var p=easeOut(prog(t,S.player[0],S.player[0]+0.8));
 text(c,"TODAY'S PLAY",W/2,250,{size:42,font:MONO,weight:800,color:GREEN,ls:10,glow:GREEN,blur:16});
 var fw=620,fh=720,fx=(W-fw)/2,fy=330+(1-p)*80;c.save();c.globalAlpha*=p;rr(c,fx,fy,fw,fh,44);c.fillStyle='#0a120d';c.fill();c.save();c.clip();
 var g=c.createRadialGradient(W/2,fy+fh*0.35,40,W/2,fy+fh*0.35,fw);g.addColorStop(0,'rgba(0,255,102,.35)');g.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=g;c.fillRect(fx,fy,fw,fh);
 if(A.photo)drawImgFit(c,A.photo,fx,fy+30,fw,fh-30,true);else text(c,initials(d.player),W/2,fy+fh/2+90,{size:260,font:HEAD,color:'rgba(0,255,102,.75)'});
 c.restore();rr(c,fx,fy,fw,fh,44);c.lineWidth=5;c.strokeStyle=GREEN;c.shadowColor=GREEN;c.shadowBlur=40;c.stroke();c.restore();
 var ny=1180+(1-p)*40;text(c,String(d.player).toUpperCase(),W/2,ny,{size:130,font:HEAD,color:'#fff',glow:'rgba(0,255,102,.6)',blur:30,max:960});
 // team row: logo · team  vs  opp · logo
 var ty=1300;c.save();c.globalAlpha*=prog(t,S.player[0]+0.5,S.player[0]+1.1);
 var tl=A.teamLogo?1:0,ol=A.oppLogo?1:0;if(tl)drawImgFit(c,A.teamLogo,40,ty-48,96,96);if(ol)drawImgFit(c,A.oppLogo,W-136,ty-48,96,96);
 text(c,d.team,tl?150:60,ty+16,{size:46,weight:800,color:'#fff',align:'left',max:W/2-(tl?150:60)-70});text(c,'VS',W/2,ty+16,{size:44,font:MONO,weight:800,color:GREEN,glow:GREEN,blur:14});text(c,d.opp||'TBA',W-(ol?150:60),ty+16,{size:46,weight:800,color:'#fff',align:'right',max:W/2-(ol?150:60)-70});
 c.restore();
 c.save();c.globalAlpha*=prog(t,S.player[0]+0.9,S.player[0]+1.5);
 if(d.event)text(c,d.event,W/2,1440,{size:38,color:SILVER,max:960});
 text(c,d.when,W/2,1510,{size:40,font:MONO,weight:700,color:MUTED});
 if(d.lan)pill(c,d.lan,W/2,1610,d.lan==='LAN'?'#3b82f6':'#22d3ee',false);c.restore()}

function pickScene(c,d,A,t){var a=S.pick[0],col=sideColor(d.pick);
 text(c,(d.book||'').toUpperCase(),W/2,280,{size:44,font:MONO,weight:800,color:SILVER,ls:10});
 text(c,String(d.player).toUpperCase(),W/2,370,{size:64,font:HEAD,color:'#fff',max:960});
 var p=easeBack(prog(t,a+0.1,a+0.8));c.save();c.translate(W/2,600);c.scale(p,p);text(c,d.pick,0,0,{size:200,font:HEAD,color:col,glow:col,blur:50});c.restore();
 var p2=easeOut(prog(t,a+0.5,a+1.1));c.save();c.globalAlpha*=p2;text(c,String(d.line),W/2,800+(1-p2)*40,{size:210,font:HEAD,color:'#fff',glow:'rgba(255,255,255,.35)',blur:30});
 text(c,d.statLabel.toUpperCase(),W/2,890,{size:50,font:MONO,weight:800,color:SILVER,ls:6});c.restore();
 // grade badge
 var gp=easeBack(prog(t,a+1.0,a+1.6)),gc=gradeColor(d.grade);c.save();c.translate(W/2,1150);c.scale(gp,gp);c.beginPath();c.arc(0,0,150,0,Math.PI*2);c.fillStyle='rgba(3,7,5,.92)';c.fill();c.lineWidth=10;c.strokeStyle=gc;c.shadowColor=gc;c.shadowBlur=50;c.stroke();
 text(c,d.grade,0,52,{size:150,font:HEAD,color:gc,glow:gc,blur:30});c.restore();
 c.save();c.globalAlpha*=prog(t,a+1.4,a+1.9);text(c,(d.glabel||'').toUpperCase(),W/2,1360,{size:44,font:MONO,weight:800,color:gc,ls:6});
 // three numbers
 var box=[['PROJECTION',d.proj!=null?d.proj.toFixed(1):'–'],['MODEL CHANCE',d.pPick!=null?(d.pPick*100).toFixed(1)+'%':'–'],['EDGE',d.edgePP!=null?(d.edgePP>=0?'+':'')+d.edgePP.toFixed(1)+' pts':'–']];
 box.forEach(function(b,i){var x=60+i*330,y=1440;panel(c,x,y,300,200);text(c,b[0],x+150,y+62,{size:28,font:MONO,weight:800,color:MUTED,ls:2,max:270});text(c,b[1],x+150,y+150,{size:62,font:HEAD,color:'#fff',max:270})});c.restore()}

function stats(c,d,A,t){var a=S.stats[0],col=sideColor(d.pick),bars=d.bars||[];
 text(c,'LAST '+bars.length+' SERIES',W/2,250,{size:56,font:MONO,weight:800,color:GREEN,ls:6,glow:GREEN,blur:16});
 text(c,d.statLabel+' · line '+d.line,W/2,320,{size:40,color:SILVER});
 panel(c,50,380,W-100,860);
 var cx=110,cw=W-220,cy=470,ch=600,mx=Math.max.apply(null,bars.map(function(b){return b.v}).concat([d.line]))*1.15||1,n=bars.length||1,gap=14,bw=(cw-gap*(n-1))/n;
 bars.forEach(function(b,i){var gp=easeOut(prog(t,a+0.3+i*0.08,a+0.9+i*0.08)),h=b.v/mx*ch*gp,x=cx+i*(bw+gap),y=cy+ch-h,hit=d.pick==='UNDER'?b.v<d.line:b.v>d.line,bc=hit?col:'#4a524e';
  c.save();rr(c,x,y,bw,Math.max(h,4),10);c.fillStyle=bc;if(hit){c.shadowColor=bc;c.shadowBlur=20}c.fill();c.restore();
  if(gp>0.6){text(c,String(Math.round(b.v)),x+bw/2,y-16,{size:Math.min(40,bw*0.6),weight:800,color:'#fff'})}
  text(c,b.d,x+bw/2,cy+ch+50,{size:Math.min(26,bw*0.42),font:MONO,color:MUTED})});
 var ly=cy+ch-d.line/mx*ch;c.save();c.globalAlpha*=prog(t,a+0.2,a+0.6);c.setLineDash([22,16]);c.lineWidth=5;c.strokeStyle='#fff';c.beginPath();c.moveTo(cx-20,ly);c.lineTo(cx+cw+20,ly);c.stroke();c.setLineDash([]);
 pill(c,'- - LINE '+d.line+' - -',W/2,cy+ch+122,'#fff',false);c.restore();
 // hit-rate boxes on the pick side
 var hs=d.hits||[];c.save();c.globalAlpha*=prog(t,a+1.6,a+2.2);
 text(c,'HIT RATE ON THE '+d.pick,W/2,1300,{size:42,font:MONO,weight:800,color:SILVER,ls:4});
 var bw2=Math.min(190,(W-100-(hs.length-1)*20)/Math.max(hs.length,1)),tot=hs.length*bw2+(hs.length-1)*20,x0=(W-tot)/2;
 hs.forEach(function(h,i){var x=x0+i*(bw2+20),y=1350,r=h.n?h.x/h.n:null,bc=r==null?'#555':r>0.5?col:r<0.5?'#777':AMBER;
  c.save();rr(c,x,y,bw2,200,26);c.fillStyle='rgba(6,11,8,.9)';c.fill();c.lineWidth=4;c.strokeStyle=bc;if(r!=null&&r>0.5){c.shadowColor=bc;c.shadowBlur=20}c.stroke();c.restore();
  text(c,h.k,x+bw2/2,y+60,{size:34,font:MONO,weight:800,color:MUTED});text(c,h.n?h.x+'/'+h.n:'–',x+bw2/2,y+150,{size:58,font:HEAD,color:r!=null&&r>0.5?bc:'#fff',max:bw2-20})});
 if(d.avg10!=null)text(c,'Average last '+bars.length+': '+d.avg10.toFixed(1)+'   ·   Line: '+d.line,W/2,1660,{size:40,font:MONO,weight:700,color:'#fff'});c.restore()}

function why(c,d,A,t){var a=S.why[0],w=d.why||{};
 text(c,'WHY WE LIKE IT',W/2,250,{size:60,font:MONO,weight:800,color:GREEN,ls:6,glow:GREEN,blur:16});
 var y=330;if(w.title){var tl=wrap(c,w.title,W-180,'800 54px '+SANS);panel(c,60,y,W-120,90+tl.length*66+(w.text?wrap(c,w.text,W-180,'40px '+SANS).slice(0,5).length*54+30:0));
  tl.forEach(function(s,i){text(c,s,W/2,y+90+i*66,{size:54,weight:800,color:GREEN,max:W-180})});y+=90+tl.length*66;
  if(w.text){var bl=wrap(c,w.text,W-180,'40px '+SANS).slice(0,5);c.save();c.globalAlpha*=prog(t,a+0.4,a+0.9);bl.forEach(function(s,i){text(c,s,W/2,y+30+i*54,{size:40,color:'#fff'})});c.restore();y+=30+bl.length*54}
  y+=80}
 (w.bullets||[]).slice(0,3).forEach(function(b,i){var p=easeOut(prog(t,a+0.8+i*0.5,a+1.3+i*0.5));if(p<=0)return;var ls=wrap(c,b,W-260,'38px '+SANS).slice(0,4);
  c.save();c.globalAlpha*=p;c.translate((1-p)*60,0);c.beginPath();c.arc(120,y-12,14,0,Math.PI*2);c.fillStyle=GREEN;c.shadowColor=GREEN;c.shadowBlur=16;c.fill();c.shadowBlur=0;
  ls.forEach(function(s,j){text(c,s,160,y+j*50,{size:38,color:'#e6fff0',align:'left'})});c.restore();y+=ls.length*50+50})}

function outro(c,d,A,t){var a=S.outro[0],p=easeBack(prog(t,a,a+0.8));
 // the logo, big
 c.save();c.translate(W/2,540);c.scale(0.8*p,0.8*p);c.shadowColor=GREEN;c.shadowBlur=60+20*Math.sin(t*4);if(A.logo)drawImgFit(c,A.logo,-380,-420,760,840);else text(c,'GP',0,0,{size:300,font:HEAD,color:GREEN});c.restore();
 c.save();c.globalAlpha*=prog(t,a+0.4,a+0.9);
 text(c,d.player+' '+d.pick+' '+d.line+' '+d.statShort,W/2,1030,{size:58,font:HEAD,color:sideColor(d.pick),glow:sideColor(d.pick),blur:24,max:980});c.restore();
 // JOIN VIP button
 var dp=easeBack(prog(t,a+0.8,a+1.4));c.save();c.translate(W/2,1200);c.scale(dp,dp);c.font='400 76px '+HEAD;var bw=Math.max(c.measureText(CTA).width+160,560);
 rr(c,-bw/2,-75,bw,150,75);c.fillStyle=GREEN;c.shadowColor=GREEN;c.shadowBlur=60+25*Math.sin(t*5);c.fill();c.shadowBlur=0;
 c.fillStyle='#000';c.textAlign='center';c.textBaseline='middle';c.fillText(CTA,0,6);c.restore();
 c.save();c.globalAlpha*=prog(t,a+1.2,a+1.6);
 text(c,CTA_SUB.toUpperCase(),W/2,1350,{size:50,font:MONO,weight:800,color:'#fff',glow:GREEN,blur:18,ls:4,max:980});c.restore();
 c.save();c.globalAlpha*=prog(t,a+1.5,a+1.9);
 pill(c,'𝕏 @GlockyPickz',W/2,1490,GREEN,false);c.restore();
 c.save();c.globalAlpha*=prog(t,a+1.8,a+2.2);
 text(c,'18+ · For entertainment only. Not financial advice.',W/2,1730,{size:32,color:MUTED});
 text(c,'Gambling problem? Call 1-800-GAMBLER.',W/2,1780,{size:32,color:MUTED});c.restore()}

// ---- one frame
function frame(c,d,A,rain,t){rain.step();c.globalAlpha=1;c.drawImage(rain.canvas,0,0);
 var v=c.createLinearGradient(0,0,0,H);v.addColorStop(0,'rgba(3,7,5,.55)');v.addColorStop(.5,'rgba(3,7,5,.72)');v.addColorStop(1,'rgba(3,7,5,.6)');c.fillStyle=v;c.fillRect(0,0,W,H);
 [['intro',intro],['player',player],['pick',pickScene],['stats',stats],['why',why],['outro',outro]].forEach(function(s){var al=sceneAlpha(t,S[s[0]]);if(al<=0)return;c.save();c.globalAlpha=al;s[1](c,d,A,t);c.restore()});
 // brand bar + progress (scenes 2-5)
 var mid=t>S.player[0]&&t<S.outro[0];if(mid){c.save();c.globalAlpha=Math.min(prog(t,S.player[0],S.player[0]+.4),1-prog(t,S.outro[0]-.4,S.outro[0]));
  if(A.logo)drawImgFit(c,A.logo,40,50,110,120);text(c,'@GlockyPickz',W-60,125,{size:38,font:MONO,weight:800,color:GREEN,align:'right',glow:GREEN,blur:12});c.restore()}
 c.fillStyle='rgba(255,255,255,.12)';c.fillRect(0,H-12,W,12);c.fillStyle=GREEN;c.fillRect(0,H-12,W*clamp(t/DUR,0,1),12)}

// Plays the video in a loop on a canvas (preview). Returns stop().
function preview(cv,d,A){var c=cv.getContext('2d'),rain=Rain(),t0=performance.now(),id=0,stopped=false;cv.width=W;cv.height=H;
 function loop(now){if(stopped||!cv.isConnected)return;var t=((now-t0)/1000)%DUR;frame(c,d,A,rain,t);id=requestAnimationFrame(loop)}id=requestAnimationFrame(loop);
 return function(){stopped=true;cancelAnimationFrame(id)}}

function mimeType(){if(typeof MediaRecorder==='undefined')return null;var L=['video/mp4;codecs=avc1.42E01E','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'];
 for(var i=0;i<L.length;i++)try{if(MediaRecorder.isTypeSupported(L[i]))return L[i]}catch(e){}return null}
function supported(){var cv=document.createElement('canvas');return smoothOK()||!!(cv.captureStream&&mimeType())}

// Smooth path: draw every frame at its exact time and encode it with WebCodecs, so no frame is ever
// dropped however slow the device is (and it finishes faster than real time on a fast one).
function smoothOK(){return typeof VideoEncoder!=='undefined'&&typeof VideoFrame!=='undefined'}
function loadMux(cb){if(window.Mp4Muxer)return cb(null);var s=document.createElement('script');s.src='mp4mux.js';s.onload=function(){cb(window.Mp4Muxer?null:'muxer missing')};s.onerror=function(){cb('muxer failed to load')};document.head.appendChild(s)}
function pickCodec(bps,cb){var L=['avc1.640028','avc1.4d0028','avc1.42E028'],i=0;
 (function next(){if(i>=L.length)return cb(null);var codec=L[i++];
  VideoEncoder.isConfigSupported({codec:codec,width:W,height:H,bitrate:bps,framerate:FPS,avc:{format:'avc'}}).then(function(r){r&&r.supported?cb(codec):next()},next)})()}
function recordSmooth(cv,draw,dur,onProgress,onDone,opts,fallback){var bps=opts.bps||8000000,dead=false,enc=null;
 loadMux(function(err){if(dead)return;if(err)return fallback();
  pickCodec(bps,function(codec){if(dead)return;if(!codec)return fallback();
   cv.width=W;cv.height=H;var c=cv.getContext('2d'),N=Math.round(dur*FPS),i=0,failed=null;
   var mux=new Mp4Muxer.Muxer({target:new Mp4Muxer.ArrayBufferTarget(),video:{codec:'avc',width:W,height:H,frameRate:FPS},fastStart:'in-memory'});
   enc=new VideoEncoder({output:function(ch,meta){if(!dead)mux.addVideoChunk(ch,meta)},error:function(e){failed=e}});
   enc.configure({codec:codec,width:W,height:H,bitrate:bps,framerate:FPS,latencyMode:'quality',avc:{format:'avc'}});
   function step(){if(dead)return;if(failed){dead=true;return onDone('Video encoder error: '+(failed.message||failed))}
    var stop=performance.now()+30;
    while(i<N&&performance.now()<stop){if(enc.encodeQueueSize>6){setTimeout(step,4);return}
     draw(c,i/FPS,true);
     var vf=new VideoFrame(cv,{timestamp:Math.round(i*1e6/FPS),duration:Math.round(1e6/FPS)});enc.encode(vf,{keyFrame:i%(FPS*2)===0});vf.close();i++}
    onProgress(i/N*.98);
    if(i<N){setTimeout(step,0);return}
    enc.flush().then(function(){if(dead)return;mux.finalize();try{enc.close()}catch(e){}dead=true;onProgress(1);onDone(null,new Blob([mux.target.buffer],{type:'video/mp4'}),'mp4')},
     function(e){if(!dead){dead=true;onDone('Video encoder error: '+(e&&e.message||e))}})}
   step()})});
 return function(){if(dead)return;dead=true;try{enc&&enc.close()}catch(e){}}}

// Records the whole video. Uses the smooth WebCodecs path when the browser has it, else records in real time.
// encode(cv, draw(c,t,offline), dur, ...): any video drawn by a function of time (POTD, promo). Offline frames come
// at 30 per second, so a 60 Hz effect (the rain) should step twice when `offline` is true.
function encode(cv,draw,dur,onProgress,onDone,opts){opts=opts||{};
 if(smoothOK()&&!opts.realtime){var cancel=null;
  cancel=recordSmooth(cv,draw,dur,onProgress,onDone,opts,function(){cancel=recordRT(cv,draw,dur,onProgress,onDone,opts)});
  return function(){cancel&&cancel()}}
 return recordRT(cv,draw,dur,onProgress,onDone,opts)}
function record(cv,d,A,onProgress,onDone,opts){var rain=Rain();
 return encode(cv,function(c,t,off){if(off)rain.step();frame(c,d,A,rain,t)},DUR,onProgress,onDone,opts)}
function recordRT(cv,draw,dur,onProgress,onDone,opts){opts=opts||{};var mt=mimeType();if(!cv.captureStream||!mt){onDone('This browser cannot record video. Use Chrome, Edge or Safari on a computer or phone.');return function(){}}
 cv.width=W;cv.height=H;var c=cv.getContext('2d'),stream=cv.captureStream(FPS),chunks=[],rec,t0=0,id=0,dead=false;
 try{rec=new MediaRecorder(stream,{mimeType:mt,videoBitsPerSecond:opts.bps||8000000})}catch(e){onDone('Could not start the recorder: '+e.message);return function(){}}
 rec.ondataavailable=function(e){if(e.data&&e.data.size)chunks.push(e.data)};
 rec.onstop=function(){stream.getTracks().forEach(function(tr){tr.stop()});if(dead)return;var blob=new Blob(chunks,{type:mt.split(';')[0]});onDone(null,blob,mt.indexOf('mp4')>-1?'mp4':'webm')};
 function vis(){if(document.hidden&&rec.state==='recording'){dead=true;rec.stop();document.removeEventListener('visibilitychange',vis);onDone('Recording stopped because the tab was hidden. Keep this tab open until it finishes.')}}
 document.addEventListener('visibilitychange',vis);
 draw(c,0,false);rec.start(250);t0=performance.now();
 function loop(now){if(dead)return;var t=(now-t0)/1000;if(t>=dur){draw(c,dur,false);document.removeEventListener('visibilitychange',vis);setTimeout(function(){if(rec.state==='recording')rec.stop()},150);onProgress(1);return}
  draw(c,t,false);onProgress(t/dur);id=requestAnimationFrame(loop)}
 id=requestAnimationFrame(loop);
 return function(){if(dead)return;dead=true;cancelAnimationFrame(id);document.removeEventListener('visibilitychange',vis);try{rec.stop()}catch(e){}}}

root.GPVideo={cta:CTA+' '+CTA_SUB,W:W,H:H,DUR:DUR,load:load,preview:preview,record:record,encode:encode,supported:supported,frame:frame,Rain:Rain,
 kit:{W:W,H:H,FPS:FPS,GREEN:GREEN,RED:RED,AMBER:AMBER,SILVER:SILVER,MUTED:MUTED,BG:BG,HEAD:HEAD,MONO:MONO,SANS:SANS,CTA:CTA,CTA_SUB:CTA_SUB,
  clamp:clamp,prog:prog,easeOut:easeOut,easeBack:easeBack,rr:rr,text:text,wrap:wrap,panel:panel,pill:pill,drawImgFit:drawImgFit,loadImg:loadImg,fontsReady:fontsReady,Rain:Rain}};
})(window);
