/* Promo video (admin tab "POTD" -> Promo). A 1080x1920 vertical ad for the app: what it does, the real track record,
   and real community wins from the Wins tab. Drawn and recorded in the browser with the same engine as the Pick of the
   Day video (pick_video.js / GPVideo.encode). Nothing is uploaded; nothing is changed.
   data = {matches, stats:{w,l,days,ap:{w,l}}|null, wins:[{user,caption,picks,payout,image}], showNames} */
(function(root){
'use strict';
if(!root.GPVideo)return;
var K=root.GPVideo.kit,W=K.W,H=K.H,GREEN=K.GREEN,AMBER=K.AMBER,MUTED=K.MUTED,HEAD=K.HEAD,MONO=K.MONO,SANS=K.SANS;
var clamp=K.clamp,prog=K.prog,easeOut=K.easeOut,easeBack=K.easeBack,rr=K.rr,text=K.text,wrap=K.wrap,panel=K.panel,pill=K.pill,drawImgFit=K.drawImgFit;
var FADE=0.35,WIN_S=3.2;

// Scene windows depend on what is shown (no record scene without stats, one window per win).
function plan(d){var t=0,P=[];function add(k,len,x){P.push({k:k,a:t,b:t+len,x:x});t+=len}
 add('intro',3);add('feat',3.6);if(d.stats&&d.stats.w+d.stats.l>0)add('rec',4);
 if(d.wins&&d.wins.length){add('whead',1.4);d.wins.forEach(function(w,i){add('win',WIN_S,i)})}
 add('outro',4.2);return{scenes:P,dur:t}}
function alpha(t,s,dur){if(t<s.a||t>s.b)return 0;var a=s.a===0?1:prog(t,s.a,s.a+FADE),b=s.b>=dur?1:1-prog(t,s.b-FADE,s.b);return Math.min(a,b)}

function load(d,cb){K.fontsReady(function(){var A={wins:[]},left=1+(d.wins||[]).length;function one(){if(--left===0)cb(A)}
 K.loadImg('assets/logo-swing.png',false,function(i){A.logo=i;one()});
 (d.wins||[]).forEach(function(w,i){K.loadImg(w.image,false,function(im){A.wins[i]=im;one()})})})}

function typed(s,t,a,cps){var n=Math.floor(clamp((t-a)*cps,0,s.length));return s.slice(0,n)}
function money(s){s=String(s||'').trim();var m=s.replace(/[,\s]/g,'').match(/^\+?\$?(\d+(\.\d+)?)\$?$/);return m?'+$'+m[1]:s}

function intro(c,d,A,t,s){var p=easeBack(prog(t,s.a+0.1,s.a+1.1)),k=0.5+0.5*p;
 c.save();c.translate(W/2,820);c.scale(k,k);c.shadowColor=GREEN;c.shadowBlur=40+20*Math.sin(t*3);
 if(A.logo)drawImgFit(c,A.logo,-420,-460,840,920);else text(c,'GP',0,0,{size:300,font:HEAD,color:GREEN});c.restore();
 text(c,typed('CS2 PROPS · GRADED BY AI',t,s.a+0.9,26),W/2,1420,{size:52,font:MONO,weight:800,color:GREEN,glow:GREEN,blur:20,ls:3,max:1000});
 c.save();c.globalAlpha*=prog(t,s.a+1.8,s.a+2.3);text(c,'PrizePicks · Underdog',W/2,1510,{size:44,font:SANS,weight:700,color:'#fff'});c.restore()}

function feat(c,d,A,t,s){text(c,'EVERY CS2 PROP,',W/2,330,{size:92,font:HEAD,color:'#fff',glow:GREEN,blur:16,max:980});
 text(c,'GRADED.',W/2,440,{size:110,font:HEAD,color:GREEN,glow:GREEN,blur:30});
 var rows=[['A+ → F','A letter grade on every PrizePicks & Underdog prop'],['LIVE','Match Centre, live scores and a live prop tracker'],
  [(d.matches?Math.floor(d.matches/1000)+'K+':'9K+'),'Projections built from '+(d.matches?Math.floor(d.matches/1000).toLocaleString()+',000+':'thousands of')+' pro matches']];
 rows.forEach(function(r,i){var a=s.a+0.5+i*0.45,p=easeOut(prog(t,a,a+0.5));if(p<=0)return;var y=640+i*330;
  c.save();c.globalAlpha*=p;c.translate((1-p)*-120,0);panel(c,70,y,W-140,270);
  text(c,r[0],250,y+160,{size:r[0].length>5?66:80,font:HEAD,color:GREEN,glow:GREEN,blur:20,max:300});
  var L=wrap(c,r[1],560,'700 46px '+SANS);L.slice(0,3).forEach(function(l,j){text(c,l,440,y+110+j*58-(L.length-1)*12,{size:46,weight:700,color:'#fff',align:'left'})});c.restore()})}

function rec(c,d,A,t,s){var st=d.stats,n=st.w+st.l,pct=n?st.w/n*100:0;
 text(c,'THE RECORD',W/2,380,{size:96,font:HEAD,color:'#fff',glow:GREEN,blur:16});
 text(c,(st.label||'Every graded pick')+', tracked',W/2,470,{size:46,weight:700,color:MUTED,max:960});
 var p=easeOut(prog(t,s.a+0.3,s.a+1.6)),w=Math.round(st.w*p),l=Math.round(st.l*p);
 panel(c,90,560,W-180,560);
 text(c,w+'–'+l,W/2,800,{size:170,font:HEAD,color:GREEN,glow:GREEN,blur:40,max:860});
 text(c,(pct*p).toFixed(1)+'% hit rate',W/2,930,{size:70,font:MONO,weight:800,color:'#fff'});
 text(c,'Last '+st.days+' days · '+n.toLocaleString()+' settled picks',W/2,1030,{size:40,weight:600,color:MUTED,max:880});
 if(st.ap&&st.ap.w+st.ap.l>=10){c.save();c.globalAlpha*=prog(t,s.a+1.6,s.a+2.1);
  panel(c,180,1200,W-360,220,'rgba(0,255,102,.6)');text(c,'A+ PICKS',W/2,1290,{size:46,font:MONO,weight:800,color:GREEN,ls:4});
  text(c,st.ap.w+'–'+st.ap.l+' ('+(100*st.ap.w/(st.ap.w+st.ap.l)).toFixed(0)+'%)',W/2,1380,{size:76,font:HEAD,color:'#fff'});c.restore()}
 c.save();c.globalAlpha*=0.8;text(c,'Results vary. 18+ · Not financial advice.',W/2,1760,{size:34,color:MUTED});c.restore()}

function whead(c,d,A,t,s){var p=easeBack(prog(t,s.a,s.a+0.6));c.save();c.translate(W/2,900);c.scale(p,p);
 text(c,'COMMUNITY',0,0,{size:120,font:HEAD,color:'#fff',glow:GREEN,blur:20});text(c,'WINS',0,150,{size:190,font:HEAD,color:GREEN,glow:GREEN,blur:50});c.restore();
 c.save();c.globalAlpha*=prog(t,s.a+0.5,s.a+0.9);text(c,'Cashed by our members',W/2,1220,{size:52,weight:700,color:'#fff'});c.restore()}

function win(c,d,A,t,s){var w=d.wins[s.x]||{},im=A.wins[s.x],u=prog(t,s.a,s.b);
 text(c,'COMMUNITY WIN',W/2,170,{size:60,font:MONO,weight:800,color:GREEN,glow:GREEN,blur:18,ls:4});
 var fx=150,fy=230,fw=W-300,fh=1180;panel(c,fx-14,fy-14,fw+28,fh+28);
 c.save();rr(c,fx,fy,fw,fh,28);c.clip();c.fillStyle='#000';c.fillRect(fx,fy,fw,fh);
 if(im){var z=1+0.05*u;c.translate(W/2,fy+fh/2);c.scale(z,z);c.translate(-W/2,-(fy+fh/2));drawImgFit(c,im,fx,fy,fw,fh,false)}
 else text(c,'Slip',W/2,fy+fh/2,{size:60,color:MUTED});c.restore();
 var pay=money(w.payout),p=easeBack(prog(t,s.a+0.4,s.a+0.9));
 if(pay){c.save();c.translate(W/2,1500);c.scale(p,p);c.font='400 96px '+HEAD;var bw=Math.min(c.measureText(pay).width+120,960);rr(c,-bw/2,-80,bw,160,80);
  c.fillStyle=GREEN;c.shadowColor=GREEN;c.shadowBlur=50;c.fill();c.shadowBlur=0;c.fillStyle='#000';c.textAlign='center';c.textBaseline='middle';
  c.font='400 '+(bw>=960?78:96)+'px '+HEAD;c.fillText(pay,0,6);c.restore()}
 var cap=String(w.caption||w.picks||'').trim();c.save();c.globalAlpha*=prog(t,s.a+0.6,s.a+1.0);
 if(cap){var L=wrap(c,'“'+cap+'”',900,'600 42px '+SANS).slice(0,2);L.forEach(function(l,j){text(c,l,W/2,(pay?1650:1530)+j*54,{size:42,weight:600,color:'#fff'})})}
 text(c,d.showNames&&w.user?'@'+w.user:'VIP member',W/2,pay?1790:1700,{size:40,font:MONO,weight:700,color:GREEN});c.restore()}

function outro(c,d,A,t,s){var a=s.a,p=easeBack(prog(t,a,a+0.8));
 c.save();c.translate(W/2,560);c.scale(0.8*p,0.8*p);c.shadowColor=GREEN;c.shadowBlur=60+20*Math.sin(t*4);if(A.logo)drawImgFit(c,A.logo,-380,-420,760,840);c.restore();
 c.save();c.globalAlpha*=prog(t,a+0.4,a+0.9);text(c,'Stop guessing. Get graded.',W/2,1060,{size:60,font:HEAD,color:'#fff',glow:GREEN,blur:18,max:980});c.restore();
 var dp=easeBack(prog(t,a+0.8,a+1.4));c.save();c.translate(W/2,1230);c.scale(dp,dp);c.font='400 76px '+HEAD;var bw=Math.max(c.measureText(K.CTA).width+160,560);
 rr(c,-bw/2,-75,bw,150,75);c.fillStyle=GREEN;c.shadowColor=GREEN;c.shadowBlur=60+25*Math.sin(t*5);c.fill();c.shadowBlur=0;
 c.fillStyle='#000';c.textAlign='center';c.textBaseline='middle';c.fillText(K.CTA,0,6);c.restore();
 c.save();c.globalAlpha*=prog(t,a+1.2,a+1.6);text(c,K.CTA_SUB.toUpperCase(),W/2,1380,{size:50,font:MONO,weight:800,color:'#fff',glow:GREEN,blur:18,ls:4,max:980});c.restore();
 c.save();c.globalAlpha*=prog(t,a+1.5,a+1.9);pill(c,'𝕏 @GlockyPickz',W/2,1520,GREEN,false);
 text(c,'18+ · Not financial advice',W/2,1720,{size:34,color:MUTED});c.restore()}

var DRAW={intro:intro,feat:feat,rec:rec,whead:whead,win:win,outro:outro};
function frame(c,d,A,rain,t,pl){c.globalAlpha=1;c.drawImage(rain.canvas,0,0);
 var v=c.createLinearGradient(0,0,0,H);v.addColorStop(0,'rgba(3,7,5,.55)');v.addColorStop(.5,'rgba(3,7,5,.72)');v.addColorStop(1,'rgba(3,7,5,.6)');c.fillStyle=v;c.fillRect(0,0,W,H);
 pl.scenes.forEach(function(s){var al=alpha(t,s,pl.dur);if(al<=0)return;c.save();c.globalAlpha=al;DRAW[s.k](c,d,A,t,s);c.restore()});
 c.fillStyle=GREEN;c.fillRect(0,H-10,W*t/pl.dur,10)}
function drawer(d,A){var rain=K.Rain(),pl=plan(d);return{dur:pl.dur,draw:function(c,t,off){rain.step();if(off)rain.step();frame(c,d,A,rain,t,pl)}}}
function preview(cv,d,A){var c=cv.getContext('2d'),dr=drawer(d,A),t0=performance.now(),id=0,stop=false;cv.width=W;cv.height=H;
 function loop(now){if(stop||!cv.isConnected)return;dr.draw(c,((now-t0)/1000)%dr.dur,false);id=requestAnimationFrame(loop)}id=requestAnimationFrame(loop);
 return function(){stop=true;cancelAnimationFrame(id)}}
function record(cv,d,A,onProgress,onDone,opts){var dr=drawer(d,A);return root.GPVideo.encode(cv,dr.draw,dr.dur,onProgress,onDone,opts)}
root.GPPromo={load:load,preview:preview,record:record,plan:plan};
})(window);
