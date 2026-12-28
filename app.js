(function(){
'use strict';
var $=function(i){return document.getElementById(i)};
// Grades come from model.js (GPModel): unchanged v1 projection, then a calibrated P(side) and letter from edge vs the book\'s break-even (model v1e).
// Letter from (P(side) - break-even) * 100: A+ >= 18 pts, A >= 15, B+ >= 12, B >= 8, C+ >= 5, C >= 2, D >= 0, else F. Same letters on Over and Under.
// LAN kills and bait-flagged props are capped at C+ (never A/B). Filter reasons show as a flag; they do not themselves change the letter.
// Locked picks never change. Pre-v2 locks show as e.g. "A+ (old)". v2, v1be, and current (v1e) locks show their stored letter.
var GLABEL={'A+':'Strong play','A':'Strong play','B+':'Good play','B':'Play','C+':'Lean','C':'Slight lean','D':'At break-even','F':'Below break-even'};
var GRADE_LEGEND='Grades come from the model chance on the chosen side minus the book\'s break-even (American odds if we have them, else PrizePicks 57.7% / Underdog 53%). A+ = +18 pts or more, A = +15, B+ = +12, B = +8, C+ = +5, C = +2, D = at or just above break-even, F = below break-even. The same letters are used on Overs and Unders. LAN kills and bait props are capped at C+ and are never A/B plays. A flag means a filter fired (few series, team mismatch, stand-in).';
function isPlay(g){return !!g&&(g.grade==='A+'||g.grade==='A'||g.grade==='B+'||g.grade==='B')&&!(g.reasons&&g.reasons.length)}
// hit-rate boxes vs the current line (x/n series over, earlier Maps 1-2 series only): green above 50%, red below
// keys: which boxes. Prop cards (grading) show the season view: SZN, H2H, L20. L5 / L10 / L15 are research windows for the Players tab only.
function hitBoxes(h,keys){if(!h)return '';var NAMES={l5:'L5',l10:'L10',l15:'L15',l20:'L20',h2h:'H2H',szn:'SZN'};return '<div class="hbs">'+(keys||['l5','l10','l15','l20','h2h','szn']).map(function(k){return[NAMES[k],k]}).map(function(a){var v=h[a[1]]||[0,0],x=v[0],n=v[1],c=n?(x/n>0.5?' g':x/n<0.5?' r':''):' na';return '<span class="hb'+c+'" title="'+a[0]+': went over this line in '+x+' of '+n+' series"><i>'+a[0]+'</i>'+(n?x+'/'+n:'–')+'</span>'}).join('')+'</div>'}
function gradeTag(g){return '<span class="gt'+(/^A/.test(g.grade)?' top':gclass(g.grade))+(g.pick==='UNDER'?' u':'')+'"><b>'+esc(g.grade)+'</b><i>'+(g.pick==='UNDER'?'▼ Under':'▲ Over')+'</i>'+(g.reasons&&g.reasons.length?'<u title="'+esc(g.reasons.join('; '))+'">⚑</u>':'')+'</span>'}
function pillTxt(g){return g.grade+' '+g.pick+(g.reasons&&g.reasons.length?' ⚑':'')}
function baitBadge(g){return g&&g.bait?' <span class="pill bait" title="Hit this line in each of the last 5 '+(g.period==='Map 1'?'Map 1 maps':'Maps 1-2 series')+' (met or beat the line)">BAIT</span>':''}
// Display-only ⚠️ for bait or blowout risk (>=30% predicted 13-5-or-wider chance per map). Never changes the letter or pick.
function eloWinp(team,opp,start){if(!team||!opp||typeof GPModel==='undefined'||!GPModel.elo)return null;
 try{var ctx=mctx(),day=String(start||'').slice(0,10)||'9999',ra=GPModel.elo(ctx,team,day),rb=GPModel.elo(ctx,opp,day);return 1/(1+Math.pow(10,(rb-ra)/400))}catch(e){return null}}
function warnOpts(g,extra){extra=extra||{};var shadow=null,pw=null,team=null,opp=null,start='';
 if(g){shadow=extra.shadow||g.blowout||null;if(!shadow&&typeof scoutFor==='function'){var b=scoutFor(g);if(b&&b.s&&b.s.blowout)shadow=b.s.blowout}
  team=extra.team||g.team||'';opp=extra.opp||g.opp||'';start=extra.start||g.start||'';pw=eloWinp(team,opp,start)}
 return{shadow:shadow,winp:pw,period:(g&&g.period)||extra.period,team:team,opp:opp}}
function warnIcon(g,extra){return (typeof GPWarn!=='undefined'&&g)?GPWarn.icon(g,warnOpts(g,extra)):''}
function blowBadge(g,extra){return (typeof GPWarn!=='undefined'&&g)?GPWarn.badge(g,warnOpts(g,extra)):''}
function blowGameLine(g){if(typeof GPWarn==='undefined'||!g||!g.team1||!g.team2)return '';return GPWarn.gameLine(GPWarn.predict({winp:eloWinp(g.team1,g.team2,g.start),team:g.team1,opp:g.team2}))}
var FOLD=(function(){try{return JSON.parse(localStorage.getItem('gp_fold')||'{}')}catch(e){return {}}})();
function fold(key,title,sum,inner,openDef){if(!inner)return '';var op=FOLD[key]!=null?FOLD[key]:!!openDef;return '<details class="fold" data-fold="'+key+'"'+(op?' open':'')+'><summary><span class="fold-t">'+title+'</span>'+(sum?'<span class="fold-s">'+sum+'</span>':'')+'</summary><div class="fold-b">'+inner+'</div></details>'}
document.addEventListener('toggle',function(e){var d=e.target;if(!d||!d.getAttribute||!d.getAttribute('data-fold'))return;FOLD[d.getAttribute('data-fold')]=d.open;try{localStorage.setItem('gp_fold',JSON.stringify(FOLD))}catch(x){}},true);
function blowFlagLine(g,extra){if(typeof GPWarn==='undefined'||!g)return '';var p=GPWarn.predict(warnOpts(g,extra));return p&&p.flagged?GPWarn.propLine(p):''}
function blowPropLine(g,extra){if(typeof GPWarn==='undefined'||!g)return '';return GPWarn.propLine(GPWarn.predict(warnOpts(g,extra)))}
function gradePill(g){return gradeTag(g)+baitBadge(g)+blowBadge(g)+warnIcon(g)}
function pickChance(g){if(!g||g.pPick==null||isNaN(g.pPick))return '';return '<div class="pick-pct'+(g.pick==='UNDER'?' u':'')+'" title="Model chance that this pick hits. This is the same number the letter uses.">'+esc(g.pick)+' '+pc1(g.pPick)+'</div>'}
function glabel(m){return GLABEL[m.grade]+' · '+m.pick+' '+pc1(m.pPick)+(m.reasons&&m.reasons.length?' · ⚑ '+m.reasons.join('; '):'')}
function oldG(lk){return !lk?'':(lk.model==='v2'||lk.model==='v1be'||lk.model==='v1e')?lk.grade:lk.grade+' (old)'} // pre-v2 letters meant something else; v2, v1be, and current v1e locks keep their stored letter
function gradesIn(rows){var all=['A+','B','C','D','F','A+ (old)','B (old)','C (old)','D (old)','F (old)'];rows.forEach(function(x){if(all.indexOf(x.grade)<0)all.push(x.grade)});return all.filter(function(G){return rows.some(function(x){return x.grade===G})})}
var MCTX=null,MCTXN=-1;
function mctx(){if(!MCTX||MCTXN!==DB.length){MCTX=GPModel.build(DB,null,STRENGTH,RANK);MCTXN=DB.length}return MCTX} // STRENGTH = team_strength.json (Cito-derived), null if absent; RANK = players.json ordinal ranks for the v1 same-tier term
function pc1(x){return x==null||isNaN(x)?'–':(x*100).toFixed(1)+'%'}
var ROLES={},ROLES_N={};function rkey(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')}
function roleFor(g){if(!g||!g.player||!g.team||isCombo(g.player))return null;var k=rkey(g.player),r=ROLES_N[k];if(r&&r.r&&r.t&&teq(r.t,g.team))return rshort(r.r);
 var best=null;if(k.length>=4)Object.keys(ROLES_N).forEach(function(n){var x=ROLES_N[n];if(n.length<4||!x.r||!x.t||!teq(x.t,g.team))return;if(k.indexOf(n)>-1||n.indexOf(k)>-1)best=best?'':x.r});return best?rshort(best):null}
function rshort(r){return String(r).replace(/In-game leader/g,'IGL')} // same team, one name inside the other (bo3.gg '1junior' vs board 'junior'); two candidates -> none // roles.json: CS Daily Game roles, used with permission. Display only, shown only when their team matches the prop's team.
var ODDS_CITO=null;function oddsRows(){return (ODDS_CITO||[]).concat((STRENGTH&&STRENGTH.odds)||[])} // match odds for the grade (same files as the lines job)
var STRENGTH=null,DB=[],RANK={},GAMES=[],LINES=[],LINES_FEED=null,HIST=null,META={updated:'',lines_at:'',games_at:'',games_iso:''};
var TABS=[['dash','⌂','Home'],['games','▦','Games'],['lines','↗','Lines'],['grader','⚡','Grader'],['slip','◎','Slip'],['wins','★','Wins'],['players','☰','Players']];
var tab='dash',slip=[],manual=[],sel={player:'',stat:'kills',line:'',opp:''};
function load(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}}
function save(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
slip=load('gp_slip',[]);manual=load('gp_manual',[]);
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function norm(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')}
// ---- time: always 12-hour AM/PM, Central Time
function fmt(iso){if(!iso)return '';var d=new Date(iso);if(isNaN(d))return '';
 return new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).format(d).replace(',',' •').replace(/,/,'')+' CT'}
function ftime(iso){var d=iso?new Date(iso):new Date();return new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit',hour12:true}).format(d)}
function toast(m){var t=$('toast');t.textContent=m;t.classList.remove('hide');clearTimeout(toast.t);toast.t=setTimeout(function(){t.classList.add('hide')},2600)}
// ---- stats
function combos(p){var by={};(p.logs||[]).concat(p.old||[]).forEach(function(l){if((l.n===1||l.n===2)&&l.mid!=null){var g=by[l.mid]=by[l.mid]||{mid:l.mid,date:l.date,opp:l.opp,m:{},kills:0,hs:0,hsOk:true,rd:0,rdOk:true,d:0,dOk:true,a:0,aOk:true,adr:[],ev:{},x:{}};g.m[l.n]=l.map;g.kills+=Number(l.kills)||0;if(l.n===1&&l.kills!=null)g.kills1=Number(l.kills);
 if(l.hs==null)g.hsOk=false;else g.hs+=Number(l.hs)||0;if(l.rd==null)g.rdOk=false;else g.rd+=Number(l.rd)||0;if(l.d==null)g.dOk=false;else g.d+=Number(l.d)||0;if(l.a==null)g.aOk=false;else g.a+=Number(l.a)||0;if(l.adr!=null)g.adr.push(Number(l.adr));if(l.ev)g.ev[l.ev]=1;
 if(l.x)for(var k in l.x){(g.x[k]=g.x[k]||[]).push(l.x[k])}}});
 return Object.keys(by).map(function(k){return by[k]}).filter(function(g){return g.m[1]&&g.m[2]}).map(function(g){var evs=Object.keys(g.ev),x={};for(var k in g.x)x[k]=g.x[k].reduce(function(a,b){return a+b},0);
  return{mid:g.mid,date:g.date,opp:g.opp,maps:g.m[1]+' + '+g.m[2],kills:g.kills,kills1:g.kills1,hs:g.hsOk?g.hs:null,rounds:g.rdOk?g.rd:null,deaths:g.dOk?g.d:null,assists:g.aOk?g.a:null,adr:g.adr.length?g.adr.reduce(function(a,b){return a+b},0)/g.adr.length:null,ev:evs.length===1?evs[0]:null,x:x}}).sort(function(a,b){return a.date<b.date?1:a.date>b.date?-1:(String(a.mid)<String(b.mid)?1:String(a.mid)>String(b.mid)?-1:0)})}
function map1Combos(p){var by={},order=[];(p.logs||[]).concat(p.old||[]).forEach(function(l){if(l.n!==1||l.mid==null)return;if(by[l.mid])return;
  by[l.mid]={mid:l.mid,date:l.date,opp:l.opp,maps:l.map||'Map 1',kills:l.kills==null?null:Number(l.kills),hs:l.hs==null?null:Number(l.hs),rounds:(l.rd==null||l.rd<13)?null:Number(l.rd),deaths:l.d==null?null:Number(l.d),adr:l.adr==null?null:Number(l.adr),ev:l.ev||null};order.push(l.mid)});
 return order.map(function(k){return by[k]}).sort(function(a,b){return a.date<b.date?1:a.date>b.date?-1:(String(a.mid)<String(b.mid)?1:String(a.mid)>String(b.mid)?-1:0)})}
function seriesFor(p,period){return (typeof GPMap1!=='undefined'&&GPMap1.isMap1({period:period}))||(period==='Map 1')?map1Combos(p):combos(p)}
function mean(a){return a.length?a.reduce(function(x,y){return x+y},0)/a.length:null}
function sd(a){var m=mean(a);return a.length?Math.sqrt(mean(a.map(function(x){return (x-m)*(x-m)}))):0}
function nums(cs,st){return cs.map(function(c){return c[st]}).filter(function(x){return x!=null})}
function tier(r){return r<=5?'Top 5':r<=15?'Top 6-15':r<=30?'Top 16-30':'Top 31+'}
// ---- days (Central), team matching, live status
// Central date: one shared formatter (building an Intl formatter per call was the Games-tab lag), memoized per timestamp string
var CDAY_F=null,CDAY_M={},CDAY_N=0;
function cday(iso){if(iso&&CDAY_M.hasOwnProperty(iso))return CDAY_M[iso];var d=iso?new Date(iso):new Date();if(isNaN(d))return '';
 if(!CDAY_F)CDAY_F=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
 var o={};CDAY_F.formatToParts(d).forEach(function(p){o[p.type]=p.value});var r=o.year+'-'+o.month+'-'+o.day;
 if(iso){if(++CDAY_N>20000){CDAY_M={};CDAY_N=0}CDAY_M[iso]=r}return r}
function addDays(ymd,n){var d=new Date(ymd+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function dayLabel(ymd){var t=cday();if(ymd===t)return 'Today';if(ymd===addDays(t,1))return 'Tomorrow';return new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'}).format(new Date(ymd+'T12:00:00Z'))}
var TN_M={};function tn(s){var k=s==null?'':String(s);return TN_M.hasOwnProperty(k)?TN_M[k]:(TN_M[k]=GPModel.tn(k))} // team key with book/bo3.gg aliases (model.js TEAM_ALIASES)
function teq(a,b){a=tn(a);b=tn(b);if(!a||!b)return false;var x=function(k){return k.indexOf('ex')===0&&k.length>5?k.slice(2):k};return a===b||x(a)===x(b)} // "ex-Alter Ego" = Alter Ego roster (same as grader.py)
// Display only: this-season Maps 1-2 average vs opp over the last `n` meetings dated strictly before `before`.
// Not an input to the v1e projection or letter. If fewer than n meetings exist, uses those. None -> "–".
function h2hSeasonWindow(cs,st,opp,n,before){before=before||'9999';if(!opp)return{n:0,avg:null,txt:'–'};
 var yr=before!=='9999'?String(before).slice(0,4):(cs.length&&cs[0].date?String(cs[0].date).slice(0,4):String(new Date().getFullYear()));
 var rows=cs.filter(function(c){return c.date<before&&String(c.date).slice(0,4)===yr&&teq(c.opp,opp)&&c[st]!=null});
 var w=rows.slice(0,n),avg=mean(nums(w,st));if(!w.length||avg==null)return{n:0,avg:null,txt:'–'};
 return{n:w.length,avg:avg,txt:'avg '+avg.toFixed(1)+' over '+w.length+' meeting'+(w.length===1?'':'s')}}
function h2hSeasonRows(cs,st,opp,before){return[10,15].map(function(n){var h=h2hSeasonWindow(cs,st,opp,n,before);return{k:'H2H last '+n+' (this season)',txt:h.txt,v:null,n:h.n||'',f:1}})}
function NOW(){return Date.now()}
function boN(b){var n=parseInt(String(b==null?'':b).replace(/\D/g,''),10);return isNaN(n)?null:n}
function isLive(g){if(g.status!=='finished'&&citoFor(g)&&new Date(g.start).getTime()<NOW()+30*60000)return true;if(g.status!=='live')return false;var n=boN(g.bo),age=(NOW()-new Date(g.start).getTime())/3600000;
 if(n&&n>=3&&g.s1!=null&&g.s2!=null&&Math.max(g.s1,g.s2)>=Math.floor(n/2)+1)return false;
 return age<({1:3,3:8,5:12}[n]||12)}
function isUp(g){if(g.status==='live'||g.status==='finished')return false;return new Date(g.start).getTime()>NOW()-10*60000}
function liveGames(){return GAMES.filter(function(g){return isLive(g)&&gameHasBookLines(g)})}
function upGames(){return GAMES.filter(function(g){return isUp(g)&&gameHasBookLines(g)})}
function liveFor(team){return liveGames().some(function(g){return teq(g.team1,team)||teq(g.team2,team)})}
function gamesAge(){var u=META.games_iso;if(!u||u.indexOf('T')<0)return null;var m=(NOW()-new Date(u).getTime())/60000;return isNaN(m)?null:m}
function rankOf(name){var k=norm(name);for(var t in RANK)if(norm(t)===k)return RANK[t];return null}
// ---- player matching: exact name first, then safe fallbacks (so spelling differences between the lines feed and the stats still match)
// ALIASES: add "name on the lines" : "name in the stats" for any player the automatic rules can't or shouldn't match.
var ALIASES={"4Z":"EP.-4Z","Ag1l":"agl","koala":"koaLx","EmiliaQAQ":"Emilia-3-","abizz":"abz","npl":"nipl","Jee":"NHJee-","tex1y":"SUN.tex1y","tutu":"NH_tutu0817"};
function canon(s){var k=norm(s).replace(/0/g,'o').replace(/1/g,'i').replace(/3/g,'e').replace(/4/g,'a').replace(/5/g,'s').replace(/7/g,'t');return k.replace(/(.)\1+/g,'$1')}
var IDX=null,IDXN=-1,FM={};
function pIndex(){if(IDX&&IDXN===DB.length)return IDX;IDX={exact:{},canon:{}};IDXN=DB.length;FM={};
 DB.forEach(function(p){var e=norm(p.name),c=canon(p.name);(IDX.exact[e]=IDX.exact[e]||[]).push(p);(IDX.canon[c]=IDX.canon[c]||[]).push(p)});return IDX}
function nlogs(p){return (p.logs||[]).length}
function pickBest(a){return a.slice().sort(function(x,y){return nlogs(y)-nlogs(x)})[0]}
// Cito fallback players (players_cito.json, cito_players.py) that players.json has no entry for, same name + team. Same rule as
// grader.merge_cito, so the site grades the same props the hourly job locks.
function mergeCito(pl,c){pl=GPModel.joinRenamed(pl);var extra=(c&&c.players)||[];if(!extra.length)return pl;var have={};pl.forEach(function(p,i){(have[canon(p.name)]=have[canon(p.name)]||[]).push([p.team,i])});
 var past=function(a){return a.map(function(l){return Object.assign({},l,{old:1})})},day=function(l){return String(l.date||"").slice(0,10)};
 var out=pl.slice();extra.forEach(function(e){var el=e.logs||[],eo=e.old||[];if(!el.length&&!eo.length)return;var ks=[canon(e.name)].concat(ALIASES[e.name]?[canon(ALIASES[e.name])]:[]);
  var same=[];ks.forEach(function(k){(have[k]||[]).forEach(function(t){if(teq(t[0],e.team))same.push(t[1])})});
  if(same.length){var i=same.reduce(function(a,b){return nlogs(out[b])>nlogs(out[a])?b:a}),L=out[i].logs||[];
   if(L.length&&!out[i].old&&GPModel.fullSeries(L)<GPModel.MIN_SERIES){var first=L.map(day).sort()[0],old=past(el.concat(eo).filter(function(l){return (day(l)||'9')<first}));if(old.length)out[i]=Object.assign({},out[i],{old:old})}return}
  var q={name:e.name,team:e.team,logs:el,src:'cito'};if(eo.length)q.old=past(eo);out.push(q)});return out}
function find(name,team){
 var ix=pIndex(),k=norm(name),mk=k+'|'+norm(team||'');if(mk in FM)return FM[mk];
 var r=null,ex=ix.exact[k];
 var onTeam=function(a){return team?(a||[]).filter(function(p){return teq(p.team,team)}):(a||[])};
 if(ex){var exT=onTeam(ex);if(exT.length)r=pickBest(exT)}
 if(!r&&ALIASES[name]){var a=onTeam(ix.exact[norm(ALIASES[name])]);if(a.length)r=pickBest(a)}
 if(!r&&k.length>=3){
  var cs=ix.canon[canon(name)];
  if(cs){var pool=onTeam(cs);if(pool.length===1)r=pool[0]}
 }
 if(!r&&team){ // same team only: one name contained in the other (tags like "EP.-4Z"), real history required
  var c=canon(name),cand=DB.filter(function(p){if(!teq(p.team,team)||nlogs(p)<3)return false;var d=canon(p.name),sh=d.length<c.length?d:c,lo=d.length<c.length?c:d;var a3=String(name).toLowerCase().replace(/[^a-z0-9]/g,''),b3=String(p.name).toLowerCase().replace(/[^a-z0-9]/g,'');return (sh.length>=4&&lo.indexOf(sh)>-1)||(a3.length===3&&b3.length>3&&(b3.indexOf(a3)===0||b3.slice(-3)===a3))});
  if(cand.length===1)r=cand[0]}
 if(!r&&team){ // bo3.gg tags around the nickname ("GL `iM-", "SG-fame-", "LODIS|Qlocuu"): one tag-free part equals the name. Same as grader.py find.
  var c2=canon(name),cand2=DB.filter(function(p){return teq(p.team,team)&&nlogs(p)>=6&&String(p.name).split(/[^0-9A-Za-z]+/).filter(Boolean).map(canon).indexOf(c2)>-1});
  if(cand2.length===1)r=cand2[0]}
 if(!r&&team&&ex&&ex.length===1&&k.length>=4&&nlogs(ex[0])>=20)r=ex[0]; // moved team: the only player with exactly this name, with real history
 FM[mk]=r||undefined;return FM[mk]}
// ---- grader v2 (model.js): decayed per-round rate shrunk to the team, Elo strength + expected rounds, negative binomial P(over)
// o = {team, book, odds, before}; before = 'YYYY-MM-DD' grades with data from before that day only (track record)
// LAN data: match type from games.json ev (bo3.gg), else the 3-day rule on the teams' last logged maps (GPModel.matchEv, same as grader.py).
function evFor(team,opp,start){if(!opp)return[null,null];return GPModel.matchEv(mctx(),team,opp,start||new Date().toISOString(),GAMES)}
function knownMaps(team,opp,start){var out=[];
 if(typeof mctx==='function'&&typeof DB!=='undefined'&&DB.length&&typeof GPModel!=='undefined'&&GPModel.confirmedMaps){try{out=GPModel.confirmedMaps(mctx(),team,opp,start)||[]}catch(e){out=[]}}
 if(out.length)return out;
 var day=String(start||'').slice(0,10);
 (typeof GAMES!=='undefined'?GAMES:[]).forEach(function(g){
  if(!((teq(g.team1,team)&&teq(g.team2,opp))||(teq(g.team2,team)&&teq(g.team1,opp))))return;
  if(day&&String(g.start||'').slice(0,10)!==day)return;
  var L=typeof LIVE!=='undefined'&&LIVE[g.id], names=[];
  ((L&&L.maps)||[]).forEach(function(x){var n=GPModel.normMap?GPModel.normMap(x.map):null;if(n)names.push(n)});
  if(names.length)out=names});
 return out}
function grade(p,st,line,opp,o){o=o||{};var cs=seriesFor(p,o.period);var v=nums(cs,st);if(!v.length||isNaN(line))return null;
 var evr=o.ev!==undefined?[o.ev,o.evSrc||null]:evFor(o.team||p.team,opp,o.start||o.before);
 var before=o.before||(o.start?String(o.start).slice(0,10):'9999'),maps=o.maps||knownMaps(o.team||p.team,opp,o.start||before);
 // opponent adjustment by event tier (model.js oppAdjust): needs the match start; tier from games.json (bo3.gg tier_rank)
 var tier=o.start&&opp?GPModel.matchTier(o.team||p.team,opp,o.start,GAMES):null;
 var m=GPModel.grade(mctx(),p,st,line,opp,{team:o.team||'',book:o.book,odds:o.odds,before:before,period:o.period,ev:evr[0],maps:maps,shrink:o.shrink,start:o.start,name:o.name,tier:tier,pw:GPModel.oddsPw(oddsRows(),o.team,opp,o.name)});if(!m){var nb=cs.filter(function(c){return c.date<before}).length;return nb<GPModel.MIN_SERIES?{missing:p.name,thin:nb}:null}
 var yr=cs.length?cs[0].date.slice(0,4):'',last=nums(cs.filter(function(c){return c.date.slice(0,4)===yr}),st),over=last.filter(function(x){return x>line}).length; // full season (calendar year), not a short window
 var det=m.v1||{},lan=det.lan&&det.lan.used?{n:det.lan.n,src:evr[1],adr:det.lan.adrLan}:null,comp=(det.parts||[]).map(function(p){return{k:p.label+' (weight '+p.w.toFixed(2)+')',v:p.v,n:p.nLan!=null?p.nLan+' LAN of '+p.n:p.n,f:1}});
 if(opp)comp=comp.concat(h2hSeasonRows(cs,st,opp,o.before));
 if(det.adr5!=null||det.adrc!=null){comp.push({k:'ADR nudge (last 5 vs all series, cap 5%)'+(lan&&lan.adr?' · LAN data':''),v:det.adrUsed?((det.adrMult-1)*100):null,n:det.adrN5,f:1,u:'%'});
  if(det.adr5!=null)comp.push({k:'ADR, last 5 series',v:det.adr5,n:det.adrN5,f:1});
  if(det.adrc!=null)comp.push({k:'ADR, all series',v:det.adrc,n:det.adrN,f:1})}
 var mb=det.map;if(mb){var lab=mb.src==='known'?'Per-map average ('+((mb.maps||[]).join(', ')||'known maps')+', k=5 shrink)':'Per-map average (expected maps, k=5 shrink)';
  comp.push({k:lab,v:mb.avg,n:mb.n,f:1});if(mb.used&&mb.pre!=null&&mb.proj!=null)comp.push({k:'Projection after per-map shrink',v:mb.proj,n:mb.n,f:1})}
 if(m.underBe&&m.underBe.applied)comp.push({k:'P(under) vs break-even (F if at least +3pp, else D)',v:m.underBe.epp,n:null,f:1,u:'pp'});
 var used=(det.parts||[]).filter(function(p){return p.v!=null}),mix=used.map(function(p){return p.label+' '+p.v.toFixed(1)+' \xd7 '+p.w.toFixed(2)}).join(', ');
 var redis=det.weightSum!=null&&Math.abs(det.weightSum-1)>1e-6,nudgeTxt=det.adrUsed?(', then an ADR nudge of '+(det.adrMult>=1?'+':'')+((det.adrMult-1)*100).toFixed(1)+'% (capped at 5%) from last 5 series vs overall ADR'):', with no ADR nudge';
 var beNote='The letter is from the model chance on this pick minus the book\'s break-even (same cutoffs on Over and Under)';
 if(m.gradeCap&&m.gradeCap.applied)beNote+='. Capped at C+ from '+m.gradeCap.preGrade+' because this is a '+(m.gradeCap.reason||'').replace('lan_kills','LAN kills prop').replace('bait','bait-flagged prop').replace('+',' and a ');
 if(opp)beNote+='. H2H last 10 / last 15 (this season) are shown for reference only and are not used in the projection or the letter';
 var adj='Projection '+m.proj.toFixed(1)+' is the v1 mix'+(mix?': '+mix:'')+(redis?' (missing windows dropped, their weight redistributed)':'')+nudgeTxt+(function(){var mb=det.map;if(!mb||!mb.used||mb.avg==null)return '';var from=mb.pre!=null?mb.pre.toFixed(1):'';var to=mb.proj!=null?mb.proj.toFixed(1):m.proj.toFixed(1);var src=mb.src==='known'?('his '+((mb.maps||[]).join(' + ')||'known map')+' average of '+mb.avg.toFixed(1)+' ('+mb.n+' maps)'):('his expected-map average of '+mb.avg.toFixed(1)+' ('+mb.n+' maps, from the map-pool veto weights)');return '. Then shrunk toward '+src+', moving the projection from '+from+' to '+to})()+shrinkTxt(m)+'. P(over) '+pc1(m.pOver)+(m.pPush>0.0005?' (push '+pc1(m.pPush)+')':'')+'. P(pick) '+pc1(m.pPick)+'. Break-even '+pc1(m.be)+(o.book?' ('+o.book+')':' (PrizePicks default)')+'. Edge '+(m.edgePP>=0?'+':'')+m.edgePP.toFixed(1)+' pts. '+beNote+(m.reasons.length?'. Flag: '+m.reasons.join('; '):'');
 if(lan)adj='LAN data: this is a LAN match ('+(lan.src==='games'?'bo3.gg event type':'teams played LAN in the last 3 days')+'), so every input uses only '+p.name+'\'s LAN '+(o.period&&GPModel.isMap1Period(o.period)?'Map 1s':'series')+' ('+lan.n+' before this match), blended with overall when thin: Last 10 / Last 3 fill missing slots with the overall value, season / h2h / tier = (n\xb7LAN + 5\xb7overall)/(n+5), ADR nudge from LAN rows when 3+ of the last 5 LAN series have ADR. '+adj;
 var label=glabel(m);
 return{lan:lan,player:p.name,team:p.team,stat:st,line:line,period:o.period||m.period||'Maps 1-2',opp:opp||'',proj:+m.proj.toFixed(1),edge:+m.edge.toFixed(1),grade:m.grade,label:label,pick:m.pick,pOver:m.pOver,pPick:m.pPick,be:m.be,edgePP:m.edgePP,reasons:m.reasons,comp:comp,over:over,of:last.length,sd:+sd(last).toFixed(1),cs:cs,cs12:((typeof GPMap1!=='undefined'&&GPMap1.isMap1({period:o.period}))||o.period==='Map 1')?combos(p):cs,adj:adj,book:o.book||'',hits:m.hits||null,bait:!!m.bait,v1:m.v1||null}}
// ---- combo props ("A + B + C"): sum of each player's own projection vs the combined line
function shrinkTxt(m){return m&&m.shrink!=null&&m.shrink!==1&&m.projRaw!=null?'. Then a uniform '+Math.round((1-m.shrink)*100)+'% projection shrink ('+m.projRaw.toFixed(1)+' \xd7 '+m.shrink+' = '+m.proj.toFixed(1)+'), which the pick and letter use':''}
function isCombo(n){return String(n||'').indexOf('+')>-1}
function gradeCombo(name,team,st,line,opp,o){o=o||{};
 var names=String(name).split('+').map(function(x){return x.trim()}).filter(Boolean);if(names.length<2||isNaN(line))return null;
 var ps=[],series=[];
 for(var i=0;i<names.length;i++){var p=find(names[i],team);if(!p)return{missing:names[i]};ps.push(p);series.push(seriesFor(p,o.period))}
 var evr=o.ev!==undefined?[o.ev,null]:evFor(team||ps[0].team,opp,o.start||o.before),before=o.before||(o.start?String(o.start).slice(0,10):'9999'),maps=o.maps||knownMaps(team||ps[0].team,opp,o.start||before),m=GPModel.gradeCombo(mctx(),ps,names,st,line,opp,{team:team||'',book:o.book,odds:o.odds,before:before,period:o.period,ev:evr[0],maps:maps,shrink:o.shrink});if(!m)return{missing:names[0]};
 var parts=m.parts.map(function(x){return{name:x.name,proj:+x.proj.toFixed(1),n:x.n}}),proj=m.proj;
 var joint=[];if(series.length){series[0].forEach(function(c0){var rows=[c0],ok=true;for(var j=1;j<series.length;j++){var m=series[j].filter(function(c){return String(c.mid)===String(c0.mid)})[0];if(!m){ok=false;break}rows.push(m)}
  if(!ok||rows.some(function(r){return r[st]==null}))return;joint.push({mid:c0.mid,date:c0.date,opp:c0.opp,maps:c0.maps,kills:rows.reduce(function(a,r){return a+r.kills},0),hs:rows.every(function(r){return r.hs!=null})?rows.reduce(function(a,r){return a+r.hs},0):null})})}
 proj=+proj.toFixed(1);var edge=proj-line;
 var label=glabel(m);
 var last=nums(joint.slice(0,10),st),over=last.filter(function(x){return x>line}).length;
 return{player:name,team:team||'',stat:st,line:line,period:o.period||m.period||'Maps 1-2',opp:opp||'',proj:proj,edge:+edge.toFixed(1),grade:m.grade,label:label,pick:m.pick,pOver:m.pOver,pPick:m.pPick,be:m.be,edgePP:m.edgePP,reasons:m.reasons,
  comp:parts.map(function(x){return{k:x.name+' projection',v:x.proj,n:x.n,f:1}}).concat(opp?h2hSeasonRows(joint,st,opp,o.before):[]),over:over,of:last.length,sd:+sd(last).toFixed(1),cs:joint,book:o.book||'',
  adj:'Combo: the sum of each player\'s own projection ('+parts.map(function(x){return x.name+' '+x.proj}).join(' + ')+')'+shrinkTxt(m)+', P(over) '+pc1(m.pOver)+', break-even '+pc1(m.be)+', edge '+(m.edgePP>=0?'+':'')+m.edgePP.toFixed(1)+'pp'+(m.reasons.length?'. No play: '+m.reasons.join('; '):'')+'. The letter is from the model chance on this pick minus the book\'s break-even (LAN kills combos are capped at C+). Chart and over count use only series where all '+names.length+' played together'+(joint.length?' ('+joint.length+' found)':' (none found yet)'),bait:false}}
function gradeFor(name,team,st,line,opp,o){o=o||{};if(isCombo(name))return gradeCombo(name,team,st,line,opp,o);var p=find(name,team);return p?grade(p,st,line,opp,{name:name,team:team||'',book:o.book,odds:o.odds,before:o.before,period:o.period,start:o.start,shrink:o.shrink}):null}
function gclass(g){return g==='A+'||g==='A'||g==='B+'||g==='B'?'':g==='C+'||g==='C'||g==='D'?' mid':' low'}
function sname(s,period){var per=(typeof GPMap1!=='undefined'?GPMap1.periodOf({period:period}):(period||'Maps 1-2'));return (s==='hs'?'Headshots':'Kills')+' '+per}
function normStat(s){s=String(s||'').toLowerCase();return s.indexOf('head')>-1||s==='hs'?'hs':s.indexOf('kill')>-1?'kills':null}
// ---- all lines = feed + manual
function acceptedRaw(l){if(!normStat(l.stat))return false;var per=typeof GPMap1!=='undefined'?GPMap1.periodOf(l):(l.period||'Maps 1-2');if(per!=='Maps 1-2'&&per!=='Map 1')return false;return typeof GPMap1==='undefined'||GPMap1.isPpUd(l)}
function allLines(both){var out=[],now=NOW();
 LINES.concat(manual).forEach(function(l,i){if(typeof GPBoard!=='undefined'&&!GPBoard.isCurrentBoardLine(l,now))return;if(!acceptedRaw(l))return;var st=normStat(l.stat),per=typeof GPMap1!=='undefined'?GPMap1.periodOf(l):(l.period||'Maps 1-2');
 var combo=isCombo(l.player),p=combo?null:find(l.player,l.team);var o={player:l.player,team:l.team||(p&&p.team)||'',stat:st,line:+l.line,opp:l.opponent||'',src:l.src||'feed',idx:i,book:l.book||'',odds:l.odds,start:l.starts_at||'',period:per};var G=gradeFor(l.player,l.team,st,o.line,o.opp,{book:o.book,odds:o.odds,period:per,start:o.start});o.g=G&&!G.missing?G:null;o.miss=G&&G.missing?G.missing:'';o.thin=G&&G.thin!=null?G.thin:null;out.push(o)});
 if(!both&&typeof GPMap1!=='undefined')out=GPMap1.linesTabLines(out,tn,function(iso){return iso?cday(iso):cday()});
 return out}
var BK_C=null;
function dayFn(iso){return iso?cday(iso):cday()}
function bookGameKeySet(){var ck=FEED_V+'|'+manual.length+'|'+LINES.length+'|'+((HIST||PREG||[]).length);if(BK_C&&BK_C.k===ck)return BK_C.v;
 var src=allLines().slice();(HIST||PREG||[]).forEach(function(e){src.push({player:e.player,team:e.team,opponent:e.opponent,opp:e.opponent,start:e.start,stat:e.stat,period:e.period,book:e.book,line:e.line,src:e.src})});
 var keys=typeof GPMap1!=='undefined'?GPMap1.listedGameKeys(src,tn,dayFn):{};return(BK_C={k:ck,v:keys}).v}
function gameHasBookLines(g){return typeof GPMap1!=='undefined'&&GPMap1.gameIsListed(g,bookGameKeySet(),tn,dayFn)}
function startedHasBookLines(m){if(!m)return false;if(gameHasBookLines({team1:m.t1,team2:m.t2,start:m.start}))return true;var rows=Object.keys(m.props||{}).map(function(k){return m.props[k]});if(typeof GPMap1!=='undefined')rows=GPMap1.linesTabLines(rows,tn,dayFn).filter(GPMap1.isPpUd);return !!rows.length}
function boardEmpty(){return typeof GPBoard!=='undefined'&&GPBoard.isEmptyBoard(LINES_FEED,LINES,NOW())}
function emptyBoardHtml(){if(!boardEmpty())return '';var msg=esc(GPBoard.emptyMessage(LINES_FEED,NOW())),stale=LINES_FEED&&LINES_FEED.stale?'<div class="warn">The last pull failed, so this may be out of date.</div>':'';return '<div class="empty-board">'+msg+'</div>'+stale}
// ---- views
function chips(){var lv=liveGames().length,up=upGames().length,n=typeof GPBoard!=='undefined'?GPBoard.visibleFeedLines(LINES,NOW()).length:LINES.length;
 $('chips').innerHTML='<span class="chip'+(lv?' g':'')+'"><b>'+lv+'</b> live</span><span class="chip"><b>'+up+'</b> upcoming</span><span class="chip"><b>'+n+'</b> props up</span><span class="chip" title="Player stats last updated">Stats <b>'+esc(String(META.updated||'—').slice(5).replace('-','/'))+'</b></span>'}
// Shadow tab: admin only. The Worker hands out lines_history.json only to the admin (key header, or your logged-in admin account), so HIST loaded there means admin.
// On the public github.io copy that file is open to anyone, so there the tab needs the admin key on the device.
function shadowOK(){return !!HIST&&(!!adminKey()||!/github\.io$/i.test(location.hostname))}
function tabs(){return TABS.concat(shadowOK()?[['shadow','◐','Shadow'],['potd','▶','POTD'],['tennis','●','Tennis'],['hockey','◆','Hockey'],['nba','●','NBA']]:[])}
// Tab icons: one line-drawn set. Phones show five tabs plus More; desktop shows them all in the top bar.
var ICO={dash:'<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',games:'<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',lines:'<path d="M4 17l5-6 4 4 7-9"/><path d="M15 6h5v5"/>',grader:'<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',slip:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',wins:'<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3 5M17 6h3c0 3-1 5-3 5M12 14v4M8 20h8"/>',players:'<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-4 2.500-6 6-6s6 2 6 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .8 3 2.700 3 5.500"/>',shadow:'<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500v17M12 7l6 0M12 12h8.500M12 17h6"/>',potd:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>',tennis:'<circle cx="12" cy="12" r="8.500"/><path d="M5.500 6.500c4 3 4 8 0 11M18.500 6.500c-4 3-4 8 0 11"/>',nba:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.600 5.600c3.600 3.600 3.600 9.200 0 12.800M18.400 5.600c-3.600 3.600-3.600 9.200 0 12.800"/>',hockey:'<path d="M17 3l-5 13H5a2 2 0 0 0 0 4h8.500a2 2 0 0 0 1.900-1.300L21 4.500z"/>',more:'<circle cx="5" cy="12" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="19" cy="12" r="1.500"/>'},NAVMORE=false;
function ico(k){return '<svg viewBox="0 0 24 24" aria-hidden="true">'+(ICO[k]||'')+'</svg>'}
function nav(){var T=tabs(),btn=function(t){return '<button data-t="'+t[0]+'" class="'+(tab===t[0]?'on':'')+'"'+(tab===t[0]?' aria-current="page"':'')+'>'+ico(t[0])+'<span>'+t[2]+'</span></button>'},rest=T.slice(5),cur=rest.filter(function(t){return t[0]===tab})[0];
 $('navBot').innerHTML=T.slice(0,5).map(btn).join('')+'<button data-act="navmore" class="'+(cur||NAVMORE?'on':'')+'" aria-expanded="'+NAVMORE+'">'+ico(cur&&!NAVMORE?cur[0]:'more')+'<span>'+(cur&&!NAVMORE?cur[2]:'More')+'</span></button>'+(NAVMORE?'<div class="nav-more">'+rest.map(btn).join('')+'</div>':'');
 $('navTop').innerHTML=T.map(btn).join('')}
function roster(team){return DB.filter(function(p){return teq(p.team,team)}).map(function(p){return p.name})}

// Official match streams from games.json (bo3.gg match detail). Embeds: Twitch and YouTube only, never a proxy.
// Twitch parent must include the production hosts plus the current hostname (Pages preview, localhost, etc.).
function twitchParents(){var req=["glockys-cs2-props.dpe364.workers.dev","glockypickz.github.io"],h=(typeof location!=="undefined"&&location.hostname)||"";
 if(h&&req.indexOf(h)<0)req.push(h);return req}
function ytId(u){var m=String(u||"").match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|live\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);return m?m[1]:null}
function twitchChan(u){var s=String(u||""),q=s.match(/player\.twitch\.tv\/?\?[^#]*channel=([A-Za-z0-9_]+)/i);if(q)return q[1];
 var p=s.match(/twitch\.tv\/([A-Za-z0-9_]+)/i);return p&&["videos","directory","settings","p","popout"].indexOf(p[1].toLowerCase())<0?p[1]:null}
function kickChan(u){var m=String(u||"").match(/(?:player\.)?kick\.com\/([A-Za-z0-9_]+)/i);return m?m[1]:null}
function platName(p){return p==="twitch"?"Twitch":p==="youtube"?"YouTube":p==="kick"?"Kick":(p||"Stream")}
function streamInfo(s){var url,plat,name,lang,official;
 if(typeof s==="string"){url=s;plat="";name="";lang="";official=false}
 else if(s&&typeof s==="object"){url=s.url||"";plat=s.platform||"";name=s.name||"";lang=s.language||"";official=!!s.official}
 else return null;
 if(!/^https:\/\//.test(url))return null;
 if(!plat){if(ytId(url))plat="youtube";else if(twitchChan(url))plat="twitch";else if(kickChan(url))plat="kick"}
 if(!name)name=twitchChan(url)||kickChan(url)||ytId(url)||"";
 var embed=null;
 if(plat==="twitch"&&twitchChan(url))embed="https://player.twitch.tv/?channel="+encodeURIComponent(twitchChan(url))+"&parent="+twitchParents().map(encodeURIComponent).join("&parent=");
 else if(plat==="youtube"&&ytId(url))embed="https://www.youtube.com/embed/"+encodeURIComponent(ytId(url));
 var label=platName(plat)+(name?" · "+name:"")+(lang?" · "+String(lang).toUpperCase():"")+(official?" · official":"");
 return {url:url,platform:plat,name:name,language:lang,official:official,embed:embed,label:label||url}}
function gameStreams(g){var out=[],seen={};(g&&g.streams||[]).forEach(function(s){var i=streamInfo(s);if(!i||seen[i.url])return;seen[i.url]=1;out.push(i)});return out}
function streamBlock(g,emptyNote){var xs=gameStreams(g);
 if(!xs.length)return emptyNote?'<div class="muted">No stream listed</div>':'';
 var open=sel.watch&&String(sel.watch.id)===String(g.id),best=0;xs.forEach(function(x,i){if(!x.embed)return;if(!xs[best].embed)best=i;else if(x.official&&!xs[best].official)best=i});
 var idx=open&&xs[sel.watch.s]&&xs[sel.watch.s].embed?sel.watch.s:best;
 var links='<div class="slinks">'+xs.map(function(x){return '<a class="slink" href="'+esc(x.url)+'" target="_blank" rel="noopener">'+esc(x.label)+'</a>'}).join("")+"</div>";
 var can=xs.some(function(x){return x.embed}),wbtn=can?'<button class="g" data-act="watch" data-i="'+g.id+'" data-s="'+(open?idx:best)+'">'+(open?"Hide player":"Watch")+"</button>":"";
 var player="";
 if(open&&xs[idx]&&xs[idx].embed){var alts=xs.map(function(x,i){return x.embed?'<button class="g'+(i===idx?" on":"")+'" data-act="watch" data-i="'+g.id+'" data-s="'+i+'">'+esc(platName(x.platform)+(x.name?" · "+x.name:""))+"</button>":""}).join("");
  player='<div class="player"><div class="player-frame"><iframe src="'+esc(xs[idx].embed)+'" title="'+esc(xs[idx].label)+'" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe></div>'+(alts?'<div class="slinks">'+alts+"</div>":"")+"</div>"}
 return '<div class="streams">'+links+"</div>"+wbtn+player}
function evBadge(g){return typeof GPLan!=='undefined'?GPLan.badge(g,GAMES):''}
function evBadgeLine(l){return typeof GPLan!=='undefined'?GPLan.badgeForLine(l,GAMES,{tn:tn,day:dayFn}):''}
function gameCard(g,full){var a=roster(g.team1),b=roster(g.team2);return '<div class="card"><div class="muted">'+esc(g.tournament||'')+evBadge(g)+' · '+esc(fmt(g.start))+(g.bo?' · Bo'+esc(g.bo):'')+'</div><div class="big">'+esc(g.team1)+' <span class="vs">vs</span> '+esc(g.team2)+'</div>'+blowGameLine(g)+
 (full?'<div class="muted">'+esc(g.team1)+(rankOf(g.team1)?' #'+rankOf(g.team1):'')+': '+(a.join(', ')||'no roster data')+'</div><div class="muted">'+esc(g.team2)+(rankOf(g.team2)?' #'+rankOf(g.team2):'')+': '+(b.join(', ')||'no roster data')+'</div>':'')+(full?citoBlock(g):'')+'<div class="btns"><button class="g" data-act="gamegrade" data-i="'+g.id+'">See props</button></div>'+streamBlock(g,false)+'</div>'}
function recents(){return load('gp_recent',[])}
// NBA and NHL are still admin only. Customers just see that they are on the way: nothing here is a link, and no NBA or NHL data is loaded.
function soonCard(){return '<div class="card soon"><h2>Coming soon <em class="soon-b">BETA</em></h2><div class="soon-g"><div class="soon-i"><span class="hk-md nb-md" aria-hidden="true"></span><b>NBA</b><small>Points, rebounds, assists and more</small></div><div class="soon-i"><span class="hk-md" aria-hidden="true"></span><b>NHL</b><small>Shots, saves, points and more</small></div></div><div class="muted">We are testing these now. They will show up here when they are ready.</div></div>'}
function viewDash(){var GRK={'A+':0,'A':1,'B+':2,'B':3,'C+':4,'C':5,'D':6,'F':7},now0=NOW(),ls=allLines().map(function(l,i){l._i=i;return l}).filter(function(l){return l.g&&!(l.start&&new Date(l.start).getTime()<now0)}).sort(function(a,b){var x=GRK[a.g.grade]!=null?GRK[a.g.grade]:9,y=GRK[b.g.grade]!=null?GRK[b.g.grade]:9;return x-y||b.g.edgePP-a.g.edgePP}).slice(0,5),rc=recents(),dg=liveGames().concat(upGames());
 var h='<div class="card"><h2>Player search</h2><div class="row"><input id="ds" list="plist" placeholder="Search a player, e.g. donk"><button class="b" style="flex:0 0 auto;margin:0" data-act="dsearch">Stats</button></div>'+(rc.length?'<div class="btns" style="margin-top:6px"><span class="muted" style="align-self:center">Recent:</span>'+rc.map(function(n){return '<button class="g" data-act="plview" data-p="'+esc(n)+'">'+esc(n)+'</button>'}).join('')+'<button class="g" data-act="rclear">Clear</button></div>':'')+'</div>';
 h+='<div class="grid c2 dash-g"><div class="card"><h2>Best props right now</h2>'+(ls.length?ls.map(function(l){return '<div class="item tap" data-act="lg" data-i="'+l._i+'" role="button" tabindex="0"><div><b>'+esc(l.player)+'</b> <span class="muted">'+esc(l.team)+'</span><br><span class="muted">'+l.line+' '+sname(l.stat,l.period)+' · proj '+l.g.proj+'</span></div><div>'+gradePill(l.g)+'</div></div>'}).join(''):(emptyBoardHtml()||'<div class="muted">No upcoming graded props right now. New lines appear as the books post them.</div>'))+
 '<div class="btns dash-go"><button class="b" data-act="lbest">All best props</button><button class="g" data-act="go" data-t="grader">Grade a prop</button></div></div>';
 h+='<div class="card"><h2>Matches <em>'+dg.length+'</em></h2>'+(dg.length?'<div class="scroll" style="max-height:560px;overflow-y:auto">'+dg.map(function(g){return '<div class="item"><div><b>'+esc(g.team1)+' <span class="vs">vs</span> '+esc(g.team2)+'</b>'+(g.status==='live'?' <span class="pill">LIVE</span>':'')+'<br><span class="muted">'+esc(g.tournament||'')+evBadge(g)+' · '+esc(fmt(g.start))+'</span></div><button class="g" style="margin:0" data-act="gamegrade" data-i="'+g.id+'">Props</button></div>'}).join('')+'</div>':(emptyBoardHtml()||(GAMES.length?'<div class="muted">No live or upcoming matches with PrizePicks or Underdog lines.</div>':'<div class="warn">No schedule loaded yet. Run the "Update CS2 games" workflow.</div>')))+'</div></div>';
 h+=soonCard();
 var adm=tuneCard()+recordCard()+updateSheetCard();
 return h+(adm?fold('admin','Admin · grader check &amp; track record','only you see this',adm,false):'')+opts()}
// ---- Cito panel on the Games tab (team_strength.json, built by cito_update.py; the site never calls Cito)
var CITO_S=null,CITO_SRC=null,CITO_RK={};
function citoS(){if(CITO_SRC!==STRENGTH){CITO_SRC=STRENGTH;CITO_S=GPModel.prepStrength(STRENGTH);CITO_RK={}}return CITO_S}
// newest snapshot dated before the match day (what the grader uses); if there is none, the newest one there is (flagged)
function citoSnap(h,day){if(!h||!h[0]||!h[0].length)return null;var i=0;while(i<h[0].length&&h[0][i]<day)i++;return i>0?{d:h[0][i-1],v:h[1][i-1]}:{d:h[0][h[0].length-1],v:h[1][h[1].length-1],late:1}}
function citoRank(kind,sn,k){var key=kind+sn.d,r=CITO_RK[key];if(!r){r=CITO_RK[key]={};var ks=Object.keys(sn.v);ks.forEach(function(t){var n=1;ks.forEach(function(u){if(sn.v[u]>sn.v[t])n++});r[t]=n})}return r[k]||null}
function citoOdds(g){var L=(STRENGTH&&STRENGTH.odds)||null;if(!L)return null;var a=tn(g.team1),b=tn(g.team2),t0=new Date(g.start).getTime(),best=null;
 L.forEach(function(o){var x=tn(o.n1||o.t1),y=tn(o.n2||o.t2),sw=x===b&&y===a;if(!(x===a&&y===b)&&!sw)return;var dt=Math.abs(new Date(o.start).getTime()-t0);if(!(dt<=12*3600000))return;
  if(!best||dt<best.dt)best={dt:dt,o:o,sw:sw}});if(!best)return{none:1};var o=best.o,f=function(v){return v&&best.sw?[v[1],v[0]]:v};
 return{p:f(o.p),dec:f(o.dec),map1:f(o.map1),map2:f(o.map2),src:o.src,at:o.at}}
function citoPct(p){return p==null?'–':Math.round(p*100)+'%'}
function citoMaps(sn){if(!sn)return '';var v=sn.v;return Object.keys(v).sort(function(a,b){return (v[b][2]-v[a][2])||(v[b][0]-v[a][0])}).slice(0,3).map(function(m){var x=v[m];return esc(m)+' '+(x[2]?Math.round(x[2])+'% pick, ':'')+x[0]+'×, '+(x[0]?(x[1]/x[0]).toFixed(1):'–')+' rds'}).join(' · ')}
function citoBlock(g){if(!STRENGTH)return '<div class="cito muted">No Cito data loaded (team_strength.json missing).</div>';
 var S=citoS(),P=GPModel.PARAMS,a=tn(g.team1),b=tn(g.team2),day=String(g.start||'').slice(0,10)||'9999',rows=[],notes=[],has={},asof={};
 var rk={};['vrs','world'].forEach(function(kind){var sn=citoSnap(S.rank[kind],day);if(!sn)return;var p1=Object.prototype.hasOwnProperty.call(sn.v,a)?sn.v[a]:null,p2=Object.prototype.hasOwnProperty.call(sn.v,b)?sn.v[b]:null;
  if(p1!=null)has.a=1;if(p2!=null)has.b=1;rk[kind]={p1:p1,p2:p2,sn:sn};asof[kind]=sn.d+(sn.late?' (newest)':'');
  rows.push([kind==='vrs'?'VRS':'World',p1!=null?'#'+citoRank(kind,sn,a)+' <span class="muted">'+Math.round(p1)+'</span>':'–',p2!=null?'#'+citoRank(kind,sn,b)+' <span class="muted">'+Math.round(p2)+'</span>':'–'])});
 var ps=[];Object.keys(rk).forEach(function(k){var r=rk[k];if(r.p1!=null&&r.p2!=null){var x=Math.pow(r.p1,P.rank_s),y=Math.pow(r.p2,P.rank_s);ps.push(x/(x+y))}});
 var pr=ps.length?ps.reduce(function(u,v){return u+v},0)/ps.length:null;if(pr!=null)rows.push(['Win (rank)',citoPct(pr),citoPct(1-pr)]);
 var ctx=DB.length?mctx():null,pm=null;if(ctx&&ctx.eloHist[a]&&ctx.eloHist[b]){pm=GPModel.pwin(ctx,g.team1,g.team2,day);rows.push(['Win (model)',citoPct(pm),citoPct(1-pm)])}
 var od=citoOdds(g);if(od&&od.p){rows.push(['Odds',citoPct(od.p[0])+(od.dec&&od.dec[0]?' <span class="muted">'+(+od.dec[0]).toFixed(2)+'</span>':''),citoPct(od.p[1])+(od.dec&&od.dec[1]?' <span class="muted">'+(+od.dec[1]).toFixed(2)+'</span>':'')]);
  if(od.map1)rows.push(['Map 1',citoPct(od.map1[0]),citoPct(od.map1[1])]);if(od.map2)rows.push(['Map 2',citoPct(od.map2[0]),citoPct(od.map2[1])]);has.o=1}
 var ma=citoSnap(S.maps[a],day),mb=citoSnap(S.maps[b],day);if(ma)has.a=1;if(mb)has.b=1;
 if(!has.a&&!has.b&&!has.o)return '<div class="cito muted">No Cito data for these teams.</div>';
 var h='<div class="cito"><table class="ct"><tr><th>Cito</th><th>'+esc(g.team1)+'</th><th>'+esc(g.team2)+'</th></tr>'+rows.map(function(r){return '<tr><td class="muted">'+r[0]+'</td><td>'+r[1]+'</td><td>'+r[2]+'</td></tr>'}).join('')+'</table>';
 if(ma||mb){var pw=pm!=null?pm:pr!=null?pr:0.5,base=P.rd_a+P.rd_b*pw*(1-pw),lc={P:P,S:{rank:{},maps:{}}};if(ma)lc.S.maps[a]=[[ma.d],[ma.v]];if(mb)lc.S.maps[b]=[[mb.d],[mb.v]];
  var em=GPModel.mapRounds(lc,g.team1,g.team2,'9999',base);if(em!=null)h+='<div class="muted">Expected rounds, Maps 1-2: <b>'+(2*em).toFixed(1)+'</b> from map stats · '+(2*(base+P.w_maps*(em-base))).toFixed(1)+' in the model</div>';
  if(ma)h+='<div class="muted"><b>'+esc(g.team1)+'</b> maps: '+citoMaps(ma)+'</div>';if(mb)h+='<div class="muted"><b>'+esc(g.team2)+'</b> maps: '+citoMaps(mb)+'</div>'}var cm=knownMaps(g.team1,g.team2,g.start);if(cm&&cm.length)h+='<div class="muted">Confirmed map'+(cm.length>1?'s':'')+': <b>'+cm.map(esc).join(', ')+'</b> (veto complete)</div>';
 if(!has.a)notes.push('no Cito data for '+esc(g.team1));if(!has.b)notes.push('no Cito data for '+esc(g.team2));
 var src=[];if(asof.vrs||asof.world)src.push('rankings as of '+esc(asof.vrs||asof.world));if(ma||mb)src.push('map stats as of '+esc((ma||mb).d)+((ma||mb).late?' (newest)':'')+' (last 30 days)');
 if(od&&od.p)src.push('odds: '+esc(String(od.src||'').replace(/_/g,' '))+', '+esc(ftime(od.at)));else src.push(STRENGTH.odds?'odds: n/a for this match':'odds: n/a (needs Cito Pro)');
 return h+'<div class="muted cs">'+notes.concat(src).join(' · ')+'</div></div>'}
function liveCard(g){var sc=(g.s1!=null&&g.s2!=null)?' <span style="color:var(--green);margin-left:8px">'+g.s1+' – '+g.s2+'</span>':'';
 return '<div class="card"><div class="muted"><span class="pill">LIVE</span> '+esc(g.tournament||'')+evBadge(g)+' · started '+esc(ftime(g.start))+(g.bo?' · Bo'+esc(g.bo):'')+'</div><div class="big">'+esc(g.team1)+' <span class="vs">vs</span> '+esc(g.team2)+sc+'</div>'+blowGameLine(g)+citoBlock(g)+(function(){var m=matchFor(g);return m&&Object.keys(m.props).length?'<h3 style="margin:10px 0 4px">Prop tracker</h3>'+trackerBlock(m,true):''})()+'<div class="btns"><button class="g" data-act="gamegrade" data-i="'+g.id+'">See props</button><button class="g" data-act="gsub" data-v="started">Pre-game lines</button></div>'+streamBlock(g,true)+'</div>'}
// ---- Started games: pre-game line + live prop tracker (display only; nothing is saved).
// Pre-game line = the last line the lines feed saw before the start (lines_history.json keeps updating a line only until
// the match starts). Opening line = first seen. "Now" = the book\'s current line in lines.json when it differs.
// Live numbers: Maps 1-2 kills / headshots per player. bo3.gg posts a map's player stats only after that map ends, so
// the tracker moves map by map (Worker route /live/<match id>, polled about every minute while the Games tab is open),
// then from players.json once the results run has saved the match. There is no round-by-round feed.
var LIVE={},LIVE_T=0,LIVE_OK=null,PREG=null; // PREG: pregame.json (public: started props' pre-game lines only)
function pairKey(a,b,start){return [tn(a),tn(b)].sort().join('|')+'|'+cday(start)}
// display-only team match: same key, or one key is the start of the other (books write "ex-INOX" and "ex-INOX Division")
function sameTeam(a,b){a=tn(a);b=tn(b);if(!a||!b)return false;if(a===b)return true;var s=a.length<b.length?a:b,l=a.length<b.length?b:a;return s.length>=4&&l.indexOf(s)===0}
function sameMatch(m,a,b,start){return cday(m.start)===cday(start)&&((sameTeam(m.t1,a)&&sameTeam(m.t2,b))||(sameTeam(m.t1,b)&&sameTeam(m.t2,a)))}
function per12(l){var per=String(l.period||'Maps 1-2');return per.replace(/\s/g,'').toLowerCase().indexOf('maps1-2')>-1||per.indexOf('1-2')>-1}
var SM_C=null; // memo: rebuilt only when the feeds change or the minute ticks (it was rebuilt ~15x per render)
function startedMatches(){var mn=Math.floor(NOW()/60000),ck=FEED_V+'|'+mn+'|'+(HIST?'h':PREG?'p':'-');if(SM_C&&SM_C.k===ck)return SM_C.v;var v=buildStarted();SM_C={k:ck,v:v};PL_C={};return v}
function buildStarted(){var now=NOW(),today=cday(),M={},order=[],X={}; // X: exact pair key -> match key (fuzzy scan only on a miss)
 function mt(team,opp,start){var pk=pairKey(team,opp,start),k=X[pk]||null;
  if(!k)for(var i=0;i<order.length;i++)if(sameMatch(M[order[i]],team,opp,start)){k=order[i];break}
  if(!k){k=pk;M[k]={key:k,t1:team,t2:opp,start:start,props:{},game:null};order.push(k)}else if(start<M[k].start)M[k].start=start;X[pk]=k;return M[k]}
 function started(s){var t=new Date(s).getTime();return !isNaN(t)&&t<=now&&cday(s)===today}
 (HIST||PREG||[]).forEach(function(e){var st=normStat(e.stat);if(!st||!e.start||!started(e.start))return;var per=typeof GPMap1!=='undefined'?GPMap1.periodOf(e):(e.period||'Maps 1-2');var m=mt(e.team,e.opponent,e.start),k=norm(e.book)+'|'+norm(e.player)+'|'+st+'|'+per,o=m.props[k];
  if(o&&o.lock&&!e.lock)return; // same rule as the Track Record: a locked entry wins
  m.props[k]={book:e.book,player:e.player,team:e.team,opp:e.opponent,stat:st,period:per,open:e.first_line,pre:+e.line,now:null,lock:e.lock&&e.lock.grade?e.lock:null,result:e.result||null,odds:e.odds,start:e.start,hist:true}});
 LINES.forEach(function(l){var st=normStat(l.stat);if(!st||!l.starts_at||!started(l.starts_at))return;var per=typeof GPMap1!=='undefined'?GPMap1.periodOf(l):(l.period||'Maps 1-2');if(per!=='Maps 1-2'&&per!=='Map 1')return;var m=mt(l.team,l.opponent,l.starts_at),k=norm(l.book)+'|'+norm(l.player)+'|'+st+'|'+per,o=m.props[k];
  if(o){if(+l.line!==o.pre)o.now=+l.line}else m.props[k]={book:l.book,player:l.player,team:l.team,opp:l.opponent,stat:st,period:per,open:null,pre:+l.line,now:null,lock:null,result:null,odds:l.odds,start:l.starts_at,hist:false}});
 GAMES.forEach(function(g){if(!g.start||new Date(g.start).getTime()>now)return;var k=null;order.forEach(function(x){if(!k&&sameMatch(M[x],g.team1,g.team2,g.start))k=x});
  if(k){M[k].game=g;M[k].t1=g.team1;M[k].t2=g.team2;M[k].key=pairKey(g.team1,g.team2,g.start)}else if(isLive(g)){k=pairKey(g.team1,g.team2,g.start);M[k]={key:k,t1:g.team1,t2:g.team2,start:g.start,props:{},game:g};order.push(k)}});
 return order.map(function(k){return M[k]}).sort(function(a,b){return a.start<b.start?1:-1})}
function matchFor(g){return startedMatches().filter(function(m){return m.game===g||sameMatch(m,g.team1,g.team2,g.start)})[0]||null}
// Maps 1-2 total for one player: bo3.gg live (finished maps), else players.json logs. {v, maps:[n..], done}
function oneLive(m,name,team,opp,st,period){var L=m.game&&LIVE[m.game.id],got={},nm=norm(name),cn=canon(name),need=period==='Map 1'?[1]:[1,2];
 if(L&&L.players)L.players.forEach(function(p){if(need.indexOf(p.n)>-1&&(norm(p.name)===nm||canon(p.name)===cn)&&(!team||sameTeam(p.team,team)||!L.players.some(function(q){return q!==p&&q.n===p.n&&norm(q.name)===nm})))got[p.n]=st==='hs'?p.hs:p.kills});
 var p=find(name,team),day=cday(m.start);
 var t0=Date.parse(m.start),lo=isNaN(t0)?'':new Date(t0-12*3600e3).toISOString().slice(0,10),hi=isNaN(t0)?'':new Date(t0+24*3600e3).toISOString().slice(0,10); // only this series: a rematch a day or two earlier (same two teams) must not count
 if(p)(p.logs||[]).forEach(function(l){if(need.indexOf(l.n)>-1&&got[l.n]==null&&sameTeam(l.opp,opp)&&(lo?String(l.date)>=lo&&String(l.date)<=hi:Math.abs((new Date(l.date)-new Date(day))/864e5)<=1)){var x=st==='hs'?l.hs:l.kills;if(x!=null)got[l.n]=x}});
 var C=m.game&&CSTATS[m.game.id],cur=null;if(C&&C.maps)C.maps.forEach(function(x){if(need.indexOf(x.n)<0||got[x.n]!=null)return;var fin=citoDone(x.status),lv=/live|progress|running|current/i.test(String(x.status||''));if(!fin&&!lv)return;if(fin)fin=false; // finished but bo3.gg not posted yet: keep the last live numbers, still shown as live until bo3.gg has the map
  var ps=(x.players||[]).filter(function(q){return (norm(q.name)===nm||canon(q.name)===cn)&&(!team||sameTeam(q.team,team)||(x.players||[]).filter(function(z){return norm(z.name)===nm}).length===1)});
  if(ps.length===1){var val=st==='hs'?ps[0].hs:ps[0].kills;if(val!=null){got[x.n]=val;if(!fin)cur=x.n}}});
 var ns=Object.keys(got).map(Number).sort();if(!ns.length)return null;var v=0;ns.forEach(function(n){v+=+got[n]});return{v:v,maps:ns.filter(function(n){return n!==cur}),cur:cur}}
var PL_C={};
function propLive(m,r){var ck=m.key+'|'+norm(r.book)+'|'+norm(r.player)+'|'+r.stat+'|'+(r.period||'')+'|'+(m.game&&LIVE[m.game.id]?LIVE[m.game.id].at:'')+'|'+(m.game&&CSTATS[m.game.id]?CSTATS[m.game.id].at:'');if(PL_C.hasOwnProperty(ck))return PL_C[ck];return PL_C[ck]=propLive0(m,r)}
function propLive0(m,r){var names=isCombo(r.player)?r.player.split('+').map(function(s){return s.trim()}):[r.player],tot=0,maps=null,cur=null,per=r.period||'Maps 1-2';
 for(var i=0;i<names.length;i++){var x=oneLive(m,names[i],r.team,r.opp,r.stat,per);if(!x)return r.result&&r.result.act!=null?{v:r.result.act,done:true,src:'result'}:null;tot+=x.v;maps=maps?maps.filter(function(n){return x.maps.indexOf(n)>-1}):x.maps;if(x.cur)cur=x.cur}
 var done=maps.length===(per==='Map 1'?1:2);if(!done&&r.result&&r.result.act!=null)return{v:r.result.act,done:true,src:'result'};return{v:tot,maps:maps,done:done,cur:cur}}
var PP_C={};function propPick(r){if(r.lock)return r.lock.pick;var ck=norm(r.book)+'|'+norm(r.player)+'|'+r.stat+'|'+(r.period||'')+'|'+r.pre+'|'+r.start;if(PP_C.hasOwnProperty(ck))return PP_C[ck];return PP_C[ck]=propPick0(r)}
function propPick0(r){if(isCombo(r.player))return null;var p=find(r.player,r.team);if(!p)return null;var g=grade(p,r.stat,r.pre,r.opp,{team:r.team,book:r.book,odds:r.odds,before:cday(r.start),period:r.period});return g?g.pick:null}
function trackStatus(pick,line,lv){if(!lv)return{c:'',t:'waiting for map stats'};var v=lv.v;
 if(pick==='UNDER'){if(v>line)return{c:'lost',t:'Under lost'};if(lv.done)return v===line?{c:'',t:'push'}:{c:'cash',t:'Under cashed'};return{c:'run',t:(line-v).toFixed(1)+' under so far'}}
 if(v>line)return{c:'cash',t:'Over cashed'};if(lv.done)return v===line?{c:'',t:'push'}:{c:'lost',t:pick==='OVER'?'Over missed':'stayed under'};return{c:'run',t:'needs '+(Math.floor(line)+1-v)+' more'}}
function trackerBlock(m,compact){var rows=Object.keys(m.props).map(function(k){return m.props[k]});
 if(typeof GPMap1!=='undefined')rows=GPMap1.linesTabLines(rows,tn,function(iso){return iso?cday(iso):cday()});
 rows.sort(function(a,b){return (a.player<b.player?-1:a.player>b.player?1:0)||(a.stat<b.stat?-1:1)||(a.book<b.book?-1:1)});
 if(!rows.length)return '<div class="muted trk-none">No saved props for this match, so there is no pre-game line to show.</div>';
 var h='<div class="scroll trk"><table><tr><th>Player</th><th>Prop</th><th>Pre-game line</th><th>Now</th><th>Pick</th><th>So far</th><th>Status</th></tr>';
 rows.forEach(function(r){var lv=propLive(m,r),pick=propPick(r),s=trackStatus(pick,r.pre,lv),pct=lv?Math.min(100,Math.round(lv.v/Math.max(r.pre,1)*100)):0;
  var mv=(r.open!=null&&+r.open!==r.pre)?'<span class="muted"> (opened '+esc(r.open)+')</span>':'';
  h+='<tr class="'+(s.c==='cash'?'cashed':s.c==='lost'?'lostrow':'')+'"><td><b>'+esc(r.player)+'</b><div class="muted">'+esc(r.book||'')+'</div></td><td>'+(r.stat==='hs'?'HS':'Kills')+(r.period==='Map 1'?' Map 1':'')+'</td>'+
   '<td><b>'+esc(r.pre)+'</b>'+mv+(r.hist?'':'<div class="muted">last line seen</div>')+'</td><td>'+(r.now!=null?'<b>'+esc(r.now)+'</b> <span class="muted">'+(r.now>r.pre?'▲':'▼')+' '+Math.abs(r.now-r.pre).toFixed(1)+'</span>':'<span class="muted">–</span>')+'</td>'+
   '<td>'+(pick?'<span class="pill'+(pick==='UNDER'?' u':'')+'">'+pick+'</span>'+(r.lock?' <span class="muted">'+esc(oldG(r.lock))+'</span>':''):'<span class="muted">–</span>')+'</td>'+
   '<td>'+(lv?'<b>'+esc(lv.v)+'</b> <span class="muted">/ '+esc(r.pre)+(lv.src==='result'?' · final':lv.done?(r.period==='Map 1'?' · map 1':' · both maps'):(lv.maps.length?' · map '+lv.maps.join('+')+' done':'')+(lv.cur?' · map '+lv.cur+' live':''))+'</span><div class="pbar"><i class="'+(s.c||'run')+'" style="width:'+pct+'%"></i></div>':'<span class="muted">–</span>')+'</td>'+
   '<td><span class="tst '+s.c+'">'+esc(s.t)+'</span></td></tr>'});
 return h+'</table></div>'+(compact?'':'<div class="muted cs">Pre-game line = last line seen before the start (opening line in brackets when it moved). Maps 1-2 so far: the map being played updates from Cito after every round; finished maps come from bo3.gg.</div>')}
function startedCard(m){var g=m.game,live=g&&isLive(g),sc=g&&g.s1!=null&&g.s2!=null?' <span style="color:var(--green);margin-left:8px">'+g.s1+' – '+g.s2+'</span>':'';
 var L=g&&LIVE[g.id],maps=L&&L.maps?L.maps.map(function(x){return 'Map '+x.n+(x.map?' '+esc(String(x.map).replace(/^de_/,'')):'')+': '+esc(x.status||'?')+(x.score&&x.score[0]!=null?' '+x.score[0]+'-'+x.score[1]:'')}).join(' · '):'';
 return '<div class="card">'+'<div class="muted">'+(live?'<span class="pill">LIVE</span> ':'')+'started '+esc(ftime(m.start))+(g&&g.tournament?' · '+esc(g.tournament):'')+evBadge(g)+'</div><div class="big">'+esc(m.t1)+' <span class="vs">vs</span> '+esc(m.t2)+sc+'</div>'+blowGameLine(g||{team1:m.t1,team2:m.t2,start:m.start})+(maps?'<div class="muted">'+maps+'</div>':'')+trackerBlock(m)+'</div>'}
function liveView(){var v=sel.gv||(liveGames().length?'live':'up');return tab==='games'&&(v==='live'||v==='started')&&!(typeof document!=='undefined'&&document.hidden)}
function pollLive(force){if(LIVE_OK===false||!liveView())return;if(typeof location!=='undefined'&&/github\.io$|^$/.test(location.hostname||''))return;if(!force&&NOW()-LIVE_T<55000)return;LIVE_T=NOW();
 var ids=startedMatches().filter(function(m){return m.game&&isLive(m.game)&&Object.keys(m.props).length}).map(function(m){return m.game.id});
 GAMES.forEach(function(g){if(isLive(g)&&(String(sel.gopen)===String(g.id)||gameHasBookLines(g))&&ids.indexOf(g.id)<0)ids.push(g.id)});if(!ids.length)return;var changed=false; // + live board matches and the open Match Centre, for map scores
 Promise.all(ids.map(function(id){return fetch('/live/'+encodeURIComponent(id)).then(function(r){if(r.status===404){LIVE_OK=false;return null}return r.ok?r.json():null}).then(function(d){if(!d||!d.maps)return;var o=LIVE[id];
  if(!o||JSON.stringify(o.maps)!==JSON.stringify(d.maps)||JSON.stringify(o.players)!==JSON.stringify(d.players)){LIVE[id]=d;changed=true}}).catch(function(){})})).then(function(){if(changed&&liveView()&&!document.getElementById('imgov'))render()})}
// ---- Games tab: live-score list + tap-to-open Match Centre (layout idea from Sport Micro's widgets, data all ours:
// games.json from bo3.gg every ~10 min, /live/<id> maps and kills every ~1 min while live, our lines, Cito, roles).
// ---- Live scores from Cito (/cito-live: the Worker reads Cito's free live feed, at most every 15 s, shared by every viewer).
// Current map score, round, round timer and CT/T sides; matches flip to LIVE as soon as Cito has them. Player kills still come
// from bo3.gg per finished map (/live/<id>). Field shapes vary, so everything is read defensively and simply skipped when missing.
var CLIVE={list:[],at:0,ok:null,t:0};
function cName(x){return x==null?'':typeof x==='object'?(x.name||x.teamName||x.slug||x.id||''):String(x)}
function cNum(x){if(x==null||x==='')return null;var n=+x;return isNaN(n)?null:n}
function citoFor(g){if(!CLIVE.list.length||!g||!g.team1||!g.team2)return null;
 for(var i=0;i<CLIVE.list.length;i++){var m=CLIVE.list[i],a=m.team1Name||cName((m.teams||[])[0]),b=m.team2Name||cName((m.teams||[])[1]);
  if(teq(a,g.team1)&&teq(b,g.team2))return citoView(m,false);if(teq(a,g.team2)&&teq(b,g.team1))return citoView(m,true)}return null}
function citoView(m,flip){var s1=cNum(m.team1Score),s2=cNum(m.team2Score);if(s1==null&&m.score&&typeof m.score==='object'){s1=cNum(m.score.team1!=null?m.score.team1:m.score[0]);s2=cNum(m.score.team2!=null?m.score.team2:m.score[1])}
 var c=m.currentMapScore,a=null,b=null;if(c&&typeof c==='object'){a=cNum(c.team1!=null?c.team1:c[0]);b=cNum(c.team2!=null?c.team2:c[1])}
 var ct=cName(m.ctTeam),t1=m.team1Name||'',t1id=m.team1Id||'',ctIs1=ct==='team1'?true:ct==='team2'?false:ct&&(teq(ct,t1)||ct===t1id)?true:ct&&(teq(ct,m.team2Name||'')||ct===m.team2Id)?false:null;
 if(a==null&&ctIs1!=null){var sc=cNum(m.currentScoreCt),st=cNum(m.currentScoreT);if(sc!=null&&st!=null){a=ctIs1?sc:st;b=ctIs1?st:sc}}
 var map=m.currentMap&&typeof m.currentMap==='object'?(m.currentMap.name||m.currentMap.map||''):(m.currentMap||'');map=String(map).replace(/^de_/,'');if(map)map=map.charAt(0).toUpperCase()+map.slice(1);
 var v={id:m.id||m.matchId,s1:s1,s2:s2,m1:a,m2:b,map:map,round:cNum(m.currentRound),left:cNum(m.roundTimeLeft),ct1:ctIs1,at:m.latestSnapshotAt||CLIVE.at};
 if(flip)v={id:v.id,s1:v.s2,s2:v.s1,m1:v.m2,m2:v.m1,map:v.map,round:v.round,left:v.left,ct1:v.ct1==null?null:!v.ct1,at:v.at};return v}
function pollCito(force){if(CLIVE.ok===false&&!force)return;if(tab!=='games'||(typeof document!=='undefined'&&document.hidden))return;if(typeof location!=='undefined'&&/github\.io$|^$/.test(location.hostname||''))return;
 if(!force&&NOW()-CLIVE.t<4500)return;CLIVE.t=NOW();
 fetch('/cito-live').then(function(r){if(r.status===404){CLIVE.ok=false;return null}return r.ok?r.json():null}).then(function(d){if(!d)return;if(d.ok===false&&d.error==='no key'){CLIVE.ok=false;return}
  var nx=JSON.stringify(d.matches||[]);CLIVE.rt=NOW();if(nx!==JSON.stringify(CLIVE.list)){CLIVE.list=d.matches||[];CLIVE.at=d.at||'';CLIVE.ok=true;if(tab==='games'&&!document.getElementById('imgov'))render()}pollCitoStats()}).catch(function(){})}
// Live player stats for live matches that have props (or the open Match Centre): /cito-stats/<id>, 1 credit per call, shared 30 s cache.
// Credits: asked only while map 1 or 2 is being played (series score total < 2) and only when the free live feed shows a new
// round or map score, so one call per round per match, shared by every viewer. Finished maps come from bo3.gg.
var CSTATS={},CSTATS_V={};
function pollCitoStats(){GAMES.forEach(function(g){var c=isLive(g)&&citoFor(g);if(!c||!c.id||!/^cs2-match-\d+$/.test(c.id))return;if(!(String(sel.gopen)===String(g.id)||gameHasBookLines(g)))return;
 if(c.s1!=null&&c.s2!=null&&c.s1+c.s2>=2)return;var v=[(c.s1||0)+(c.s2||0)+1,c.round,c.m1,c.m2].join('_');if(CSTATS_V[g.id]===v)return;CSTATS_V[g.id]=v;
 fetch('/cito-stats/'+encodeURIComponent(c.id)+'?v='+encodeURIComponent(v)).then(function(r){return r.ok?r.json():null}).then(function(d){if(!d||!d.ok||!d.maps)return;var o=CSTATS[g.id];
  if(!o||JSON.stringify(o.maps)!==JSON.stringify(d.maps)){CSTATS[g.id]=d;PL_C={};if(tab==='games'&&!document.getElementById('imgov'))render()}}).catch(function(){})})}
function citoDone(st){return /finish|complet|done|ended|final/i.test(String(st||''))}
function gCitoBlock(g){var c=citoFor(g);if(!c||(c.m1==null&&!c.map&&c.round==null))return '';
 var side=function(one){return c.ct1==null?'':'<em class="smk-side">'+((c.ct1===one)?'CT':'T')+'</em>'},tl=c.left!=null&&c.left>=0?'<span class="smk-tl" data-left="'+c.left+'" data-rt="'+(CLIVE.rt||NOW())+'">'+clk(c.left)+'</span>':'';
 return '<div class="smk-now"><div class="smk-k">Live now'+(c.map?' · '+esc(c.map):'')+(c.round!=null?' · round '+c.round:'')+(tl?' · '+tl:'')+'<span class="smk-upd" data-rt="'+(CLIVE.rt||NOW())+'"></span></div>'+
  (c.m1!=null?'<div class="smk-nowsc"><span>'+esc(g.team1)+side(true)+'</span><b><em class="'+(c.m1>c.m2?'w':'')+'">'+c.m1+'</em> – <em class="'+(c.m2>c.m1?'w':'')+'">'+c.m2+'</em></b><span>'+side(false)+esc(g.team2)+'</span></div><div class="smk-bar"><i style="width:'+(c.m1+c.m2>0?Math.round(c.m1/(c.m1+c.m2)*100):50)+'%"></i></div>':'')+
  '<div class="muted" style="font-size:11px;margin-top:4px">Live score updates every 5 seconds; player kills after every round.</div></div>'}
// Live clock: the round timer counts down and "updated Ns ago" ticks every second between live polls (no requests, no re-render).
function clk(s){s=Math.max(0,Math.floor(s));return Math.floor(s/60)+':'+('0'+(s%60)).slice(-2)}
setInterval(function(){if(typeof document==='undefined'||document.hidden)return;var n=NOW();
 document.querySelectorAll('.smk-tl').forEach(function(el){var l=+el.getAttribute('data-left'),rt=+el.getAttribute('data-rt');el.textContent=clk(l-(n-rt)/1000)});
 document.querySelectorAll('.smk-upd').forEach(function(el){var a=Math.round((n-(+el.getAttribute('data-rt')))/1000);el.textContent=a<=6?' · ● live':' · updated '+a+'s ago';el.classList.toggle('stale',a>20)})},1000);
// ---- Match Centre extras from Cito (/cito-centre, loaded when a match is opened): map veto, half-time scores, event round + placements.
var CCEN={};
function centreLoad(g){var c=CCEN[g.id],lv=isLive(g);if(c&&(c.loading||NOW()-c.t<(lv?60000:600000)))return;if(typeof location!=='undefined'&&/github\.io$|^$/.test(location.hostname||''))return;
 CCEN[g.id]={loading:true,t:NOW(),d:c&&c.d};
 fetch('/cito-centre?a='+encodeURIComponent(g.team1)+'&b='+encodeURIComponent(g.team2)+'&s='+encodeURIComponent(g.start||'')).then(function(r){return r.ok?r.json():null}).then(function(d){
  var o=CCEN[g.id]&&CCEN[g.id].d;CCEN[g.id]={t:NOW(),d:d&&d.ok?d:o};if(d&&d.ok&&JSON.stringify(d)!==JSON.stringify(o)&&tab==='games'&&String(sel.gopen)===String(g.id)&&!document.getElementById('imgov'))render()}).catch(function(){CCEN[g.id]={t:NOW(),d:o}})}
function cMap(m){m=String(m||'').replace(/^de_/,'');return m?m.charAt(0).toUpperCase()+m.slice(1):'?'}
function centreExtras(g){centreLoad(g);var c=CCEN[g.id],d=c&&c.d;if(!d||!d.found){var msg=c&&c.loading&&!d?'Loading map veto and event details…':d&&d.ok===false?'Match details are unavailable right now.':'No map veto or event details for this match yet.';return '<div class="cv"><div class="smk-k">Match details</div><div class="muted">'+msg+'</div></div>'}var h='';
 if(d.veto&&d.veto.length){h+='<div class="smk-k">Map veto</div><div class="cv-row">'+d.veto.slice().sort(function(a,b){return a.order-b.order}).map(function(v){var pk=v.action==='pick',left=!v.team&&(v.action==='decider'||v.action==='left over'||v.action==='leftover');
   return '<span class="cv '+(pk?'pk':left?'dc':'bn')+'"><b>'+esc(cMap(v.map))+'</b><em>'+(left||!v.team?'decider':esc(v.team)+' '+(pk?'pick':'ban'))+(v.n?' · map '+v.n:'')+'</em></span>'}).join('')+'</div>'}
 else if(d.vetoStatus==='pending')h+='<div class="smk-k">Map veto</div><div class="muted">Not done yet. It shows here once the teams pick and ban.</div>';
 var hm=(d.maps||[]).filter(function(x){return x.score&&x.score[0]!=null&&(x.score[0]+x.score[1]>0)});
 if(hm.length){h+='<div class="smk-k">Maps</div>'+hm.map(function(x){var a=+x.score[0],b=+x.score[1],hv=x.halves&&x.halves[0]&&x.halves[1]?' <span class="muted">('+x.halves[0].map(function(v,i){return v+'–'+(x.halves[1][i]!=null?x.halves[1][i]:'?')}).join(' / ')+')</span>':'';
   return '<div class="smk-mph cv-map"><span>Map '+x.n+' · '+esc(cMap(x.map))+(/live/i.test(x.status||'')?' · live':'')+'</span><b><em class="'+(a>b?'w':'')+'">'+a+'</em> – <em class="'+(b>a?'w':'')+'">'+b+'</em>'+hv+'</b></div>'}).join('')+'<div class="muted" style="font-size:11px">Half-time split in brackets: first half / second half'+(hm.some(function(x){return x.halves&&x.halves[0]&&x.halves[0].length>2})?' / overtime':'')+'.</div>'}
 var ev=d.event||{};if(ev.name){h+='<div class="smk-k">Event</div><div class="cv-ev"><b>'+esc(ev.name)+'</b>'+(ev.stage?' <span class="muted">· '+esc(ev.stage)+'</span>':'')+'</div>';
  if(ev.round&&ev.round.matches&&ev.round.matches.length)h+='<div class="muted" style="margin:6px 0 4px">'+esc([ev.round.bracket,ev.round.name].filter(Boolean).join(' · '))+'</div><div class="cv-br">'+ev.round.matches.map(function(x){var me=x.id===d.id,t=x.teams||[];
   return '<div class="cv-m'+(me?' me':'')+'">'+[0,1].map(function(i){var tt=t[i]||{};return '<div class="'+(tt.winner?'w':'')+'"><span>'+esc(tt.name||'TBD')+'</span><b>'+(tt.score!=null?tt.score:'–')+'</b></div>'}).join('')+'</div>'}).join('')+'</div>';
  if(ev.placements&&ev.placements.length)h+='<div class="muted" style="margin-top:8px">Placements so far'+(ev.teams?' ('+ev.placements.length+' of '+ev.teams+' teams placed)':'')+'</div><div class="cv-pl">'+ev.placements.slice(0,12).map(function(r){var me=teq(r.team,g.team1)||teq(r.team,g.team2);return '<span class="'+(me?'me':'')+'"><em>'+esc(r.place)+'</em> '+esc(r.team)+'</span>'}).join('')+(ev.placements.length>12?'<span class="muted">+'+(ev.placements.length-12)+' more</span>':'')+'</div>'}
 return h?'<div class="cv">'+h+'</div>':''}
// ---- Map pool (map_pool.json, built daily from saved Cito vetoes): each team's picks / bans / map wins, plus an estimated veto.
var MPOOL=null,MPOOL_L=false;
function poolLoad(){if(MPOOL||MPOOL_L)return;MPOOL_L=true;fetch('map_pool.json',{cache:'no-cache'}).then(function(r){return r.ok?r.json():null}).then(function(d){MPOOL=d||{matches:{},pool:[]};if(tab==='games'&&sel.gopen&&!document.getElementById('imgov'))render()}).catch(function(){MPOOL={matches:{},pool:[]}})}
function poolStats(team){var o={n:0,b:{},p:{},pl:{},w:{},last:''};if(!MPOOL)return o;var ms=MPOOL.matches||{};
 Object.keys(ms).forEach(function(id){var m=ms[id],side=teq(m.t1,team)?1:teq(m.t2,team)?2:0;if(!side)return;o.n++;if(m.d>o.last)o.last=m.d;
  (m.v||[]).forEach(function(s){if(s[0]===side&&s[1]==='b')o.b[s[2]]=(o.b[s[2]]||0)+1;if(s[0]===side&&s[1]==='p')o.p[s[2]]=(o.p[s[2]]||0)+1});
  (m.m||[]).forEach(function(x){var mp=x[0];o.pl[mp]=(o.pl[mp]||0)+1;var me=side===1?x[1]:x[2],th=side===1?x[2]:x[1];if(me>th)o.w[mp]=(o.w[mp]||0)+1})});return o}
function poolPredict(A,B,maps){var left=maps.slice(),out=[];[[1,'b'],[2,'b'],[1,'p'],[2,'p'],[1,'b'],[2,'b']].forEach(function(st){var S=st[0]===1?A:B,a=st[1];
  var best=null,bs=-1;left.forEach(function(mp){var s=(a==='b'?(S.b[mp]||0):(S.p[mp]||0))-0.01*(a==='b'?(S.p[mp]||0):(S.b[mp]||0));if(s>bs){bs=s;best=mp}});
  left.splice(left.indexOf(best),1);out.push({side:st[0],a:a,map:best})});out.push({side:0,a:'d',map:left[0]});return out}
function poolBlock(g){poolLoad();if(!MPOOL)return '<div class="cv"><div class="smk-k">Map pool</div><div class="muted">Loading map picks and bans…</div></div>';
 var maps=(MPOOL.pool||[]).slice();if(maps.length<7)return '';var A=poolStats(g.team1),B=poolStats(g.team2),MIN=3;
 if(A.n<MIN&&B.n<MIN)return '<div class="cv"><div class="smk-k">Map pool</div><div class="muted">Not enough veto history for these teams yet (need '+MIN+'+ matches each).</div></div>';
 var pct=function(a,n){return n?Math.round(100*(a||0)/n):0},cell=function(S,mp){if(S.n<MIN)return '<td class="muted">–</td>';var pk=pct(S.p[mp],S.n),bn=pct(S.b[mp],S.n),pl=S.pl[mp]||0,w=pl?Math.round(100*(S.w[mp]||0)/pl):null;
   return '<td><span class="mp-pk'+(pk>=40?' hi':'')+'">P '+pk+'%</span> <span class="mp-bn'+(bn>=50?' hi':'')+'">B '+bn+'%</span><div class="muted">'+(pl?pl+' played · '+w+'% won':'not played')+'</div></td>'};
 var pred=A.n>=MIN&&B.n>=MIN&&String(g.bo||3)==='3'?poolPredict(A,B,maps):null,tag={};
 if(pred)pred.forEach(function(x,i){var who=x.side===1?g.team1:x.side===2?g.team2:'';tag[x.map]=x.a==='b'?'<span class="mp-t bn">'+esc(who)+' ban</span>':x.a==='p'?'<span class="mp-t pk">Map '+(i===2?1:2)+' · '+esc(who)+' pick</span>':'<span class="mp-t dc">Map 3 · decider</span>'});
 var both=maps.filter(function(mp){return A.n>=MIN&&B.n>=MIN&&pct(A.b[mp],A.n)>=50&&pct(B.b[mp],B.n)>=50});
 maps.sort(function(x,y){var s=function(mp){return pct(A.p[mp],A.n)+pct(B.p[mp],B.n)-pct(A.b[mp],A.n)-pct(B.b[mp],B.n)};return s(y)-s(x)});
 var h='<div class="cv"><div class="smk-k">Map pool <span class="muted" style="text-transform:none;letter-spacing:0">· picks (P) and bans (B) per match</span></div>';
 h+='<div class="scroll"><table class="mp"><tr><th>Map</th><th>'+esc(g.team1)+(A.n?' <span class="muted">('+A.n+')</span>':'')+'</th><th>'+esc(g.team2)+(B.n?' <span class="muted">('+B.n+')</span>':'')+'</th>'+'</tr>';
 maps.forEach(function(mp){h+='<tr><td><b>'+esc(cMap(mp))+'</b>'+(both.indexOf(mp)>-1?'<div class="mp-both">both ban it</div>':'')+(tag[mp]?'<div>'+tag[mp]+'</div>':'')+'</td>'+cell(A,mp)+cell(B,mp)+'</tr>'});
 h+='</table></div>';
 if(pred)h+='<div class="muted" style="font-size:11px;margin-top:6px">The tag under each map is an estimated veto: each team bans the map it bans most and picks the map it picks most, assuming '+esc(g.team1)+' goes first. On 258 past BO3s it got 2 of the 3 played maps right on average, and maps both teams ban half the time or more were banned 92% of the time.</div>';
 else if(A.n<MIN||B.n<MIN)h+='<div class="muted" style="font-size:11px;margin-top:6px">No estimated veto: '+esc(A.n<MIN?g.team1:g.team2)+' has fewer than '+MIN+' saved vetoes.</div>';
 return h+'</div>'}
function gLogo(t){var u=window.GPCards?GPCards.logoUrl(t):null,ini=esc(String(t||'?').replace(/[^A-Za-z0-9]/g,'').slice(0,2).toUpperCase()||'?');return u?'<img src="'+esc(u)+'" alt="" loading="lazy" onerror="this.outerHTML=\'<span class=&quot;smk-mono&quot;>'+ini+'</span>\'">':'<span class="smk-mono">'+ini+'</span>'}
function gProps(g){var n=0;LINES.forEach(function(l){if((teq(l.team,g.team1)&&teq(l.opponent,g.team2))||(teq(l.team,g.team2)&&teq(l.opponent,g.team1)))n++});return n}
function gMaps(g){var L=LIVE[g.id];return L&&L.maps?L.maps:[]} // maps 1-2 from /live: {n, map, status, score:[team1, team2]}
function gMapName(x){return x.map?String(x.map).replace(/^de_/,'').replace(/^./,function(c){return c.toUpperCase()}):'Map '+x.n}
function gCurMap(g){var ms=gMaps(g),cur=ms.filter(function(x){return x.status==='current'})[0];if(cur)return cur.n;var cl=isLive(g)&&citoFor(g);if(cl&&cl.s1!=null&&cl.s2!=null)return cl.s1+cl.s2+1;return g.s1!=null&&g.s2!=null&&isLive(g)?(+g.s1)+(+g.s2)+1:null}
function gPills(g){var ms=gMaps(g);if(!ms.length)return '';return '<div class="smk-maps">'+ms.map(function(x){var sc=x.score&&x.score[0]!=null?' '+x.score[0]+'–'+x.score[1]:'';return '<span class="'+(x.status==='current'?'cur':x.status==='finished'?'won':'')+'">'+esc(gMapName(x))+esc(sc)+(x.status==='current'?' · live':'')+'</span>'}).join('')+'</div>'}
function gStatus(g){if(isLive(g)){var c=gCurMap(g),cl=citoFor(g);return '<span class="smk-live">● LIVE'+(c?' · MAP '+c:'')+(cl&&cl.map?' · '+esc(cl.map):'')+(cl&&cl.m1!=null?' '+cl.m1+'–'+cl.m2:'')+(cl&&cl.round!=null?' · R'+cl.round:'')+'</span>'}return '<span class="smk-t">'+esc(ftime(g.start))+' CT</span>'} // the day is the list's group header
function gScore(g){var cl=isLive(g)&&citoFor(g);if(cl&&cl.s1!=null&&cl.s2!=null)g=Object.assign({},g,{s1:cl.s1,s2:cl.s2});if(!isLive(g)||g.s1==null||g.s2==null)return '<div class="smk-sc vs">'+(g.bo?'BO'+esc(g.bo):'VS')+'</div>';return '<div class="smk-sc"><b class="'+(+g.s1>+g.s2?'w':'')+'">'+g.s1+'</b><i>:</i><b class="'+(+g.s2>+g.s1?'w':'')+'">'+g.s2+'</b></div>'}
function gRow(g){var open=String(sel.gopen)===String(g.id),n=gProps(g),lv=isLive(g);
 return '<div class="smk-row'+(lv?' lv':'')+(open?' open':'')+'"><button type="button" class="smk-hit" data-act="gopen" data-i="'+g.id+'" aria-expanded="'+(open?'true':'false')+'"><div class="smk-meta">'+gStatus(g)+'<span class="smk-badges">'+(g.tier?'<span class="smk-tier">T'+esc(g.tier)+'</span>':'')+(g.ev==='lan'?'<span class="smk-tier lan">LAN</span>':'')+(n?'<span class="smk-props">'+n+' props</span>':'')+'</span></div>'+
  '<div class="smk-teams"><div class="smk-tm">'+gLogo(g.team1)+'<span>'+esc(g.team1)+'</span></div>'+gScore(g)+'<div class="smk-tm r"><span>'+esc(g.team2)+'</span>'+gLogo(g.team2)+'</div></div>'+(lv?gPills(g):'')+'</button>'+(open?gCentre(g,n):'')+'</div>'}
function gRoster(team){var ps=roster(team);if(!ps.length)return '<div class="muted">No roster data</div>';return '<div class="smk-roster">'+ps.map(function(p){var r=roleFor({player:p,team:team});return '<span>'+esc(p)+(r?' <em>'+esc(r)+'</em>':'')+'</span>'}).join('')+'</div>'}
function gCentre(g,n){var lv=isLive(g),h='<div class="smk-centre">',w=eloWinp(g.team1,g.team2,g.start);
 if(lv){var cb=gCitoBlock(g);h+=cb;var ms=gMaps(g);if(!ms.length&&!cb)h+='<div class="muted">'+(LIVE_OK===false?'Live map scores are not available here.':'Map scores load within a minute…')+'</div>';
  ms.forEach(function(x){var a=x.score&&x.score[0]!=null?+x.score[0]:null,b=x.score&&x.score[1]!=null?+x.score[1]:null;
   h+='<div class="smk-mp"><div class="smk-mph"><span>Map '+x.n+(x.map?' · '+esc(gMapName(x)):'')+'</span>'+(a!=null?'<b><em class="'+(a>b?'w':'')+'">'+a+'</em> – <em class="'+(b>a?'w':'')+'">'+b+'</em></b>':'<b>'+esc(x.status==='current'?'live':x.status||'–')+'</b>')+'</div>'+(a!=null&&a+b>0?'<div class="smk-bar"><i style="width:'+Math.round(a/(a+b)*100)+'%"></i></div>':'')+'</div>'});
  var m=matchFor(g);if(m&&Object.keys(m.props).length)h+='<div class="smk-k">Prop tracker · Maps 1-2</div>'+trackerBlock(m,true)}
 else if(w!=null){var p=Math.round(w*100);h+='<div class="smk-k">Win chance (Glocky model)</div><div class="smk-mph"><span>'+esc(g.team1)+' <b class="'+(p>=50?'w':'')+'">'+p+'%</b></span><span><b class="'+(p<50?'w':'')+'">'+(100-p)+'%</b> '+esc(g.team2)+'</span></div><div class="smk-bar"><i style="width:'+p+'%"></i></div>'}
 h+=centreExtras(g);
 h+=poolBlock(g);
 h+=blowGameLine(g);
 if(!lv)h+='<div class="smk-two"><div><div class="smk-k">'+esc(g.team1)+(rankOf(g.team1)?' · #'+rankOf(g.team1):'')+'</div>'+gRoster(g.team1)+'</div><div><div class="smk-k">'+esc(g.team2)+(rankOf(g.team2)?' · #'+rankOf(g.team2):'')+'</div>'+gRoster(g.team2)+'</div></div>';
 h+='<div class="btns" style="margin-top:10px">'+(n?'<button class="b" data-act="gamegrade" data-i="'+g.id+'">See '+n+' props</button>':'')+'<button class="g" data-act="gcito" data-i="'+g.id+'">'+(String(sel.gcito)===String(g.id)?'Hide team strength':'Team strength (Cito)')+'</button></div>';
 if(String(sel.gcito)===String(g.id))h+=citoBlock(g);
 h+=streamBlock(g,false);
 return h+'</div>'}
function gList(gs,byDay){if(!gs.length)return '';var groups={},order=[];gs.forEach(function(g){var k=(byDay?dayLabel(cday(g.start))+'|':'')+(g.tournament||'Other');if(!groups[k]){groups[k]=[];order.push(k)}groups[k].push(g)});
 var rank=function(k){var x=groups[k];return (x.some(isLive)?0:2)+(x.some(function(g){return gProps(g)})?0:1)};
 order.sort(function(a,b){var da=byDay?a.split('|')[0]:'',db=byDay?b.split('|')[0]:'';if(da!==db)return groups[a][0].start<groups[b][0].start?-1:1;return rank(a)-rank(b)});
 var last='';return '<div class="smk">'+order.map(function(k){var parts=k.split('|'),day=byDay?parts[0]:'',ev=byDay?parts.slice(1).join('|'):k,hd=byDay&&day!==last?'<div class="smk-day">'+esc(day)+'</div>':'';last=day;
  return hd+'<div class="smk-ev">'+esc(ev)+'</div><div class="smk-grid">'+groups[k].sort(function(a,b){return a.start<b.start?-1:1}).map(gRow).join('')+'</div>'}).join('')+'</div>'}
function viewGames(){if(!GAMES.length)return '<div class="card"><h2>Games</h2><div class="warn">No schedule loaded yet. Run the "Update CS2 games" workflow once to create games.json.</div></div>';
 var allLv=GAMES.filter(isLive),allUp=GAMES.filter(isUp),f=sel.gf||'props',pf=function(g){return f==='all'||gameHasBookLines(g)},lv=allLv.filter(pf),up=allUp.filter(pf);
 var sm=startedMatches().filter(startedHasBookLines),v=sel.gv||(lv.length?'live':'up'),age=gamesAge();pollLive();
 var h='<div class="btns gsubs" style="margin-bottom:8px"><button class="'+(v==='live'?'b':'g')+'" data-act="gsub" data-v="live">● Live · '+lv.length+'</button><button class="'+(v==='up'?'b':'g')+'" data-act="gsub" data-v="up">Upcoming · '+up.length+'</button><button class="'+(v==='started'?'b':'g')+'" data-act="gsub" data-v="started">Started today · '+sm.length+'</button></div>';
 if(v!=='started')h+='<div class="smk-tabs" style="margin:0 0 8px"><button type="button" class="'+(f==='props'?'on':'')+'" data-act="gf" data-f="props">With props · '+(v==='live'?allLv:allUp).filter(gameHasBookLines).length+'</button><button type="button" class="'+(f==='all'?'on':'')+'" data-act="gf" data-f="all">All matches · '+(v==='live'?allLv:allUp).length+'</button></div>';
 if(age!=null&&age>90)h+='<div class="warn">This game data is '+(Math.round(age/6)/10)+' hours old, so live status may be out of date.</div>';
 h+=emptyBoardHtml();
 var foot='<div class="muted" style="margin-top:8px">Schedule from bo3.gg, updated '+esc(META.games_at||'')+(age!=null?' ('+Math.round(age)+' min ago)':'')+'. Times are Central. Live map scores and the prop tracker refresh about every minute. Tap a match for the Match Centre.</div>';
 if(v==='started'){if(!sm.length)return h+'<div class="card"><h2>Started today</h2><div class="muted">No match with PrizePicks or Underdog lines has started yet today (Central).</div></div>';
  return h+'<h2>Started today · props from their pre-game line</h2><div class="grid c2">'+sm.map(startedCard).join('')+'</div>'}
 if(v==='live'){if(!lv.length)return h+'<div class="card"><div class="muted">'+(f==='props'?'No live matches with PrizePicks or Underdog lines right now.'+(allLv.length?' '+allLv.length+' other match'+(allLv.length>1?'es are':' is')+' live: tap All matches.':''):'No CS2 matches are live right now.')+'</div></div>'+foot;
  return h+gList(lv,false)+foot}
 if(!up.length)return h+'<div class="card"><div class="muted">'+(boardEmpty()?'No upcoming matches with lines right now.':f==='props'?'No upcoming matches with PrizePicks or Underdog lines.':'No upcoming matches.')+'</div></div>'+foot;
 return h+gList(up,true)+foot}
function lineDays(ls){var t=cday(),set={};set[t]=1;set[addDays(t,1)]=1;ls.forEach(function(l){if(l.start)set[cday(l.start)]=1});return Object.keys(set).sort().filter(function(d){return d>=t})}
var LPAGE=25;
// ---- Lines > Trends: how often a player went over or under this exact line before (trends.js). Display only, never touches a grade.
function trendFor(l){if(isCombo(l.player)||typeof GPTrends==='undefined')return null;var p=find(l.player,l.team);if(!p)return null;var ev=null;try{ev=evFor(l.team||p.team,l.opp,l.start)[0]}catch(e){}
 var t=GPTrends.find(seriesFor(p,l.period),l.stat,l.line,{before:l.start?String(l.start).slice(0,10):'',ev:ev,same:l.opp?function(o){return teq(o,l.opp)}:null});return t[0]||null}
function trendsHtml(rows){var by={},L=[];rows.forEach(function(a){var l=a[0],t;if(l.start&&new Date(l.start).getTime()<NOW())return;t=trendFor(l);if(!t)return;var k=[norm(l.player),l.stat,l.period,l.line].join('|');if(by[k]){if(l.book&&by[k].bk.indexOf(l.book)<0)by[k].bk.push(l.book);return}L.push(by[k]={l:l,i:a[1],t:t,bk:l.book?[l.book]:[]})});
 L.sort(function(a,b){return GPTrends.score(b.t)-GPTrends.score(a.t)||String(a.l.start).localeCompare(String(b.l.start))});var max=LPAGE*(sel.lmore||1);
 return '<div class="card lnlist"><h2>Trends</h2><div class="muted">Players who usually land on the same side of the current line. Strongest first.</div>'+(L.length?L.slice(0,max).map(function(r){var l=r.l,t=r.t,u=t.pick==='UNDER',w=u?'Under':'Over',g=l.g,m=l.period==='Map 1'?'Map 1 ':'maps 1-2 ',one=t.key==='h2h'?'against this team':'';
  return '<button type="button" class="tr-r'+(u?' u':'')+'" data-act="lg" data-raw="1" data-i="'+r.i+'"><span class="tr-t"><b>'+esc(l.player)+'</b><small>'+esc(l.team)+(l.opp?' vs '+esc(l.opp):'')+'</small></span><span class="tr-n"><b>'+Math.round(100*t.rate)+'%</b><small>'+t.hit+' of '+t.n+'</small></span><strong>'+w+' '+l.line+' '+esc(sname(l.stat,l.period))+'</strong><span class="tr-s">'+(u?'Stayed under ':'Went over ')+l.line+' '+m+(l.stat==='hs'?'headshots':'kills')+' in '+t.hit+' of the '+esc(t.label)+' ('+t.avg.toFixed(1)+' average).</span><span class="tr-b"><i style="width:'+Math.round(100*t.rate)+'%"></i></span><small class="tr-f">'+esc(r.bk.join(' + '))+(l.start?' · '+esc(fmt(l.start)):'')+(g&&g.pick?' · <em class="'+(g.pick===t.pick?'y':'n')+'">Grader '+(g.pick===t.pick?'agrees':'says '+(g.pick==='OVER'?'Over':'Under'))+' ('+esc(g.grade)+')</em>':'')+'</small></button>'}).join('')+(L.length>max?'<button class="g more" data-act="lmore">Show more · '+(L.length-max)+' left</button>':''):'<div class="muted tr-e">No strong trends on these lines right now. A trend needs at least 70% one way.</div>')
  +'<div class="muted tr-w">Trends show past results, not a prediction. Lines already account for a lot of this, so check the grade too.</div></div>'}
function viewLines(){var ls=allLines(true);
 if(boardEmpty()&&!ls.length)return '<div class="card"><h2>Lines</h2>'+emptyBoardHtml()+'</div>';
 var days=lineDays(ls),cnt={},t0=cday();
 ls.forEach(function(l){var k=l.start?cday(l.start):t0;cnt[k]=(cnt[k]||0)+1});
 var d=sel.ld;if(!d||(d!=='all'&&days.indexOf(d)<0))d=cnt[t0]?t0:(days.filter(function(x){return cnt[x]})[0]||'all');
 var bkey=function(l){var b=String(l.book||'').toLowerCase();return b.indexOf('prize')>-1?'pp':b.indexOf('underdog')>-1?'ud':'other'},bf=sel.lb||'all',bc={all:0,pp:0,ud:0};
 // Map 1 / Maps 1-2 filter: every line is kept (no either/or rule here). It shows when both kinds are up for this day and book. Default Maps 1-2.
 var dayRaw=[];ls.forEach(function(l){var k=l.start?cday(l.start):t0;if((d==='all'||k===d)&&(bf==='all'||bkey(l)===bf))dayRaw.push(l)});
 var pc=typeof GPMap1!=='undefined'?GPMap1.periodChoice(dayRaw,sel.lp):{show:false,mode:'all',n:{all:dayRaw.length}},pOK=function(l){return typeof GPMap1==='undefined'||GPMap1.periodMatches(l,pc.mode)};
 var GR={'A+':0,'A':1,'B+':2,'B':3,'C+':4,'C':5,'D':6,'F':7},grk=function(l){return l.g&&GR[l.g.grade]!=null?GR[l.g.grade]:99},gf=sel.lgr||'all',gOK=function(l){var r=grk(l);return gf==='best'?r<=3:gf==='worst'?(r===6||r===7):true},gc={all:0,best:0,worst:0};
 var tot=0;cnt={};ls.forEach(function(l){if(!pOK(l))return;var k=l.start?cday(l.start):t0;tot++;cnt[k]=(cnt[k]||0)+1;if(d==='all'||k===d){bc.all++;if(bkey(l)==='pp')bc.pp++;else if(bkey(l)==='ud')bc.ud++;if(bf==='all'||bkey(l)===bf){var r=grk(l);gc.all++;if(r<=3)gc.best++;else if(r===6||r===7)gc.worst++}}});
 var chip=function(on,act,k,v,lab,n){return '<button class="fchip'+(on?' on':'')+'" data-act="'+act+'" data-'+k+'="'+v+'">'+lab+'<em>'+n+'</em></button>'},fg=function(lab,inner){return '<div class="fgrp"><span class="flab">'+lab+'</span><div class="fchips">'+inner+'</div></div>'};
 var trOn=sel.lv==='trends',h='<div class="hk-seg ln-seg" role="group" aria-label="View">'+[['props','Props'],['trends','Trends']].map(function(v){var on=(v[0]==='trends')===trOn;return '<button type="button" data-act="lview" data-v="'+v[0]+'" aria-pressed="'+on+'" class="'+(on?'on':'')+'">'+v[1]+'</button>'}).join('')+'</div><div class="card fbar">'+fg('Day',days.map(function(x){return chip(d===x,'lday','d',x,esc(dayLabel(x)),cnt[x]||0)}).join('')+chip(d==='all','lday','d','all','All',tot));
 h+=fg('Book',[['all','All'],['pp','PrizePicks'],['ud','Underdog']].map(function(x){return chip(bf===x[0],'lbook','b',x[0],x[1],bc[x[0]])}).join(''));
 if(pc.show)h+=fg('Maps',[['all','All'],['12','Maps 1-2'],['m1','Map 1']].map(function(x){return chip(pc.mode===x[0],'lper','p',x[0],x[1],pc.n[x[0]])}).join(''));
 if(!trOn)h+=fg('Grades',[['all','All'],['best','Best'],['worst','Worst']].map(function(x){return chip(gf===x[0],'lgr','g',x[0],x[1],gc[x[0]])}).join(''));
 h+='</div>';
 var dayBook=[];ls.forEach(function(l,i){var k=l.start?cday(l.start):t0;if(pOK(l)&&(trOn||gOK(l))&&(d==='all'||k===d)&&(bf==='all'||bkey(l)===bf))dayBook.push([l,i])});
 if(trOn)return h+trendsHtml(dayBook);
 var vis=dayBook;
 if(gf!=='all')vis.sort(function(a,b){var ra=grk(a[0]),rb=grk(b[0]);if(ra!==rb)return gf==='best'?ra-rb:rb-ra;var ea=a[0].g?a[0].g.edgePP:-999,eb=b[0].g?b[0].g.edgePP:-999;return gf==='best'?eb-ea:ea-eb});else
 vis.sort(function(a,b){var x=a[0].start||'9',y=b[0].start||'9';if(x!==y)return x<y?-1:1;var ea=a[0].g?a[0].g.edgePP:-999,eb=b[0].g?b[0].g.edgePP:-999;return eb-ea});
 var nowL=NOW(),isSt=function(a){return a[0].start&&new Date(a[0].start).getTime()<nowL};vis=vis.filter(function(a){return !isSt(a)}).concat(vis.filter(isSt));var firstSt=-1;vis.some(function(a,j){if(isSt(a)){firstSt=j;return true}});
 var perLabel=!vis.length?'':(pc.mode==='m1'?'Map 1':pc.mode==='12'?'Maps 1-2':pc.show?'Maps 1-2 + Map 1':(vis[0][0].period==='Map 1'?'Map 1':'Maps 1-2'));
 h+='<div><div class="card lnlist"><h2>'+(d==='all'?'All lines':esc(dayLabel(d))+' lines')+' · '+(bf==='pp'?'PrizePicks':bf==='ud'?'Underdog':'PrizePicks + Underdog')+(perLabel?' · '+perLabel:'')+(gf==='best'?' · Best graded (B and up)':gf==='worst'?' · Worst graded (D, F)':'')+'</h2>'+(boardEmpty()?emptyBoardHtml():(LINES.length?'<div class="muted">Feed observed '+esc(META.lines_at||'')+'. Refreshes about every 30 minutes. Times are Central.</div>':'<div class="warn">No lines feed is connected yet, so lines are manual. PrizePicks is the source of truth: type the line you see in the app.</div>'))+
 (vis.length?vis.slice(0,LPAGE*(sel.lmore||1)).map(function(a,j){var l=a[0],i=a[1],sep=j===firstSt?'<div class="ln-sep">Already started · '+(vis.length-firstSt)+'</div>':'',g=l.g,live=l.team&&liveFor(l.team),started=l.start&&new Date(l.start).getTime()<NOW();
  var canG=g||!rp(l),tapA=canG?' data-act="lg" data-raw="1" data-i="'+i+'"':' data-act="plview" data-p="'+esc(rp(l))+'"';
  var acts=(canG?'<button class="g ln-add" data-act="ladd" data-raw="1" data-i="'+i+'" aria-label="Add '+esc(l.player)+' to slip">+ Slip</button>':'')+(l.src==='manual'?'<button class="g ln-add" data-act="ldel" data-i="'+l.idx+'" aria-label="Remove line">✕</button>':''),bl=blowFlagLine(g||{team:l.team,opp:l.opp,start:l.start},{start:l.start,team:l.team,opp:l.opp});
  return sep+'<div class="item lnc tap'+(live?' lv':'')+'"'+tapA+' role="button" tabindex="0" title="'+(canG?'Open the full grade':'Research this player')+'"><div class="ln-top"><div class="ln-who"><b class="ln-name">'+esc(l.player)+'</b>'+evBadgeLine(l)+(live?' <span class="pill">LIVE</span>':(started?' <span class="muted">· started</span>':''))+'<div class="ln-team">'+esc(l.team)+(l.opp?' <span class="vs">vs</span> '+esc(l.opp):'')+'</div></div><div class="ln-grade">'+(g?gradePill(g)+pickChance(g):'')+'</div></div>'
   +'<div class="ln-meta"><span class="ln-line">'+l.line+'</span>'+(started?'':mvTag(moveFor(l.book,l.player,l.stat,l.period)))+'<span class="ln-stat">'+sname(l.stat,l.period)+'</span>'+(g?'<span class="ln-proj">proj <b>'+g.proj+'</b></span>':'')+'<span class="ln-when">'+(l.book?'<span class="bk bk-'+bookKey(l)+'">'+esc(l.book)+'</span> ':'')+(l.start?esc(fmt(l.start)):'')+'</span>'+acts+'</div>'
   +(g?hitBoxes(g.hits):'<div class="muted ln-na">'+(l.thin!=null?'Not enough data yet: '+l.thin+' earlier '+(l.thin===1?'series':'series')+' (needs 3). No grade.':'Can\'t grade this one. '+(rp(l)?'Research the player in the Players tab':'Research needed'))+'</div>')
   +(bl?'<div class="ln-foot"><div class="ln-blow">'+bl+'</div></div>':'')+'</div>'}).join('')
  +(vis.length>LPAGE*(sel.lmore||1)?'<button class="g more" data-act="lmore">Show more · '+(vis.length-LPAGE*(sel.lmore||1))+' left</button>':''):(emptyBoardHtml()||'<div class="muted">No lines for this day yet. New lines appear as the books post them.</div>'))+'</div>';
 h+='</div>';return h}
// ---- track record: every saved line is graded with stats from BEFORE its match date, then checked against the real result
var TS_CACHE={};
function teamSeries(team){var k=tn(team);if(TS_CACHE[k])return TS_CACHE[k];var by={};DB.forEach(function(p){if(!teq(p.team,team))return;combos(p).forEach(function(c){if(c.rounds!=null&&!by[c.mid])by[c.mid]={mid:c.mid,date:c.date,rounds:c.rounds}})});return TS_CACHE[k]=Object.keys(by).map(function(m){return by[m]}).sort(function(a,b){return a.date<b.date?1:a.date>b.date?-1:0})}
function avgRounds(team,before){var a=teamSeries(team).filter(function(x){return x.date<before}).slice(0,10);return a.length>=4?mean(a.map(function(x){return x.rounds})):null}
// rounds model: the player's kills (or headshots) per round over his last 10 Map 1+2 series x expected rounds for this matchup (average of both teams' recent Map 1+2 round totals)
function roundsProj(past,st,opp,team,date){var cs=combos(past).filter(function(c){return c.rounds&&c[st]!=null}).slice(0,10);if(cs.length<4)return null;var k=0,r=0;cs.forEach(function(c){k+=c[st];r+=c.rounds});var e1=avgRounds(team,date),e2=opp?avgRounds(opp,date):null;if(e1==null&&e2==null)return null;var E=e1==null?e2:e2==null?e1:(e1+e2)/2;return Math.round(k/r*E*10)/10}
// one pick per player/stat/day: a locked entry wins over an unlocked one (e.g. a second entry made when a book moved the start time); otherwise file order
function lockFirst(h){return h.map(function(e,i){return[e,i]}).sort(function(a,b){var la=a[0].lock&&a[0].lock.grade?0:1,lb=b[0].lock&&b[0].lock.grade?0:1;return la-lb||a[1]-b[1]}).map(function(x){return x[0]})}
function recordData(){TS_CACHE={};var rows=[],pending=0,nodata=0,seen={},pushes=0,voids=0,bo1Pushes=0;
 lockFirst(HIST||[]).forEach(function(e){var st=normStat(e.stat);if(!st||!e.start)return;var t=new Date(e.start).getTime();if(isNaN(t))return;
  if(t>NOW()-1*3600000){pending++;return}
  var rs=e.result||null;if(rs&&rs.outcome==='void'){voids++;return}
  if(isCombo(e.player)){ // combo: needs the locked pick, and every player's result for that match added up
   if(!(e.lock&&e.lock.grade)){nodata++;return}
   var d1=cday(e.start),per=typeof GPMap1!=='undefined'?GPMap1.periodOf(e):(e.period||'Maps 1-2'),k1=norm(e.player)+st+d1+per;if(seen[k1])return;var tot=0,okc=true;
   e.player.split('+').forEach(function(n){var pc=find(n.trim(),e.team),bc=null;if(!pc){okc=false;return}
    seriesFor(pc,per).forEach(function(c){if(!c.date||!teq(c.opp,e.opponent))return;var dd=Math.abs((new Date(c.date+'T12:00:00Z')-new Date(d1+'T12:00:00Z'))/864e5);if(dd<=1&&(!bc||dd<bc.dd))bc={c:c,dd:dd}});
    if(!bc||bc.c[st]==null)okc=false;else tot+=bc.c[st]});
   if(!okc){nodata++;return}
   var lc=+e.lock.line;if(tot===lc){if(!seen[k1]){pushes++;if(rs&&rs.bo1)bo1Pushes++}seen[k1]=1;return}seen[k1]=1;
   rows.push({team:e.team,opp:e.opponent,player:e.player,stat:st,line:lc,act:tot,pick:e.lock.pick,grade:oldG(e.lock),proj:e.lock.proj,locked:true,lat:e.lock.at||'',hit:e.lock.pick==='OVER'?tot>lc:tot<lc,start:e.start,period:per,bo1:!!(rs&&rs.bo1)});return}
  var p=find(e.player,e.team);if(!p){nodata++;return}
  var d0=cday(e.start),per=typeof GPMap1!=='undefined'?GPMap1.periodOf(e):(e.period||'Maps 1-2'),key=norm(e.player)+st+d0+per;if(seen[key])return;
  var best=null;seriesFor(p,per).forEach(function(c){if(!c.date||!teq(c.opp,e.opponent))return;var dd=Math.abs((new Date(c.date+'T12:00:00Z')-new Date(d0+'T12:00:00Z'))/864e5);if(dd<=1&&(!best||dd<best.dd))best={c:c,dd:dd}});
  if(!best||best.c[st]==null){nodata++;return}
  var past={name:p.name,team:p.team,logs:(p.logs||[]).filter(function(l){return l.date&&l.date<best.c.date})};
  var lk=e.lock&&e.lock.grade?e.lock:null; // locked in when the line was first seen: the exact grade, projection and pick the app gave then
  var line=lk?+lk.line:+e.line,g=lk?{grade:oldG(lk),proj:lk.proj,pick:lk.pick}:grade(p,st,line,e.opponent,{team:e.team,book:e.book,odds:e.odds,before:best.c.date,period:per,shrink:1});if(!g){nodata++;return}
  var act=best.c[st];if(act===line){pushes++;if(rs&&rs.bo1)bo1Pushes++;seen[key]=1;return}seen[key]=1;
  var pick=lk?lk.pick:(g.pick||((g.grade==='D'||g.grade==='F')?'UNDER':'OVER'));
  rows.push({team:e.team,opp:e.opponent,player:e.player,stat:st,line:line,act:act,rproj:roundsProj(past,st,e.opponent,p.team,best.c.date),pick:pick,grade:g.grade,proj:g.proj,locked:!!lk,lat:lk?(lk.at||''):'',hit:pick==='OVER'?act>line:act<line,model:lk?(lk.model||'v1'):'v2',pOver:lk?lk.p_over:g.pOver,start:e.start,period:per,bo1:!!(rs&&rs.bo1),bait:(seriesFor(p,per).filter(function(c){return c.date<best.c.date&&c[st]!=null}).slice(0,5).filter(function(c){return c[st]>=line}).length===5)})});
 rows.forEach(function(r){r.day=cday(r.start)});rows.sort(function(a,b){return a.start<b.start?1:-1});return{rows:rows,pending:pending,nodata:nodata,pushes:pushes,voids:voids,bo1Pushes:bo1Pushes,total:(HIST||[]).length}}
// Collapses each deep-dive section of a card into a tap-to-open panel. Open/closed state survives re-renders (FOLD).
var FOLD={'Latest results':1,'All picks that day':1};
function foldSecs(h){var parts=h.split(/<h2 style="margin-top:1[26]px">/);if(parts.length<2)return h;
 return parts[0]+parts.slice(1).map(function(p){var i=p.indexOf('</h2>'),t=p.slice(0,i),k=t.replace(/<[^>]*>/g,'');return '<details class="fold" data-k="'+esc(k)+'"'+(FOLD[k]?' open':'')+'><summary>'+t+'</summary><div class="fold-b">'+p.slice(i+5)+'</div></details>'}).join('')}
document.addEventListener('toggle',function(e){var d=e.target;if(d&&d.classList&&d.classList.contains('fold')&&d.dataset.k){if(d.open)FOLD[d.dataset.k]=1;else delete FOLD[d.dataset.k]}},true);
// ---- Daily grader check (admin only): tune_report.json from tune_daily.py (the Worker hands it to the admin only).
var TUNE=null;
function tuneCard(){if(!TUNE||!HIST)return '';var t=TUNE,d=t.decision||{},y=t.yesterday||{},rc=y.record||{};
 var pct=function(k){return Math.round(100*(1-k))+'%'},row=function(r){return '<tr><td>'+esc(String(r.k))+'</td><td>'+r.n+'</td><td>'+r.w+'-'+r.l+' ('+(r.pct==null?'–':r.pct+'%')+')</td><td>'+(r.vs_proj>=0?'+':'')+r.vs_proj+'</td></tr>'},
  tbl=function(title,a){return a&&a.length?'<h2 style="margin-top:12px">'+title+'</h2><div class="scroll"><table class="tight"><tr><th></th><th>Picks</th><th>Record</th><th>Result vs proj</th></tr>'+a.map(row).join('')+'</table></div>':''};
 var h='<div class="card" style="margin-top:12px"><h2>Daily grader check</h2><div class="muted">Runs every 12 hours (about 4:47 AM and 4:47 PM Central): works out why the picks settled since the last check won or lost, then retunes the live projection cut from the last '+((t.rule||{}).window_days||21)+' days of results (newer days count more, at most '+Math.round(100*((t.rule||{}).max_step||.02))+' points per check). Updated '+esc(fmt(t.updated))+'.</div>';
 h+='<div class="stats"><div class="st"><b>'+(rc.w!=null?rc.w+'-'+rc.l:'–')+'</b><span>'+(y.since?'Settled since '+esc(fmt(y.since)):esc(dayLabel(y.day||'')))+(rc.pct!=null?' · '+rc.pct+'%':'')+'</span></div><div class="st"><b>'+(d.to!=null?pct(d.to):'–')+'</b><span>Projection cut now'+(d.changed?' (was '+pct(d.from)+')':'')+'</span></div><div class="st"><b>'+(d.best!=null?pct(d.best):'–')+'</b><span>Best cut, last '+(d.window_days||21)+' days'+(d.best_hit!=null?' ('+d.best_hit+'%)':'')+'</span></div></div>';
 h+='<div class="muted" style="margin-bottom:6px">'+esc(d.why||'')+'</div>';
 var ts=t.team_strength;if(ts&&ts.to){var tv=function(v){return v?'on ('+v.toFixed(2)+')':'off'};h+='<div class="item"><div><b>Team strength</b> <span class="muted">favorites up, underdogs down · checked on the last '+(ts.hold_days||4)+' days it did not train on</span><div class="muted" style="margin-top:4px">'+esc(ts.why||'')+'</div></div><div><span class="pill">Kills '+tv(ts.to.kills)+'</span> <span class="pill">HS '+tv(ts.to.hs)+'</span></div></div>'}
 if(y.notes&&y.notes.length)h+='<h2 style="margin-top:8px">What happened</h2>'+y.notes.map(function(n){return '<div class="item"><div>'+esc(n)+'</div></div>'}).join('');
 var inner=tbl('Over / Under',y.side)+tbl('Series length',y.length)+tbl('Blowouts',y.blowout)+tbl('Stat',y.stat)+tbl('LAN / online',y.ev)+tbl('Grade',y.grade)+tbl('Matches',y.match)+tbl('Worst teams',y.team);
 if(y.misses&&y.misses.length)inner+='<h2 style="margin-top:12px">Biggest misses</h2>'+y.misses.map(function(m){return '<div class="item"><div><b>'+esc(m.player)+'</b> <span class="muted">'+esc(m.team)+' vs '+esc(m.opp)+' · '+esc(m.stat)+' · '+esc(m.pick)+' '+m.line+' · got '+m.act+' · proj '+m.proj+(m.rounds?' · '+m.rounds+' rounds':'')+'</span></div><div><span class="pill u">'+esc(m.grade||'')+'</span></div></div>'}).join('');
 if(t.history&&t.history.length)inner+='<h2 style="margin-top:12px">Tuning log</h2><div class="scroll"><table class="tight"><tr><th>Check</th><th>Cut</th><th>Since last check</th><th>Why</th></tr>'+t.history.map(function(x){var yy=x.yesterday||{};return '<tr><td>'+esc(x.at?fmt(x.at):x.date)+'</td><td>'+pct(x.from)+(x.changed?' → '+pct(x.to):'')+'</td><td>'+(yy.w!=null?yy.w+'-'+yy.l:'–')+'</td><td class="muted">'+esc(x.why||'')+'</td></tr>'}).join('')+'</table></div>';
 h+=foldSecs(inner);
 return h+'</div>'}
function recordCard(){if(HIST==null)return '';var h='<div class="card" style="margin-top:12px"><h2>Track record</h2>';
 if(HIST==null)return h+'<div class="warn">No line history yet. It starts saving after the next "Update CS2 lines" run with the new script.</div></div>';
 var R=recordData(),allRows=R.rows,map1Rows=allRows.filter(function(r){return r.period==='Map 1'}),rows=allRows.filter(function(r){return r.period!=='Map 1'});
 if(!rows.length&&!map1Rows.length)return h+'<div class="muted">'+R.total+' lines saved so far. '+R.pending+' waiting for their matches to finish, '+R.nodata+' finished but not matched to results yet (player stats refresh once a day). The record fills in by itself.</div></div>';
 if(!rows.length){h+='<div class="muted" style="margin-bottom:8px">No settled Maps 1-2 picks in this record yet. Map 1 results (kept separate) are below.</div>';rows=[];}
 var dm={},dl=[];rows.forEach(function(r){if(!dm[r.day]){dm[r.day]=[];dl.push(r.day)}dm[r.day].push(r)});dl.sort().reverse();
 var D=sel.rd&&dm[sel.rd]?sel.rd:'all',vis=D==='all'?rows:dm[D];
 var hits=vis.filter(function(r){return r.hit}).length,err=vis.map(function(r){return r.proj-r.act});
 var dlv=sel.rall?dl:dl.slice(0,7);if(D!=='all'&&dlv.indexOf(D)<0)dlv=dlv.concat([D]);
 h+='<h2>By day</h2><div class="scroll"><table class="tight"><tr><th>Date</th><th>Picks</th><th>Record</th><th>Hit rate</th><th></th></tr>'+dlv.map(function(d){var r=dm[d],w=r.filter(function(x){return x.hit}).length;return '<tr'+(D===d?' style="outline:1px solid var(--green)"':'')+'><td>'+esc(dayLabel(d))+'</td><td>'+r.length+'</td><td>'+w+'-'+(r.length-w)+'</td><td>'+Math.round(w/r.length*100)+'%</td><td><button class="'+(D===d?'b':'g')+'" data-act="rday" data-d="'+d+'">View</button></td></tr>'}).join('')+'</table></div><div class="btns" style="margin:8px 0"><button class="'+(D==='all'?'b':'g')+'" data-act="rday" data-d="all">All days · '+rows.length+'</button>'+(dl.length>7?'<button class="g" data-act="rall">'+(sel.rall?'Show last 7 days':'Show all '+dl.length+' days')+'</button>':'')+'</div>';
 h+='<h2 style="margin-top:8px">'+(D==='all'?'All days':esc(dayLabel(D)))+'</h2><div class="stats"><div class="st"><b>'+hits+'-'+(vis.length-hits)+'</b><span>Record ('+Math.round(hits/vis.length*100)+'%)</span></div><div class="st"><b>'+vis.length+'</b><span>Graded picks</span></div><div class="st"><b>'+fv(mean(err.map(Math.abs)))+'</b><span>Avg miss (kills/HS)</span></div><div class="st"><b>'+(mean(err)>=0?'+':'')+fv(mean(err))+'</b><span>Projection bias</span></div></div>';
 h+='<div class="scroll"><table><tr><th>Grade</th><th>Picks</th><th>Hit rate</th></tr>'+gradesIn(vis).map(function(G){var r=vis.filter(function(x){return x.grade===G}),hh=r.filter(function(x){return x.hit}).length;return '<tr><td>'+G+'</td><td>'+r.length+'</td><td>'+(r.length?Math.round(hh/r.length*100)+'% ('+hh+'-'+(r.length-hh)+')':'–')+'</td></tr>'}).join('')+'</table></div>';
 function wl(r){var w=r.filter(function(x){return x.hit}).length;return r.length?w+'-'+(r.length-w)+' ('+Math.round(w/r.length*100)+'%)':'–'}
 var sp=function(f){return vis.filter(f)};
 h+='<h2 style="margin-top:12px">Where picks win and lose</h2><div class="scroll"><table><tr><th>Grade</th><th>Kills</th><th>Headshots</th><th>Over</th><th>Under</th></tr>'+gradesIn(vis).map(function(G){return '<tr><td>'+G+'</td><td>'+wl(sp(function(x){return x.grade===G&&x.stat==='kills'}))+'</td><td>'+wl(sp(function(x){return x.grade===G&&x.stat==='hs'}))+'</td><td>'+wl(sp(function(x){return x.grade===G&&x.pick==='OVER'}))+'</td><td>'+wl(sp(function(x){return x.grade===G&&x.pick==='UNDER'}))+'</td></tr>'}).join('')+'<tr><td>All</td><td>'+wl(sp(function(x){return x.stat==='kills'}))+'</td><td>'+wl(sp(function(x){return x.stat==='hs'}))+'</td><td>'+wl(sp(function(x){return x.pick==='OVER'}))+'</td><td>'+wl(sp(function(x){return x.pick==='UNDER'}))+'</td></tr></table></div>';
 var bk=[[0,.05,'Under 5%'],[.05,.10,'5-10%'],[.10,.15,'10-15%'],[.15,.20,'15-20%'],[.20,.30,'20-30%'],[.30,9,'30%+']];
 h+='<h2 style="margin-top:12px">Hit rate by edge size</h2><div class="scroll"><table><tr><th>Projection vs line</th><th>Picks</th><th>Record</th></tr>'+bk.map(function(b){var r=sp(function(x){var e=Math.abs(x.proj-x.line)/x.line;return e>=b[0]&&e<b[1]});return '<tr><td>'+b[2]+'</td><td>'+r.length+'</td><td>'+wl(r)+'</td></tr>'}).join('')+'</table></div><div class="muted" style="margin-top:6px">Locked picks only: '+wl(sp(function(x){return x.locked}))+'. All picks: '+wl(vis)+'.</div>';
 // (the old 'shadow test' table applied a +4% Over shift and was removed with grader v2)
 function wls(a){var w=a.filter(function(x){return x}).length;return a.length?w+'-'+(a.length-w)+' ('+Math.round(w/a.length*100)+'%)':'–'}
 // ---- rounds model (shadow 2): per-round rate x expected rounds. Needs round counts in the data (saved by the daily update from now on).
 var rv=vis.filter(function(r){return r.rproj!=null&&r.proj!=null});
 function rt(r){var pc=(r.rproj-r.line)/r.line,m=Math.abs(pc),t=m>=.10?'Strong':m>=.06?'Good':m>=.03?'Lean':m>=.01?'Weak':'Toss-up',pk=pc>=0?'OVER':'UNDER';return{m:m,tier:t,pick:pk,hit:pk==='OVER'?r.act>r.line:r.act<r.line}}
 var rr=rv.map(function(r){return{r:r,q:rt(r)}});
 h+='<h2 style="margin-top:12px">Rounds model</h2>';
 if(rr.length<10)h+='<div class="muted">Only '+rr.length+' of '+vis.length+' picks have round data so far. Round counts are saved by the daily update and the results job (every 5 hours), so this fills in as new matches finish.</div>';
 else{var nR=Math.ceil(rr.length/3),tl=rr.slice().sort(function(a,b){return Math.abs((b.r.proj-b.r.line)/b.r.line)-Math.abs((a.r.proj-a.r.line)/a.r.line)}).slice(0,nR),tr=rr.slice().sort(function(a,b){return b.q.m-a.q.m}).slice(0,nR);
  var mae=function(f){return fv(mean(rr.map(function(x){return Math.abs(f(x.r)-x.r.act)})))},bias=function(f){var b=mean(rr.map(function(x){return f(x.r)-x.r.act}));return (b>=0?'+':'')+fv(b)};
  h+='<div class="muted" style="margin-bottom:6px">Projection = the player\'s kills (or headshots) per round over his last 10 Map 1+2 series, times the expected rounds for this matchup (the average of both teams\' recent Map 1+2 round totals). Only picks with enough round data ('+rr.length+' of '+vis.length+'). Live grades are untouched.</div><div class="scroll"><table><tr><th>Rounds tier</th><th>Picks</th><th>Record</th><th>Over / Under</th></tr>'+['Strong','Good','Lean','Weak','Toss-up'].map(function(T){var q=rr.filter(function(x){return x.q.tier===T});return '<tr><td>'+T+'</td><td>'+q.length+'</td><td>'+wls(q.map(function(x){return x.q.hit}))+'</td><td>'+q.filter(function(x){return x.q.pick==='OVER'}).length+' / '+q.filter(function(x){return x.q.pick==='UNDER'}).length+'</td></tr>'}).join('')+'</table></div>'
   +'<div class="scroll" style="margin-top:8px"><table><tr><th>Same '+rr.length+' picks</th><th>Most confident third</th><th>All picks</th><th>Avg miss</th><th>Bias</th></tr>'
   +'<tr><td>Live grader</td><td>'+wls(tl.map(function(x){return x.r.hit}))+'</td><td>'+wls(rr.map(function(x){return x.r.hit}))+'</td><td>'+mae(function(r){return r.proj})+'</td><td>'+bias(function(r){return r.proj})+'</td></tr>'
   +'<tr><td>Rounds model</td><td>'+wls(tr.map(function(x){return x.q.hit}))+'</td><td>'+wls(rr.map(function(x){return x.q.hit}))+'</td><td>'+mae(function(r){return r.rproj})+'</td><td>'+bias(function(r){return r.rproj})+'</td></tr>'
   +'<tr><td>Book line itself</td><td>–</td><td>–</td><td>'+mae(function(r){return r.line})+'</td><td>'+bias(function(r){return r.line})+'</td></tr>'
   +'<tr><td>Blend (line 50%, live 25%, rounds 25%)</td><td>–</td><td>–</td><td>'+mae(function(r){return .5*r.line+.25*r.proj+.25*r.rproj})+'</td><td>'+bias(function(r){return .5*r.line+.25*r.proj+.25*r.rproj})+'</td></tr></table></div><div class="muted" style="margin-top:6px">Avg miss is how far the projection is from the real result on average (smaller is better). Bias is projection minus result (0 is best). The Book line row is the benchmark: a projection only has an edge if its miss is smaller than the line\'s own miss.</div>'}
 // ---- over bias test: what if you had simply taken the Over on every graded line? Independent of any grade, projection or lock.
 function ob(r){var n=r.length,o=r.filter(function(x){return x.act>x.line}).length;if(!n)return['–','–','–'];var p=o/n,m=Math.round(196*Math.sqrt(p*(1-p)/n));return[n,o+'-'+(n-o),Math.round(p*100)+'% (±'+m+')']}
 var obRows=[['All picks',rows],['Kills',rows.filter(function(x){return x.stat==='kills'})],['Headshots',rows.filter(function(x){return x.stat==='hs'})],['Locked picks only',rows.filter(function(x){return x.locked})],['Line under 15',rows.filter(function(x){return x.line<15})],['Line 15-25',rows.filter(function(x){return x.line>=15&&x.line<25})],['Line 25 and up',rows.filter(function(x){return x.line>=25})]];
 dl.slice(0,10).forEach(function(d){obRows.push([dayLabel(d),dm[d]])});
 h+='<h2 style="margin-top:12px">Over bias test</h2><div class="muted" style="margin-bottom:6px">What if you had taken the Over on every graded line, ignoring the grader? Pushes are skipped. The number in brackets is the 95% margin of error: a result is only convincing if the whole range stays above the break-even rate of your slip type (usually about 54-58%). Picks from one match move together, so the true margin is wider than shown.</div><div class="scroll"><table><tr><th>Group</th><th>Lines</th><th>Overs hit</th><th>Over hit rate</th></tr>'+obRows.map(function(x){var q=ob(x[1]);return '<tr><td>'+esc(x[0])+'</td><td>'+q[0]+'</td><td>'+q[1]+'</td><td>'+q[2]+'</td></tr>'}).join('')+'</table></div>';
 // ---- by stat: does our projection carry real information for kills? for headshots? (slope 1 = all of our edge is real, 0 = none)
 var NEWG='2026-11-15T02:00:00';
 function bs(r){var n=r.length;if(!n)return['–','–','–','–','–','–'];var w=r.filter(function(x){return x.hit}).length,o=r.filter(function(x){return x.act>x.line}).length,pd=r.map(function(x){return x.proj-x.line}),ad=r.map(function(x){return x.act-x.line}),mp=pd.reduce(function(a,b){return a+b},0)/n,ma=ad.reduce(function(a,b){return a+b},0)/n,sx=0,sy=0;for(var i=0;i<n;i++){sx+=(pd[i]-mp)*(ad[i]-ma);sy+=(pd[i]-mp)*(pd[i]-mp)}
  return[n,w+'-'+(n-w)+' ('+Math.round(w/n*100)+'%)',Math.round(o/n*100)+'%',(mp>=0?'+':'')+mp.toFixed(1),(ma>=0?'+':'')+ma.toFixed(1),n>=15&&sy>0?(sx/sy).toFixed(2):'–']}
 var kR=rows.filter(function(x){return x.stat==='kills'&&x.proj!=null}),hR=rows.filter(function(x){return x.stat==='hs'&&x.proj!=null});
 function big(a){return a.filter(function(x){return (x.proj-x.line)/x.line>=.05})}
 function nw(a){return a.filter(function(x){return x.locked&&x.lat&&x.lat>=NEWG})}
 var bsRows=[['Kills, all',kR],['Kills, projected 5%+ over the line',big(kR)],['Kills, new grader picks only',nw(kR)],['Headshots, all',hR],['Headshots, projected 5%+ over the line',big(hR)],['Headshots, new grader picks only',nw(hR)]];
 h+='<h2 style="margin-top:12px">By stat: is our projection real?</h2><div class="muted" style="margin-bottom:6px">Hit rate is for the pick as graded. Over rate is how often the real result beat the line. Proj and Actual are the average distance from the line. Edge real is 1.00 if all of our projected edge shows up in real results and 0 or less if none of it does (needs 15+ picks). New grader picks are the ones locked since the shadow grader went live.</div><div class="scroll"><table><tr><th>Group</th><th>Picks</th><th>Hit rate</th><th>Over rate</th><th>Proj vs line</th><th>Actual vs line</th><th>Edge real</th></tr>'+bsRows.map(function(x){var q=bs(x[1]);return '<tr><td>'+esc(x[0])+'</td><td>'+q[0]+'</td><td>'+q[1]+'</td><td>'+q[2]+'</td><td>'+q[3]+'</td><td>'+q[4]+'</td><td>'+q[5]+'</td></tr>'}).join('')+'</table></div>';
 function av(a){return a.length?(mean(a)>=0?'+':'')+mean(a).toFixed(1):'–'}
 h+='<h2 style="margin-top:12px">Projection vs reality</h2><div class="scroll"><table><tr><th>Grade</th><th>Picks</th><th>Proj minus line</th><th>Actual minus line</th></tr>'+gradesIn(vis).map(function(G){var r=sp(function(x){return x.grade===G});return '<tr><td>'+G+'</td><td>'+r.length+'</td><td>'+av(r.map(function(x){return x.proj-x.line}))+'</td><td>'+av(r.map(function(x){return x.act-x.line}))+'</td></tr>'}).join('')+'</table></div><div class="muted" style="margin-top:6px">If a grade\'s projection sits above the line but the actual result sits below it (or the reverse), the projection is pointing the wrong way for that grade.</div>';
 var mm={},ml=[];vis.forEach(function(r){var k=[tn(r.team),tn(r.opp)].sort().join('|');if(!mm[k]){mm[k]={n:(r.team||'?')+' vs '+(r.opp||'?'),r:[]};ml.push(mm[k])}mm[k].r.push(r)});
 ml.sort(function(a,b){return b.r.length-a.r.length});
 h+='<h2 style="margin-top:12px">By match</h2><div class="scroll"><table><tr><th>Match</th><th>Picks</th><th>Record</th></tr>'+ml.slice(0,30).map(function(m){return '<tr><td>'+esc(m.n)+'</td><td>'+m.r.length+'</td><td>'+wl(m.r)+'</td></tr>'}).join('')+'</table></div>';
 h+='<h2 style="margin-top:12px">'+(D==='all'?'Latest results':'All picks that day')+'</h2>'+(D==='all'?vis.slice(0,15):vis).map(function(r){return '<div class="item"><div><b>'+esc(r.player)+'</b> <span class="muted">'+sname(r.stat,r.period)+' · '+r.pick+' '+r.line+' · got '+r.act+' · proj '+r.proj+(r.locked?' · locked':'')+'</span></div><div><span class="pill '+(r.hit?'':'u')+'">'+(r.hit?'HIT':'MISS')+' · '+r.grade+'</span>'+(r.bait?baitBadge(r):'')+'</div></div>'}).join('');
 if(map1Rows.length){function wl1(a){var w=a.filter(function(x){return x.hit}).length;return w+'-'+(a.length-w)+' ('+Math.round(w/a.length*100)+'%)'}
  var m1w=map1Rows.filter(function(x){return x.hit}).length;
  h+='<h2 style="margin-top:16px">Map 1 track record (separate)</h2><div class="muted" style="margin-bottom:6px">Map 1 props are settled against Map 1 stats only and are kept out of the Maps 1-2 numbers above so they do not distort that record.</div>';
  h+='<div class="stats"><div class="st"><b>'+m1w+'-'+(map1Rows.length-m1w)+'</b><span>'+Math.round(m1w/map1Rows.length*100)+'% · '+map1Rows.length+' Map 1 picks</span></div></div>';
  h+='<div class="scroll"><table><tr><th>Grade</th><th>Picks</th><th>Record</th></tr>'+gradesIn(map1Rows).map(function(G){var r=map1Rows.filter(function(x){return x.grade===G});return '<tr><td>'+G+'</td><td>'+r.length+'</td><td>'+wl1(r)+'</td></tr>'}).join('')+'</table></div>';
  h+=(sel.rd?map1Rows.filter(function(r){return r.day===sel.rd}):map1Rows.slice(0,10)).map(function(r){return '<div class="item"><div><b>'+esc(r.player)+'</b> <span class="muted">'+sname(r.stat,r.period)+' · '+r.pick+' '+r.line+' · got '+r.act+' · proj '+r.proj+(r.locked?' · locked':'')+'</span></div><div><span class="pill '+(r.hit?'':'u')+'">'+(r.hit?'HIT':'MISS')+' · '+r.grade+'</span></div></div>'}).join('')}
 var bo1Rows=allRows.filter(function(r){return r.bo1}),bo1w=bo1Rows.filter(function(x){return x.hit}).length,bo1p=R.bo1Pushes||0;
 h+='<h2 style="margin-top:16px">Bo1 track record (separate)</h2><div class="muted" style="margin-bottom:6px">Genuine Bo1 props also count in the overall record above (Map 1 Bo1s sit in the Map 1 section). This box is just that Bo1 subset. Maps 1-2 lines on a Bo1 stay void, the same way the books grade them, and forfeits are not counted as Bo1s.</div>';
 if(!bo1Rows.length&&!bo1p){h+='<div class="muted">No settled Bo1 props in this record yet.</div>';}
 else {h+='<div class="stats"><div class="st"><b>'+(bo1Rows.length?bo1w+'-'+(bo1Rows.length-bo1w):'–')+'</b><span>'+(bo1Rows.length?Math.round(bo1w/bo1Rows.length*100)+'% · '+bo1Rows.length+' Bo1 picks':'No decided Bo1 picks')+'</span></div>'+(bo1p?'<div class="st"><b>'+bo1p+'</b><span>Bo1 push'+(bo1p===1?'':'es')+' (left out of the hit rate)</span></div>':'')+'</div>';
  if(bo1Rows.length){h+='<div class="scroll"><table><tr><th>Grade</th><th>Picks</th><th>Record</th></tr>'+gradesIn(bo1Rows).map(function(G){var r=bo1Rows.filter(function(x){return x.grade===G}),w=r.filter(function(x){return x.hit}).length;return '<tr><td>'+G+'</td><td>'+r.length+'</td><td>'+w+'-'+(r.length-w)+' ('+Math.round(w/r.length*100)+'%)</td></tr>'}).join('')+'</table></div>';
  h+=(sel.rd?bo1Rows.filter(function(r){return r.day===sel.rd}):bo1Rows.slice(0,10)).map(function(r){return '<div class="item"><div><b>'+esc(r.player)+'</b> <span class="muted">'+sname(r.stat,r.period)+' · '+r.pick+' '+r.line+' · got '+r.act+' · proj '+r.proj+(r.locked?' · locked':'')+'</span></div><div><span class="pill '+(r.hit?'':'u')+'">'+(r.hit?'HIT':'MISS')+' · '+r.grade+'</span></div></div>'}).join('')}}
 h=foldSecs(h);
 return h+'<div class="muted" style="margin-top:8px">'+rows.filter(function(r){return r.locked}).length+' of '+rows.length+' Maps 1-2 picks are locked in: the exact line, grade, projection and pick the app gave when the line first appeared. Older ones were re-graded afterwards with stats from before their match. Pushes ('+R.pushes+') and voids ('+R.voids+', match not played, forfeit, or Maps 1-2 on a Bo1) are left out of the hit rate. Genuine Bo1 Map 1 props count in the record and have their own box above. Grades A, B, C (Over) and D, F (Under) are grader v2; grades marked (old) were locked by the old grader and mean something else. '+R.pending+' pending, '+R.nodata+' not matched yet. Small samples mean little: wait for a few hundred picks before changing any weights. Map 1 results are listed separately above when any exist.</div></div>'}
// Separate admin-only sheet for picks locked after the Nov 24 2026 2:09 AM CT deploy.
// Hidden when HIST is missing (customers never receive lines_history.json). Does not change recordCard or old locks.
function updateSheetCard(){if(HIST==null||typeof GPTrackSheet==='undefined')return '';return GPTrackSheet.html(GPTrackSheet.fromEntries(HIST,NOW()),esc)}
function opts(){var t={};DB.forEach(function(p){t[p.team]=1});return '<datalist id="plist">'+DB.map(function(p){return '<option value="'+esc(p.name)+'">'+esc(p.team)}).join('')+'</datalist><datalist id="tlist">'+Object.keys(t).sort().map(function(x){return '<option value="'+esc(x)+'">'}).join('')+'</datalist>'}

// ---- Slip reader (Grader tab): upload a slip screenshot, edit the reads, then grade with our math.
var slipUI={step:'idle',error:'',note:'',book:'',entry:null,payout:null,picks:[],results:null,busy:false,fileName:'',detail:''};
function slipReset(){slipUI={step:'idle',error:'',note:'',book:'',entry:null,payout:null,picks:[],results:null,busy:false,fileName:'',detail:''}}
function slipVerdictHtml(r,g){
 if(r.error&&!g)return '<div class="slip-verdict miss">Glocky couldn\'t grade this pick: '+esc(r.error)+'.</div>';
 if(r.verdict==='agree')return '<div class="slip-verdict ok">Glocky agrees — our grade is '+esc(g.pick)+' at a '+esc(g.grade)+(r.like?' (a play we like)':'')+'.</div>';
 if(r.verdict==='disagree')return '<div class="slip-verdict no">Glocky disagrees — our grade is '+esc(g.pick)+' at a '+esc(g.grade)+'.</div>';
 return '<div class="slip-verdict">Glocky graded this line, but the slip did not show Over or Under.</div>';
}
function slipClientGrade(p){
 if(!p||!p.player)return null;
 try{var g=gradeFor(p.player,p.team||'',p.stat==='hs'?'hs':'kills',p.line,p.opponent||p.opp||'',{book:p.book||slipUI.book||'PrizePicks',odds:p.odds,period:p.period||'Maps 1-2',start:p.start||''});return g&&!g.missing?g:null}catch(e){return null}
}
function slipSummaryHtml(s){
 if(!s)return '';
 var bits=[];
 bits.push('Glocky likes <b>'+s.liked+' of '+s.total+'</b> legs');
 if(s.agreed||s.disagreed)bits.push('agrees on '+s.agreed+', disagrees on '+s.disagreed);
 if(s.skipped)bits.push(s.skipped+' could not be graded');
 var h='<div class="card slip-sum"><h2>Slip summary</h2><div>'+bits.join(' · ')+'.</div>';
 if(s.weakest)h+='<div class="muted" style="margin-top:6px">Weakest leg: '+esc(s.weakest)+'</div>';
 if(s.flags&&s.flags.length)h+='<div class="muted" style="margin-top:6px">Flags: '+esc(s.flags.join('; '))+'</div>';
 if(s.book||s.entry!=null||s.payout!=null)h+='<div class="muted" style="margin-top:6px">'+(s.book?esc(s.book):'')+(s.entry!=null?' · entry $'+s.entry:'')+(s.payout!=null?' · payout $'+s.payout:'')+'</div>';
 return h+'</div>';
}
function slipRow(p,i){
 var st=p.stat==='hs'?'hs':'kills';
 var per=p.period==='Map 1'?'Map 1':'Maps 1-2';
 var side=p.side==='under'?'under':(p.side==='over'?'over':'');
 var hint=p.matched?'Matched as '+esc(p.matched.name)+(p.matched.team?' ('+esc(p.matched.team)+')':'')+(p.matched.match==='fuzzy'?' — check the name':'')+(p.boardNote?'. '+esc(p.boardNote):''):(p.error?esc(p.error):'Not matched yet — fix the name if this is wrong');
 return '<div class="slip-row'+(p.error&&!p.matched?' bad':'')+'"><div class="row"><div><label>Player</label><input id="slip-p'+i+'" list="plist" value="'+esc(p.player||'')+'"></div><div><label>Side</label><select id="slip-side'+i+'"><option value=""'+(side?'':' selected')+'>—</option><option value="over"'+(side==='over'?' selected':'')+'>Over</option><option value="under"'+(side==='under'?' selected':'')+'>Under</option></select></div></div><div class="row"><div><label>Stat</label><select id="slip-st'+i+'"><option value="kills"'+(st==='kills'?' selected':'')+'>Kills</option><option value="hs"'+(st==='hs'?' selected':'')+'>Headshots</option></select></div><div><label>Line</label><input id="slip-l'+i+'" type="number" step="0.5" value="'+esc(p.line==null?'':p.line)+'"></div></div><div class="row"><div><label>Period</label><select id="slip-per'+i+'"><option value="Maps 1-2"'+(per==='Maps 1-2'?' selected':'')+'>Maps 1-2</option><option value="Map 1"'+(per==='Map 1'?' selected':'')+'>Map 1</option></select></div><div><label>Opponent</label><input id="slip-o'+i+'" list="tlist" value="'+esc(p.opponent||'')+'"></div></div><input type="hidden" id="slip-t'+i+'" value="'+esc(p.team||'')+'"><input type="hidden" id="slip-b'+i+'" value="'+esc(p.book||'')+'"><div class="muted">'+hint+'</div></div>';
}
function slipReaderHtml(){
 var h='<div class="card slip-reader" id="slipreader"><h2>Upload slip</h2><div class="muted">Upload a screenshot of your PrizePicks or Underdog CS2 slip. Glocky reads the picks, you can fix any misreads, then we grade each leg with the same math as the Grader.</div>';
 h+='<div class="btns slip-uprow"><label class="b slip-up"><input type="file" id="slipfile" class="slip-file" accept="image/png,image/jpeg,image/webp,image/*" aria-label="Upload image"><span class="slip-up-txt">Upload image</span></label>'+(slipUI.fileName?'<span class="slip-fname muted" id="slipfname">'+esc(slipUI.fileName)+'</span>':'<span class="slip-fname muted hide" id="slipfname"></span>')+(slipUI.picks.length||slipUI.results?'<button type="button" class="g" data-act="slipclear">Clear</button>':'')+'</div>';
 if(slipUI.step==='reading')h+='<div class="muted" style="margin-top:8px">Reading your slip…</div>';
 if(slipUI.step==='grading')h+='<div class="muted" style="margin-top:8px">Grading with our math…</div>';
 if(slipUI.error)h+='<div class="warn" style="margin-top:8px">'+esc(slipUI.error)+'</div>';
 if(slipUI.detail&&!slipUI.error)h+='<div class="muted" style="margin-top:6px">'+esc(slipUI.detail)+'</div>';
 if(slipUI.note)h+='<div class="muted" style="margin-top:6px">'+esc(slipUI.note)+'</div>';
 if(slipUI.picks.length){
  h+='<h2 style="margin-top:14px">Picks on this slip</h2><div class="muted">Edit anything that looks wrong, then grade the slip.</div>'+slipUI.picks.map(slipRow).join('');
  h+='<div class="btns"><button type="button" class="b" data-act="slipgrade"'+(slipUI.busy?' disabled':'')+'>Grade slip</button></div>';
 }
 if(slipUI.results&&slipUI.results.summary){
  h+=slipSummaryHtml(slipUI.results.summary);
  h+='<div class="slip-results">'+slipUI.results.results.map(function(r,i){
   var p=r.pick||{},g=slipClientGrade(p);
   var head='<div class="slip-leg"><div class="muted">'+esc(p.player||'Unknown')+(p.side?' · '+esc(p.side):'')+' '+(p.line!=null?p.line:'')+' · '+esc(p.stat==='hs'?'Headshots':'Kills')+' · '+esc(p.period||'Maps 1-2')+'</div>'+slipVerdictHtml(r,g||r.grade);
   if(g)return head+gradeCard(g,{start:(p&&(p.start||p.starts_at))||''})+'<div class="btns"><button type="button" class="b" data-act="slipadd" data-i="'+i+'">Add to slip</button></div></div>';
   return head+'</div>';
  }).join('')+'</div>';
 }
 return h+'</div>';
}
function slipCollect(){
 var out=[],n=slipUI.picks.length;
 for(var i=0;i<n;i++){
  var p=$('slip-p'+i);if(!p)continue;
  out.push({player:(p.value||'').trim(),team:(($('slip-t'+i)||{}).value||'').trim(),stat:(($('slip-st'+i)||{}).value)||'kills',line:parseFloat(($('slip-l'+i)||{}).value),period:(($('slip-per'+i)||{}).value)||'Maps 1-2',side:(($('slip-side'+i)||{}).value)||'',opponent:(($('slip-o'+i)||{}).value||'').trim(),book:(($('slip-b'+i)||{}).value||slipUI.book||'')});
 }
 return out;
}
function slipApplyRead(d){
 slipUI.note=d&&d.note||'';
 slipUI.book=d&&d.book||'';
 slipUI.entry=d&&d.entry!=null?d.entry:null;
 slipUI.payout=d&&d.payout!=null?d.payout:null;
 slipUI.detail=(d&&d.detail)||'';
 slipUI.picks=(d&&d.picks)||[];
 slipUI.results=null;
 slipUI.step=slipUI.picks.length?'review':'error';
 if(!slipUI.picks.length&&!slipUI.error)slipUI.error=slipErrText(d,'We couldn\'t find any CS2 kills or headshots picks on that slip.');
}
function slipErrText(d,fallback){var e=(d&&d.error)||fallback||'Something went wrong.';if(d&&d.detail)e+=' — '+d.detail;return e;}
function prepareSlipImage(file, cb){
 var typ=String(file.type||'').toLowerCase();
 var ok=typ==='image/png'||typ==='image/jpeg'||typ==='image/jpg'||typ==='image/webp'||typ==='image/heic'||typ==='image/heif'||/\.(png|jpe?g|webp|heic|heif)$/i.test(file.name||'');
 if(!ok){cb('Please upload a PNG, JPG, or WebP image of your slip.');return}
 // iPhone photos can be larger than the 5 MB Worker cap. We shrink first and only
 // fail if the compressed JPEG is still too big.
 if(file.size>20*1024*1024){cb('Please use an image under 20 MB.');return}
 var fr=new FileReader();
 fr.onerror=function(){cb('Could not read that file.')};
 fr.onload=function(){
  var src=String(fr.result||'');
  if(!src){cb('Could not read that file.');return}
  var img=new Image();
  img.onload=function(){
   try{
    var max=1600,w=img.naturalWidth||img.width||0,h=img.naturalHeight||img.height||0;
    var scale=(w>max||h>max)?(max/Math.max(w,h)):1;
    var cw=Math.max(1,Math.round(w*scale)||1),ch=Math.max(1,Math.round(h*scale)||1);
    var c=document.createElement('canvas');c.width=cw;c.height=ch;
    var ctx=c.getContext('2d');
    if(!ctx){cb(null,{dataUrl:src,mime:typ==='image/jpg'?'image/jpeg':(typ||'image/jpeg')});return}
    ctx.drawImage(img,0,0,cw,ch);
    var q=0.82,out='',mime='image/jpeg';
    function encode(qq){try{return c.toDataURL(mime,qq)}catch(e){return ''}}
    out=encode(q);
    var i=0;
    while(out&&out.length>1400000&&q>0.5&&i<5){q-=0.08;out=encode(q);i++}
    if(!out){cb(null,{dataUrl:src,mime:typ==='image/jpg'?'image/jpeg':(typ||'image/jpeg')});return}
    // ~1.4M chars of data URL is about 1 MB of JPEG, well under the 5 MB cap.
    if(out.length>6.5*1024*1024){cb('Please use an image under 5 MB.');return}
    cb(null,{dataUrl:out,mime:mime});
   }catch(e){cb(null,{dataUrl:src,mime:typ==='image/jpg'?'image/jpeg':(typ||'image/jpeg')})}
  };
  img.onerror=function(){cb(null,{dataUrl:src,mime:typ==='image/jpg'?'image/jpeg':(typ||'image/jpeg')})};
  img.src=src;
 };
 fr.readAsDataURL(file);
}
function slipReadFile(file){
 if(!file||slipUI.busy)return;
 slipUI.fileName=file.name||'image';
 slipUI.busy=true;slipUI.step='reading';slipUI.error='';slipUI.detail='';slipUI.results=null;slipUI.picks=[];render();
 prepareSlipImage(file,function(err,out){
  if(err||!out||!out.dataUrl){slipUI.busy=false;slipUI.step='error';slipUI.error=err||'Could not read that file.';render();if(/too large|5 MB|20 MB/i.test(slipUI.error))toast('Image is too large');return}
  fetch('/ai/slip/read',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({image:out.dataUrl,mime:out.mime||'image/jpeg'})})
   .then(function(r){return r.json().catch(function(){return{}}).then(function(d){return{ok:r.ok,status:r.status,d:d}})})
   .then(function(x){
     slipUI.busy=false;
     if(x.status===401){slipUI.error='Please sign in to use the slip reader.';slipUI.step='error'}
     else if(x.status===503&&x.d&&x.d.error){slipUI.error=slipErrText(x.d);slipUI.step='error'}
     else if(x.status===429&&x.d&&x.d.error){slipUI.error=slipErrText(x.d);slipUI.step='error'}
     else if(x.ok&&x.d&&x.d.picks&&x.d.picks.length){slipApplyRead(x.d);toast('Check the picks, then grade the slip')}
     else{slipUI.error=slipErrText(x.d,'We couldn\'t read that image. Try a clearer screenshot of a CS2 slip.');slipUI.step='error';if(x.d)slipApplyRead(x.d)}
     render();var el=$('slipreader');if(el)el.scrollIntoView({block:'start'})
   })
   .catch(function(){slipUI.busy=false;slipUI.step='error';slipUI.error='Could not reach Glocky. Check your connection and try again.';render()});
 });
}
function slipGradeNow(){
 if(slipUI.busy)return;
 var picks=slipCollect();
 if(!picks.length){toast('Add at least one pick');return}
 slipUI.busy=true;slipUI.step='grading';slipUI.picks=picks;render();
 fetch('/ai/slip/grade',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({picks:picks,book:slipUI.book,entry:slipUI.entry,payout:slipUI.payout})})
  .then(function(r){return r.json().catch(function(){return{}}).then(function(d){return{ok:r.ok,status:r.status,d:d}})})
  .then(function(x){
    slipUI.busy=false;
    if(x.status===401){slipUI.error='Please sign in to use the slip reader.';slipUI.step='review'}
    else if(!x.ok){slipUI.error=(x.d&&x.d.error)||'Could not grade this slip.';slipUI.step='review'}
    else{slipUI.error='';slipUI.results=x.d;slipUI.step='done';toast('Slip graded')}
    render();var el=$('slipreader');if(el)el.scrollIntoView({block:'start'})
  })
  .catch(function(){slipUI.busy=false;slipUI.step='review';slipUI.error='Could not reach Glocky. Check your connection and try again.';render()});
}

function viewGrader(){var combo=isCombo(sel.player),p=combo?{name:sel.player}:find(sel.player,sel.team);
 var per=sel.period||'Maps 1-2';if(per!=='Map 1')per='Maps 1-2';sel.period=per;
 var line=parseFloat(sel.line),g=p&&!isNaN(line)?gradeFor(sel.player,sel.team||'',sel.stat,line,sel.opp,{book:sel.book||'PrizePicks',odds:sel.odds,period:per,start:sel.start}):null,miss='';if(sel.odds!=null&&sel.oddsLine==null)sel.oddsLine=String(line);if(g&&g.missing){miss=g.missing;g=null}
 var statOpts='<option value="kills"'+(sel.stat==='kills'?' selected':'')+'>Kills '+per+'</option><option value="hs"'+(sel.stat==='hs'?' selected':'')+'>Headshots '+per+'</option>';
 var periodUI='<div><label>Period</label><select id="gper"><option value="Maps 1-2"'+(per==='Maps 1-2'?' selected':'')+'>Maps 1-2</option><option value="Map 1"'+(per==='Map 1'?' selected':'')+'>Map 1</option></select></div>';
 var h='<div class="grid c2"><div class="card"><h2>Prop grader</h2><label>Player</label><input id="gp" list="plist" value="'+esc(sel.player)+'" placeholder="Start typing a player"><div class="row"><div><label>Stat</label><select id="gs">'+statOpts+'</select></div><div><label>Line</label><input id="gl" type="number" step="0.5" value="'+esc(sel.line)+'"></div></div>'+periodUI+'<label>Opponent</label><input id="go" list="tlist" value="'+esc(sel.opp)+'" placeholder="Team name"><label>Book (sets the break-even)</label><select id="gb">'+['PrizePicks','Underdog'].map(function(x){return '<option'+((sel.book||'PrizePicks')===x?' selected':'')+'>'+x+'</option>'}).join('')+'</select><button class="b wide" data-act="grade">Grade it</button></div>';
 var unit=per==='Map 1'?'Map 1':'Maps 1-2';
 if(!sel.player)h+='<div class="card"><div class="warn">Pick a player and a line to grade.</div></div>';
 else if(!p)h+='<div class="card"><div class="warn">No player named "'+esc(sel.player)+'" in the data.</div></div>';
 else if(!g&&miss)h+='<div class="card"><div class="warn">Cannot grade this combo: no usable '+unit+' stats for '+esc(miss)+'. Every player in a combo needs stats.</div></div>';
 else if(!g)h+='<div class="card"><div class="warn">Not enough '+unit+' data for '+esc(p.name)+' yet'+(per==='Map 1'?' (needs Map 1 logs)':' (needs matches where both Map 1 and Map 2 were played)')+' or the line is empty.</div></div>';
 else h+='<div>'+gradeCard(g,{start:sel.start})+scoutCard(g)+'</div>';return h+'</div>'+slipReaderHtml()+opts()}
// ---- bar chart: real number on every bar, dashed line = the prop line, green over / red under
function chart(cs,st,line,n){var rows=cs.slice(0,n||10).filter(function(c){return c[st]!=null}).reverse();if(!rows.length)return '<div class="muted">No '+(st==='hs'?'headshot':'kill')+' data for this selection.</div>';
 var hasL=line!=null&&!isNaN(line),mx=Math.max.apply(null,rows.map(function(c){return c[st]}).concat([hasL?line:0,1]))*1.25;
 var cols=rows.map(function(c){var x=c[st],col=!hasL?'var(--green)':x>line?'var(--green)':x<line?'var(--red)':'#777';return '<div class="bc"><div class="bn">'+x+'</div><div class="bar" style="height:'+(x/mx*100)+'%;background:'+col+'"></div></div>'}).join('');
 var ds=rows.map(function(c){return '<div class="bd">'+esc(String(c.date||'').slice(5))+'</div>'}).join('');
 return '<div class="bars">'+(hasL?'<div class="ln" style="bottom:'+(line/mx*100)+'%"><span>'+line+'</span></div>':'')+cols+'</div><div class="bdates">'+ds+'</div>'}
function evLogsFor(team){var out=[];if(!team)return out;DB.forEach(function(p){if(!teq(p.team,team))return;(p.logs||[]).forEach(function(l){if(l.ev==='lan'||l.ev==='online')out.push({date:l.date,ev:l.ev})})});return out}
var TEAM_MAP_ROWS=null,TEAM_MAP_N=-1;function teamMapRows(){if(TEAM_MAP_ROWS&&TEAM_MAP_N===DB.length)return TEAM_MAP_ROWS;var rows=[];DB.forEach(function(p){(p.logs||[]).forEach(function(l){if(!l.date||!l.map||l.n==null)return;rows.push({team:p.team,date:l.date,map:l.map,n:l.n})})});TEAM_MAP_ROWS=rows;TEAM_MAP_N=DB.length;return rows}
function insightOpts(g){var p=g&&!isCombo(g.player)?find(g.player,g.team):null,evLogs=[];if(g&&g.team)evLogs=evLogs.concat(evLogsFor(g.team));if(g&&g.opp)evLogs=evLogs.concat(evLogsFor(g.opp));return{logs:p&&p.logs||null,evLogs:evLogs,teamRows:teamMapRows(),strength:STRENGTH,ranks:RANK,games:GAMES,tn:tn,start:sel.start||'',today:cday(),before:'9999',esc:esc}}
// ---- grade result dashboard: the top of every grade result (Grader tab and slip results). Display only: never changes a grade.
function pdSide(g){return g.pick==='UNDER'?'under':'over'}
function pdHit(v,g){return g.pick==='UNDER'?v<g.line:v>g.line}
function pdSeason(g){var cs=(g.cs||[]).filter(function(c){return c[g.stat]!=null});var yr=cs.length?String(cs[0].date).slice(0,4):'';return cs.filter(function(c){return String(c.date).slice(0,4)===yr})}
// Usual line: median first line of this player's last 10 earlier props (same stat, period and book) from the saved history.
function pdUsual(g){var src=HIST||PREG||[];if(!src.length||isCombo(g.player))return null;var k=norm(g.player),bk=norm(g.book),per=g.period||'Maps 1-2',today=cday(),xs=[];
 src.forEach(function(e){if(norm(e.player)!==k||normStat(e.stat)!==g.stat||(e.period||'Maps 1-2')!==per)return;if(bk&&norm(e.book)!==bk)return;if(!e.start||cday(e.start)>=today)return;var L=e.first_line!=null?+e.first_line:+e.line;if(!isNaN(L))xs.push([e.start,L])});
 if(xs.length<3)return null;xs.sort(function(a,b){return a[0]<b[0]?1:-1});var v=xs.slice(0,10).map(function(x){return x[1]}).sort(function(a,b){return a-b});return{v:v[Math.floor(v.length/2)],n:v.length}}
// Map results per series from the player's own logs (rw = rounds his team won on the map, rd = rounds played)
function pdResults(p){var R={};(p&&p.logs||[]).forEach(function(l){if(l.mid==null||l.rw==null||l.rd==null||!(l.n===1||l.n===2))return;(R[l.mid]=R[l.mid]||{})[l.n]=l.rw*2>l.rd});return R}
function pdSplits(g,p){if(!p)return null;var R=pdResults(p),m1=g.period==='Map 1',B={};var defs=m1?[['w','Won map 1'],['l','Lost map 1']]:[['ww','Won both maps'],['s','Split the maps'],['ll','Lost both maps']];
 defs.forEach(function(d){B[d[0]]={k:d[1],v:[]}});
 pdSeason(g).forEach(function(c){var r=R[c.mid];if(!r)return;var key;if(m1){if(r[1]==null)return;key=r[1]?'w':'l'}else{if(r[1]==null||r[2]==null)return;key=r[1]&&r[2]?'ww':!r[1]&&!r[2]?'ll':'s'}B[key].v.push(c[g.stat])});
 return defs.map(function(d){var v=B[d[0]].v;return{key:d[0],k:d[1],n:v.length,hit:v.filter(function(x){return pdHit(x,g)}).length,avg:v.length?mean(v):null}})}
function pdForm(p,g){if(!p)return null;var mids={},ord=[];(g.cs||[]).slice(0,10).forEach(function(c){mids[c.mid]=1});var r=[],fk=[];(p.logs||[]).forEach(function(l){if(!mids[l.mid]||!l.x)return;if(l.x.player_rating!=null)r.push(+l.x.player_rating);if(l.x.first_kills!=null)fk.push(+l.x.first_kills)});
 return{rating:r.length>=3?mean(r):null,fk:fk.length>=3?mean(fk):null,maps:Math.max(r.length,fk.length)}}
function pdTile(k,v,sub,cls){return '<div class="pd-tile"><div class="pd-k">'+k+'</div><div class="pd-v'+(cls?' '+cls:'')+'">'+v+(sub?'<small>'+sub+'</small>':'')+'</div></div>'}
function tAbbr(n){var x=String(n||'').replace(/\b(esports?|team|gaming|club|academy)\b/ig,'').replace(/[^\w\s.\-]/g,'').trim();if(!x)x=String(n||'?');if(x.length<=5)return x;var w=x.split(/[\s.\-]+/).filter(Boolean);return w.length>1?w.map(function(y){return y[0]}).join('').slice(0,4).toUpperCase():x.slice(0,4)}
function pdBarCap(g,c){var d=new Date(String(c.date).slice(0,10)+'T12:00:00Z'),ds=isNaN(d)?'':new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(d),v=c[g.stat];
 return '<b>'+esc(ds)+'</b> vs <b>'+esc(c.opp||'?')+'</b>: '+v+' '+(g.stat==='hs'?'headshots':'kills')+' · '+(v>g.line?'<span class="o">over</span>':v<g.line?'<span class="u">under</span>':'push')+' '+g.line}
function pdChart(g){var rows=(g.cs||[]).filter(function(c){return c[g.stat]!=null}).slice(0,10).reverse();if(!rows.length)return '';
 var vals=rows.map(function(c){return c[g.stat]}),mx=Math.max.apply(null,vals.concat([g.line,g.proj||0]))*1.18,avg=mean(vals),us=pdUsual(g);
 var bars=rows.map(function(c){var v=c[g.stat],cl=v>g.line?'o':v<g.line?'u':'p';return '<div class="pd-bc" data-act="pdbar" data-cap="'+esc(pdBarCap(g,c))+'" title="'+esc(c.date)+' vs '+esc(c.opp||'')+'"><b class="'+cl+'">'+v+'</b><i class="'+cl+'" style="height:'+(v/mx*100).toFixed(1)+'%"></i></div>'}).join('');
 var note='Last '+rows.length+' avg <b>'+avg.toFixed(1)+'</b>'+(us?' · line '+(g.line<us.v?'down':g.line>us.v?'up':'same as')+' '+(g.line===us.v?'usual ':'from usual ')+us.v:'');
 var d0=rows[0].date,d1=rows[rows.length-1].date,fmtd=function(s){var d=new Date(String(s).slice(0,10)+'T12:00:00Z');return isNaN(d)?'':new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(d)};
 return '<div class="pd-box pd-chart"><div class="pd-ch"><span class="pd-k">Last '+rows.length+' series</span><span class="pd-leg"><i class="dash"></i>Line '+g.line+'</span><span class="pd-leg"><i class="proj"></i>Proj '+g.proj+'</span><span class="pd-note">'+note+'</span></div>'+
  '<div class="pd-plot"><div class="pd-ln" style="bottom:'+(g.line/mx*100).toFixed(1)+'%"></div>'+(g.proj!=null?'<div class="pd-pj" style="bottom:'+(g.proj/mx*100).toFixed(1)+'%"></div>':'')+bars+'</div>'+
  '<div class="pd-xl">'+rows.map(function(c){var d=String(c.date).slice(5,10).split('-');return '<div class="pd-xc" data-act="pdbar" data-cap="'+esc(pdBarCap(g,c))+'"><span class="d">'+(d.length===2?(+d[0])+'/'+(+d[1]):'')+'</span><span class="t">'+esc(tAbbr(c.opp))+'</span></div>'}).join('')+'</div>'+
  '<div class="pd-cap">'+pdBarCap(g,rows[rows.length-1])+'</div>'+
  '<div class="pd-cf"><span>← older</span><span>'+esc(fmtd(d0))+' – '+esc(fmtd(d1))+' · tap a bar</span><span>latest →</span></div></div>'}
// ---- Grade screen: "At <tournament>" (tour.json: match -> tournament, written by match_meta.py). Display only: the
// backtest found no stable gain from using event form in the grade, but customers should see a hot/cold run at this event.
var TOUR=null,TOURB=false;
function tourLoad(){if(TOUR||TOURB)return;TOURB=true;getJSON('tour.json').then(function(d){TOUR=d||{m:{},t:{}};if(document.querySelector('.sig-card')&&!document.getElementById('imgov'))render();document.querySelectorAll('.tour-wait').forEach(function(el){var g=PDW[el.getAttribute('data-k')];if(g)el.outerHTML=pdTour(g)})}).catch(function(){TOUR={m:{},t:{}}})}
var PDW={},PDWN=0;
function tourFor(g){var st=g.start||'';if(!g.opp||!st)return null;var day=cday(st);
 var x=GAMES.filter(function(m){return cday(m.start)===day&&((sameTeam(m.team1,g.team)&&sameTeam(m.team2,g.opp))||(sameTeam(m.team1,g.opp)&&sameTeam(m.team2,g.team)))})[0];
 return x&&x.tournament_id!=null?{id:String(x.tournament_id),name:x.tournament||''}:null}
function money(v){return v>=1e6?'$'+(v/1e6).toFixed(1).replace(/\.0$/,'')+'M':v>=1000?'$'+Math.round(v/1000)+'K':'$'+v}
function pdTour(g,S){if(isCombo(g.player))return '';var tr=tourFor(g);if(!tr)return '';
 if(!TOUR){var k='t'+(++PDWN);PDW[k]=g;tourLoad();return '<div class="tour-wait" data-k="'+k+'"></div>'}
 var info=TOUR.t[tr.id]||{},name=info.n||tr.name||'this event',st=(g.start||'').slice(0,10),side=pdSide(g);
 var cs=(g.cs||[]).filter(function(c){return c[g.stat]!=null&&String(c.date).slice(0,10)<st});
 var here=cs.filter(function(c){return String(TOUR.m[String(c.mid)])===tr.id}),else_=cs.filter(function(c){return String(TOUR.m[String(c.mid)])!==tr.id}).slice(0,10);
 var meta=[info.p?money(info.p)+' prize pool':'',info.tier?'Tier '+String(info.tier).toUpperCase():''].filter(Boolean).join(' · ');
 var head='<div class="pd-k">At '+esc(name)+(meta?' <span class="muted">· '+esc(meta)+'</span>':'')+'</div>';
 if(S)S.lbl='At this event';
 if(!here.length){if(S)S.sum='First series here';return '<div class="pd-box tour">'+head+'<div class="muted">First series at this event for '+esc(g.player)+'.</div></div>'}
 var v=here.map(function(c){return c[g.stat]}),avg=mean(v),ov=v.filter(function(x){return x>g.line}).length,un=v.filter(function(x){return x<g.line}).length,usual=else_.length?mean(else_.map(function(c){return c[g.stat]})):null;
 var st_=(g.stat==='hs'?'headshots':'kills')+(g.period==='Map 1'?' on map 1':''),rel=(avg-g.line)/g.line,hot=here.length>=2&&rel>=0.08,cold=here.length>=2&&rel<=-0.08;
 var tag=hot?'<span class="tour-tag hot">🔥 Hot at this event</span>':cold?'<span class="tour-tag cold">❄ Cold at this event</span>':'';
 var agree=(hot&&g.pick!=='UNDER')||(cold&&g.pick==='UNDER'),against=(hot&&g.pick==='UNDER')||(cold&&g.pick!=='UNDER');
 var line='Averaging <b>'+avg.toFixed(1)+'</b> '+esc(st_)+' over <b>'+here.length+'</b> series here vs the <b>'+g.line+'</b> line. Over in <b>'+ov+' of '+here.length+'</b>'+(un+ov<here.length?' ('+(here.length-ov-un)+' push)':'')+'.';
 var cmp=usual!=null?'<div class="muted">Last '+else_.length+' series at other events: '+usual.toFixed(1)+' avg ('+(avg>=usual?'+':'')+(avg-usual).toFixed(1)+' here).</div>':'';
 var note=agree?'<div class="tour-note g">Backs the '+esc(g.pick)+'.</div>':against?'<div class="tour-note r">Goes against the '+esc(g.pick)+' pick: worth a second look.</div>':'';
 if(S){S.cls=hot?'hot':cold?'cold':'';S.sum=(hot?'🔥 Hot':cold?'❄ Cold':'Avg '+avg.toFixed(1))+' · '+ov+' of '+here.length+' over'+(agree?' · backs '+g.pick:against?' · against '+g.pick:'')}
 return '<div class="pd-box tour'+(hot?' hot':cold?' cold':'')+'">'+head+tag+'<div>'+line+'</div>'+cmp+note+'</div>'}
// ---- Grade screen: "Form" (in form / out of form / finding form / losing form). Display only; the projection already
// weights the last 5 and last 10 series. Compares the last 5 series with the 15 before them, and the last 3 with the 7 before.
function pdFormBox(g,p,S){if(isCombo(g.player)||g.line==null)return '';var cs=(g.cs||[]).filter(function(c){return c[g.stat]!=null});if(cs.length<8)return '';
 var v=cs.map(function(c){return +c[g.stat]}),l5=v.slice(0,5),base=v.slice(5,20),l3=v.slice(0,3),pr=v.slice(3,10);
 var a5=mean(l5),ab=mean(base),a3=mean(l3),ap=mean(pr),ov=l5.filter(function(x){return x>g.line}).length,r5=a5/ab,r3=a3/ap;
 var rt=null;if(p&&p.logs){var byMid={};p.logs.forEach(function(l){if(l.x&&l.x.player_rating!=null){(byMid[l.mid]=byMid[l.mid]||[]).push(+l.x.player_rating)}});
  var rs=cs.map(function(c){return byMid[c.mid]?mean(byMid[c.mid]):null}),rA=rs.slice(0,5).filter(function(x){return x!=null}),rB=rs.slice(5,20).filter(function(x){return x!=null});if(rA.length>=3&&rB.length>=3)rt=[mean(rA),mean(rB)]}
 var k,tag,cls;
 if(r5>=1.08&&ov>=3){k='up';tag='🔥 In form';cls='hot'}else if(r5<=0.92&&ov<=2){k='down';tag='❄ Out of form';cls='cold'}
 else if(r3<=0.9){k='down';tag='📉 Losing form';cls='cold'}else if(r3>=1.1){k='up';tag='📈 Finding form';cls='hot'}else{k='';tag='Steady';cls=''}
 var nm=g.stat==='hs'?'headshots':'kills',f1=function(x){return x.toFixed(1)},pct=function(x){var d=Math.round((x-1)*100);return (d>0?'+':'')+d+'%'};
if(S){S.lbl='Form';S.cls=cls;S.sum=tag+(k?((k==='up')===(g.pick!=='UNDER')?' · backs '+g.pick:' · against '+g.pick):'')}
 var note=k?((k==='up')===(g.pick!=='UNDER')?'<div class="tour-note g">Backs the '+esc(g.pick)+'.</div>':'<div class="tour-note r">Goes against the '+esc(g.pick)+' pick: worth a second look.</div>'):'';
 return '<div class="pd-box tour'+(cls?' '+cls:'')+'"><div class="pd-k">Form · '+esc(nm)+' <span class="muted">· Maps 1-2 series</span></div><span class="tour-tag'+(cls?' '+cls:'')+'">'+tag+'</span>'+
  '<div>Last 5: <b>'+f1(a5)+'</b> avg vs <b>'+f1(ab)+'</b> in the '+base.length+' before ('+pct(r5)+'). Over '+g.line+' in <b>'+ov+' of 5</b>.</div>'+
  '<div>Last 3: <b>'+f1(a3)+'</b> vs <b>'+f1(ap)+'</b> in the '+pr.length+' before ('+pct(r3)+').'+(rt?' Rating '+rt[0].toFixed(2)+' vs '+rt[1].toFixed(2)+'.':'')+'</div>'+note+'</div>'}
// ---- Grade screen: "Line trend" (line_bands.json, written hourly by line_bands.py). Display only: leaning the grade on
// these trends automatically lost in a walk-forward test, because ranges flip week to week. Customers see the trend.
var LBAND=null,LBANDB=false,LBW={},LBWN=0;
function lbandLoad(){if(LBAND||LBANDB)return;LBANDB=true;getJSON('line_bands.json').then(function(d){LBAND=d||{bands:{}};if(document.querySelector('.sig-card')&&!document.getElementById('imgov'))render();document.querySelectorAll('.lb-wait').forEach(function(el){var g=LBW[el.getAttribute('data-k')];if(g)el.outerHTML=pdTrend(g)})}).catch(function(){LBAND={bands:{}}})}
// ---- Line movement (line_moves.json from the lines job: opening line -> current line for props not started yet)
var MOVES=null,MOVESB=false;function movesLoad(){if(MOVESB)return;MOVESB=true;getJSON('line_moves.json').then(function(d){MOVESB=false;var ch=!MOVES||!d||d.updated!==MOVES.updated;MOVES=d||{moves:{},stats:{}};if(ch&&DB.length&&!document.getElementById('imgov'))render()}).catch(function(){MOVESB=false})}
function moveFor(book,player,stat,period){if(!MOVES||!MOVES.moves||!book||!player)return null;var st=/head|^hs$/i.test(String(stat||''))?'hs':'kills';return MOVES.moves[[book,player,st,period||'Maps 1-2'].map(function(x){return String(x||'').trim().toLowerCase()}).join('|')]||null}
function mvTag(m){if(!m)return '';var up=+m.line>+m.open;return '<span class="ln-mv '+(up?'up':'dn')+'" title="Line moved from '+esc(m.open)+' to '+esc(m.line)+'">'+(up?'▲':'▼')+' from '+esc(m.open)+'</span>'}
function pdMove(g,S){if(isCombo(g.player))return '';var bk=(sel&&sel.player===g.player&&sel.book)||g.book||'';var m=moveFor(bk,g.player,g.stat,g.period);if(!m)return '';
 var up=+m.line>+m.open,d=Math.abs(+m.line-+m.open);if(S){S.lbl='Line movement';S.sum=(up?'▲ ':'▼ ')+m.open+' → '+m.line+' on '+bk}
 return '<div class="pd-box mv-box"><div class="pd-k">Line movement</div><div><span class="ln-mv '+(up?'up':'dn')+'">'+(up?'▲ Up':'▼ Down')+' '+d+'</span> <b>'+esc(m.open)+' → '+esc(m.line)+'</b> <span class="muted">on '+esc(bk)+(m.at?' · opened '+esc(fmt(m.at)):'')+'</span></div>'+(g.pick?'<div>Our grade is on the current line: <b>'+esc(g.pick)+' '+esc(m.line)+'</b>.</div>':'')+'</div>'}
function pdTrend(g,S){if(isCombo(g.player)||g.period==='Map 1'||g.line==null)return '';if(!LBAND){var k='b'+(++LBWN);LBW[k]=g;lbandLoad();return '<div class="lb-wait" data-k="'+k+'"></div>'}
 var st=g.stat==='hs'?'hs':'kills',B=(LBAND.bands||{})[st]||[],b=B.filter(function(x){return x.lo<=g.line&&g.line<x.hi})[0];if(!b||b.n21<40)return '';
 var rng=b.lo===0?(b.hi-0.5)+' and below':b.hi>=99?(b.lo+0.5)+'+':(b.lo+0.5)+'–'+(b.hi-0.5),nm=(st==='hs'?'Headshot':'Kill')+' lines '+rng;
 var u21=b.u21/b.n21,u7=b.n7?b.u7/b.n7:null,pc=function(x){return Math.round(x*100)+'%'};
 var dir=u21>=0.55&&(u7==null||u7>=0.52)?'UNDER':u21<=0.45&&(u7==null||u7<=0.48)?'OVER':'';
 var lean=function(u){return u>=0.5?pc(u)+' went under':pc(1-u)+' went over'};
 var tag=dir==='UNDER'?'<span class="tour-tag cold">📉 Under trend</span>':dir==='OVER'?'<span class="tour-tag hot">📈 Over trend</span>':'<span class="tour-tag">No clear trend</span>';
if(S){S.lbl='Line trend';S.cls=dir==='UNDER'?'cold':dir==='OVER'?'hot':'';S.sum=(dir==='UNDER'?'📉 Under trend':dir==='OVER'?'📈 Over trend':'No clear trend')+(dir?(dir===g.pick?' · backs '+g.pick:' · against '+g.pick):'')}
 var note=dir?(dir===g.pick?'<div class="tour-note g">Backs the '+esc(g.pick)+'.</div>':'<div class="tour-note r">Goes against the '+esc(g.pick)+' pick: worth a second look.</div>'):'';
 return '<div class="pd-box tour'+(dir==='UNDER'?' cold':dir==='OVER'?' hot':'')+'"><div class="pd-k">Line trend · '+esc(nm)+' <span class="muted">· Maps 1-2</span></div>'+tag+
  '<div>Last 3 weeks: <b>'+lean(u21)+'</b> ('+b.n21+' props).'+(u7!=null&&b.n7>=20?' Last 7 days: <b>'+lean(u7)+'</b> ('+b.n7+').':'')+'</div>'+note+(st==='kills'&&g.line>=31?'<div class="muted">The grader already lowers its projection on 31+ kill lines.</div>':'')+'</div>'}
// ---- Grade screen: one compact "Signals" card. Each row is a one-line read; tap it for the full box.
function pdPool(g,S){if(isCombo(g.player)||!window.GPInsights)return '';var ins;try{ins=g._insights||(g._insights=GPInsights.build(g,insightOpts(g)))}catch(e){return ''}
 var P=ins&&ins.pool;if(!P||!P.maps||!P.maps.length)return '';var side=g.pick==='UNDER'?'UNDER':'OVER',d=P.wavg-g.line,fav=side==='OVER'?d>0:d<0;
 S.lbl='Map pool';S.cls=Math.abs(d)<0.05*g.line?'':fav?'hot':'cold';
 S.sum=P.maps.slice(0,3).map(function(m){return esc(m.map)+' '+m.pct+'%'}).join(' · ')+' · avg '+P.wavg.toFixed(1)+' ('+(d>=0?'+':'')+d.toFixed(1)+')';
 var rows=P.maps.map(function(m){var md=m.avg-g.line;return '<tr><td>'+esc(m.map)+'</td><td class="num">'+m.pct+'%</td><td class="num"><b>'+m.avg.toFixed(1)+'</b> <span class="'+(md>=0?'up':'dn')+'">'+(md>=0?'+':'')+md.toFixed(1)+'</span></td><td class="num">'+m.over+'/'+m.n+'</td></tr>'}).join('');
 return '<div class="pd-box"><table class="pool-t"><tr><th>Likely map</th><th class="num">Chance</th><th class="num">His avg</th><th class="num">Over</th></tr>'+rows+'</table><div class="muted">Chances from both teams\' recent picks and bans. His average on each map, scaled to '+(g.period==='Map 1'?'one map':'two maps')+', vs the '+g.line+' line. Shown for context: the grade doesn\'t use map averages (they didn\'t help in testing).</div></div>'}
function pdSignals(g,p,start){if(isCombo(g.player))return '';
 var defs=[function(S){return pdMove(g,S)},function(S){return pdFormBox(g,p,S)},function(S){return pdTrend(g,S)},function(S){return pdPool(g,S)},function(S){return pdTour(Object.assign({start:start},g),S)}];
 var rows=defs.map(function(f){var S={};var body='';try{body=f(S)}catch(e){body=''}if(!body||!S.sum||/-wait"/.test(body))return '';
  return '<details class="sig-row'+(S.cls?' '+S.cls:'')+'"><summary><span class="sig-l">'+esc(S.lbl)+'</span><span class="sig-s">'+S.sum+'</span><i class="sig-c" aria-hidden="true">▸</i></summary><div class="sig-b">'+body+'</div></details>'}).join('');
 if(!LBAND)lbandLoad();if(!TOUR&&tourFor(g))tourLoad();
 return rows?'<div class="pd-box sig-card"><div class="pd-k">Signals <span class="muted">· tap a row for details</span></div>'+rows+'</div>':''}
function pdDash(g,o){o=o||{};var combo=isCombo(g.player),p=combo?null:find(g.player,g.team),side=pdSide(g),up=g.pick!=='UNDER',start=o.start||'';
 var gc=gclass(g.grade),gcol=gc===''?'g':gc===' mid'?'a':'r',season=pdSeason(g),h=g.hits||{},h2=h.h2h||[0,0],h2x=up?h2[0]:h2[1]-h2[0];
 var winp=g.opp?eloWinp(g.team,g.opp,start):null,sp=combo?null:pdSplits(g,p),fm=combo?null:pdForm(p,g),us=pdUsual(g);
 var role=roleFor(g),photo=!combo&&window.GPCards&&GPCards.photoSrc?GPCards.photoSrc(g.player):null,logo=window.GPCards?GPCards.logoUrl(g.team):null,when=start?dayLabel(cday(start))+' '+ftime(start)+' CT':'';
 var top='<div class="pd-top"><div class="pd-who"><div class="pd-name">'+esc(g.player)+'</div><div class="pd-sub">'+esc(g.team)+(g.opp?' <span>vs</span> '+esc(g.opp):'')+(when?' · '+esc(when):'')+'</div>'+
  '<div class="pd-pick '+(up?'o':'u')+'">'+(up?'▲ OVER':'▼ UNDER')+'</div>'+(role?'<span class="pd-role">'+esc(role)+'</span>':'')+'<div class="pd-flags">'+baitBadge(g)+blowBadge(g,{start:start})+warnIcon(g,{start:start})+(g.lan?' <span class="pill lan">LAN data</span>':'')+'</div></div>'+
  '<div class="pd-lineb"><div class="pd-line">'+g.line+'</div><div class="pd-stat">'+esc(sname(g.stat,g.period)).replace(' ',' · ').toUpperCase()+'</div></div></div>';
 var board='<div class="pd-mid"><div class="pd-bk"><div class="pd-bkc">'+(photo?'<img src="'+esc(photo)+'" alt="">':logo?'<img class="lg" src="'+esc(logo)+'" alt="" crossorigin="anonymous" onerror="this.remove()">':'<div class="pd-ini">'+esc(String(g.player).slice(0,2).toUpperCase())+'</div>')+
  '<div class="pd-bkt">'+esc(g.team)+'</div><b>'+esc(g.player)+'</b><div class="pd-bkt">'+(g.opp?'vs '+esc(g.opp)+' · ':'')+esc(g.period||'Maps 1-2')+(when?' · '+esc(when):'')+'</div><div class="pd-bkl">'+g.line+' <span>'+esc(sname(g.stat,g.period))+'</span></div>'+
  '<div class="pd-ml"><span'+(up?'':' class="on u"')+'>↓ Less</span><span'+(up?' class="on"':'')+'>↑ More</span></div></div><div class="pd-bkn">On the board<br><b>'+esc(g.book||'PrizePicks')+'</b></div></div>'+
  '<div class="pd-gr '+gcol+'"><div class="pd-letter">'+esc(g.grade)+'</div><div class="pd-gl">'+esc(GLABEL[g.grade]||'')+'</div><div class="pd-gp">'+esc(g.pick)+' '+pc1(g.pPick)+'</div></div></div>';
 var likely=sp&&winp!=null?sp.filter(function(r){return r.key===(winp>=0.5?(g.period==='Map 1'?'w':'ww'):(g.period==='Map 1'?'l':'ll'))})[0]:null;
 var tiles='<div class="pd-tiles">'+pdTile('Glocky projection',g.proj,(g.edge>=0?'+':'')+g.edge+' vs line','c')+pdTile('Season',season.length?season.filter(function(c){return pdHit(c[g.stat],g)}).length+'/'+season.length:'–',season.length?side:'',season.length?(season.filter(function(c){return pdHit(c[g.stat],g)}).length/season.length>0.5?'g':'r'):'')+
  (function(){var hs=g.opp?season.filter(function(c){return teq(c.opp,g.opp)}):[],x=hs.filter(function(c){return pdHit(c[g.stat],g)}).length,n=hs.length;return pdTile('H2H',n?x+'/'+n:'–',n?side:g.opp?'no games':'no opponent',n?(x/n>0.5?'g':x/n<0.5?'r':''):'')})()+
  pdTile(esc(g.team||'Team')+' win',winp!=null?Math.round(winp*100)+'%':'–',winp!=null?'':!g.team?'no team':'no opponent',winp!=null?(winp>=0.5?'g':'r'):'')+
  (likely?pdTile(esc(likely.k),likely.n?likely.hit+'/'+likely.n:'–',likely.n?side:'',likely.n?(likely.hit/likely.n>0.5?'g':'r'):''):pdTile('Last 10',(function(){var l=season.slice(0,10);return l.length?l.filter(function(c){return pdHit(c[g.stat],g)}).length+'/'+l.length:'–'})(),side,''))+
  pdTile(esc(g.book||'PrizePicks')+' break-even',pc1(g.be),'','')+'</div>';
 var sAvg=season.length?mean(season.map(function(c){return c[g.stat]})):null,hh=g.opp?season.filter(function(c){return teq(c.opp,g.opp)}):[],hAvg=hh.length?mean(hh.map(function(c){return c[g.stat]})):null,diff=g.proj-g.line;
 var row=function(k,v,s,cl){return '<tr><td>'+k+'</td><td class="'+(cl||'')+'">'+v+'</td><td>'+s+'</td></tr>'};
 var t1='<div class="pd-box"><div class="pd-k">The line</div><table class="pd-t">'+row(esc(g.book||'PrizePicks'),g.line,us?'usual '+us.v:'')+row('Glocky projection',g.proj,Math.abs(diff).toFixed(1)+' '+(diff>=0?'over':'under'),diff>=0?'g':'r')+
  (g.opp?row('H2H vs '+esc(g.opp),hAvg!=null?hAvg.toFixed(1):'–',hh.length?'avg · '+hh.filter(function(c){return pdHit(c[g.stat],g)}).length+'/'+hh.length+' '+side:'no games',hAvg==null?'':pdHit(hAvg,g)?'g':'r'):'')+
  row('Season',sAvg!=null?sAvg.toFixed(1):'–',season.length?'avg · '+season.filter(function(c){return pdHit(c[g.stat],g)}).length+'/'+season.length+' '+side:'',sAvg==null?'':pdHit(sAvg,g)?'g':'r')+'</table></div>';
 var t2='';if(sp){t2='<div class="pd-box"><div class="pd-k">By match result'+(winp!=null?' · '+esc(g.team)+' '+Math.round(winp*100)+'% to win':'')+'</div><table class="pd-t">'+sp.map(function(r){return row(esc(r.k),r.n?r.hit+' of '+r.n+' '+side:'–',r.avg!=null?'avg '+r.avg.toFixed(1):'',r.n?(r.hit/r.n>0.5?'g':'r'):'')}).join('')+
  (fm&&fm.rating!=null?row('Rating (0–10), last 10',fm.rating.toFixed(2),fm.maps+' maps',''):'')+(fm&&fm.fk!=null?row('Opening kills / map',fm.fk.toFixed(1),'last 10',''):'')+(role?row('Role',esc(role),'',''):'')+'</table></div>'}
 return '<div class="pd">'+top+board+tiles+pdChart(g)+pdSignals(g,p,start)+fold('pdmore','More numbers','line, projection, by match result','<div class="pd-two">'+t1+t2+'</div>')+(g.opp&&!isCombo(g.player)?fold('matchup','Matchup vs '+esc(g.opp),'other players · defense',pdOpp(Object.assign({start:start},g))+pdDef(g),false):'')+(g.reasons&&g.reasons.length?'<div class="warn">⚑ '+esc(g.reasons.join('; '))+'</div>':'')+blowPropLine(g,{start:start})+'</div>'}
// ---- Grade screen: "Other players vs <opponent>" (opp_lines.json, written by fetch_lines.py: settled lines + results, no grades)
// and "Defense rankings" (players.json logs). Display only: the backtest (3,936 picks) found other players' over/under vs an
// opponent does not predict the next pick, so neither panel feeds the grade.
var OPPL=null,OPPW={},OPPWN=0,OPPF={role:0,win:0},DEFC=null,DEFN=-1;
function oppLinesLoad(){getJSON('opp_lines.json').then(function(d){OPPL=d||{rows:[]};oppFill()}).catch(function(){OPPL={rows:[]};oppFill()})}
function oppFill(){document.querySelectorAll('.opl-wait').forEach(function(el){var g=OPPW[el.getAttribute('data-k')];if(g)el.outerHTML=pdOpp(g)})}
function pdMapRes(player,team,opp,day){var p=find(player,team);if(!p||!p.logs)return '';var t0=new Date(day+'T12:00:00Z').getTime();
 var ls=p.logs.filter(function(l){return teq(l.opp,opp)&&l.rw!=null&&l.rd&&Math.abs(new Date(String(l.date).slice(0,10)+'T12:00:00Z').getTime()-t0)<=1.5*864e5&&(l.n===1||l.n===2)}).sort(function(a,b){return a.n-b.n});
 return ls.map(function(l){var w=l.rw*2>l.rd;return '<span class="opl-m '+(w?'w':'l')+'">'+(w?'W':'L')+' '+l.rw+'-'+(l.rd-l.rw)+'</span>'}).join('')}
function pdOpp(g){if(!g||!g.opp||isCombo(g.player))return '';
 if(!OPPL){var k='o'+(++OPPWN);OPPW[k]=g;return '<div class="opl-wait" data-k="'+k+'"></div>'}
 var st=g.stat==='hs'?'h':'k',per=g.period==='Map 1'?'1':'2',me=rkey(g.player),myRole=roleFor(g),myR=myRole?myRole.split('/')[0].trim():null;
 var mw=g.team?eloWinp(g.team,g.opp,g.start||''):null;
 var all=(OPPL.rows||[]).filter(function(r){return r[4]===st&&r[5]===per&&teq(r[3],g.opp)&&rkey(r[1])!==me&&r[6]>0});
 if(!all.length)return '';
 var rs=all.filter(function(r){if(OPPF.role&&myR){var ro=roleFor({player:r[1],team:r[2]});if(!ro||ro.split('/')[0].trim()!==myR)return false}
  if(OPPF.win&&mw!=null){if(r[8]==null||Math.abs(r[8]-mw)>0.12)return false}return true});
 var k='o'+(++OPPWN);OPPW[k]=g;
 var chip=function(f,on,lab,dis){return '<button type="button" class="fchip'+(on?' on':'')+'" data-act="oplf" data-f="'+f+'" data-k="'+k+'"'+(dis?' disabled':'')+'>'+lab+'</button>'};
 var h='<div class="pd-box opl" data-k="'+k+'"><div class="pd-ch"><span class="pd-k">Other players vs '+esc(g.opp)+'</span><span class="pd-note">last '+(OPPL.days||120)+' days · '+(st==='h'?'headshots':'kills')+' · '+(per==='1'?'Map 1':'Maps 1-2')+'</span></div>'+
  '<div class="fchips opl-f">'+chip('role',!OPPF.role,'Any role')+chip('role',OPPF.role,myR?'Same role ('+esc(myR)+')':'Same role',!myR)+chip('win',!OPPF.win,'Any win %')+chip('win',OPPF.win,mw!=null?'Similar win % ('+Math.round(mw*100)+'%)':'Similar win %',mw==null)+'</div>';
 if(!rs.length)return h+'<div class="muted">No settled lines vs '+esc(g.opp)+' with these filters.</div></div>';
 var ov=rs.filter(function(r){return r[7]>r[6]}).length,pu=rs.filter(function(r){return r[7]===r[6]}).length,dif=rs.map(function(r){return r[7]-r[6]}),pct=rs.map(function(r){return (r[7]-r[6])/r[6]});
 var ad=mean(dif),ap=mean(pct),today=cday();
 h+='<div class="opl-sum"><div class="opl-s"><b class="'+(ov*2>rs.length?'g':ov*2<rs.length-pu?'r':'')+'">'+ov+' of '+rs.length+'</b><span>went over their line'+(pu?' · '+pu+' push':'')+'</span></div><div class="opl-s"><b class="'+(ad>0?'g':ad<0?'r':'')+'">'+(ad>0?'+':'')+ad.toFixed(1)+'</b><span>avg vs line ('+(ap>0?'+':'')+Math.round(ap*100)+'%)</span></div></div>';
 h+='<div class="opl-strip"><i class="z"></i>'+pct.map(function(x){var c=Math.max(-0.8,Math.min(0.8,x));return '<i class="d '+(x>0?'o':x<0?'u':'p')+'" style="left:'+(50+c/0.8*50).toFixed(1)+'%"></i>'}).join('')+'<span class="l">-80%</span><span class="m">line</span><span class="r">+80%</span></div>';
 h+='<div class="opl-rows">'+rs.slice(0,12).map(function(r){var d=r[7]-r[6],p=d/r[6],ago=Math.round((new Date(today+'T12:00:00Z')-new Date(r[0]+'T12:00:00Z'))/864e5),w=Math.min(50,Math.abs(p)/0.8*50);
  return '<div class="opl-r"><div class="opl-n"><b>'+esc(r[1])+'</b><span>'+esc(r[2])+' · '+(ago<=0?'today':ago+'d ago')+(r[8]!=null?' · '+Math.round(r[8]*100)+'% win':'')+'</span><span class="opl-ms">'+pdMapRes(r[1],r[2],r[3],r[0])+'</span></div>'+
  '<div class="opl-v"><b class="'+(d>0?'g':d<0?'r':'')+'">'+r[7]+' <small>vs '+r[6]+'</small></b><div class="opl-bar"><i class="z"></i><i class="b '+(d>0?'o':'u')+'" style="'+(d>=0?'left:50%':'right:50%')+';width:'+w.toFixed(1)+'%"></i></div></div></div>'}).join('')+'</div>';
 if(rs.length>12)h+='<div class="muted">Latest 12 of '+rs.length+' shown.</div>';
 return h+'<div class="muted">Each player vs their own line against '+esc(g.opp)+'. For context only: in our backtest this does not predict the next prop, so it is not part of the grade.</div></div>'}
function defTable(){if(DEFC&&DEFN===DB.length)return DEFC;var lo=addDays(cday(),-120),pl={},T={};
 DB.forEach(function(p){var ls=(p.logs||[]).filter(function(l){return String(l.date).slice(0,10)>=lo&&l.rd&&l.kills!=null&&l.opp});if(ls.length<8)return;
  var s={k:0,h:0,d:0,a:0,n:0};ls.forEach(function(l){s.k+=+l.kills;s.h+=+(l.hs||0);s.d+=+(l.d||0);s.a+=+(l.a||0);s.n++});
  ls.forEach(function(l){var t=tn(l.opp);if(!t)return;var x=T[t]=T[t]||{name:l.opp,maps:{},o:{k:0,h:0,d:0,a:0},e:{k:0,h:0,d:0,a:0},n:0};x.maps[l.mid+'-'+l.n]=1;x.n++;
   x.o.k+=+l.kills;x.o.h+=+(l.hs||0);x.o.d+=+(l.d||0);x.o.a+=+(l.a||0);x.e.k+=s.k/s.n;x.e.h+=s.h/s.n;x.e.d+=s.d/s.n;x.e.a+=s.a/s.n})});
 var teams=Object.keys(T).filter(function(t){return Object.keys(T[t].maps).length>=10}),R={};
 ['k','h','d','a'].forEach(function(s){var arr=teams.map(function(t){var x=T[t];return [t,x.e[s]?x.o[s]/x.e[s]:1]});arr.sort(function(a,b){return s==='d'?b[1]-a[1]:a[1]-b[1]});arr.forEach(function(a,i){(R[a[0]]=R[a[0]]||{})[s]=i+1})});
 DEFC={T:T,R:R,n:teams.length};DEFN=DB.length;return DEFC}
function pdDef(g){if(!g||!g.opp||!DB.length)return '';var D=defTable(),t=tn(g.opp),x=D.T[t];if(!x||!D.R[t])return '';var nm=Object.keys(x.maps).length;
 var lab=function(s,r){var tough=s==='d'?r>=1.03:r<=0.97,soft=s==='d'?r<=0.97:r>=1.03;return tough?['TOUGH','r']:soft?['SOFT','g']:['NEUTRAL','']};
 var names={k:'Kills',h:'Headshots',d:'Deaths',a:'Assists'},ord=g.stat==='hs'?['h','k','d','a']:['k','h','d','a'];
 var ord1=function(n){var s=['th','st','nd','rd'],v=n%100;return n+(s[(v-20)%10]||s[v]||s[0])};
 return '<div class="pd-box def"><div class="pd-ch"><span class="pd-k">Defense rankings · '+esc(g.opp)+'</span><span class="pd-note">last 120 days · '+nm+' maps · per player per map</span></div><div class="def-g">'+
  ord.map(function(s){var o=x.o[s]/x.n,e=x.e[s]/x.n,r=e?x.o[s]/x.e[s]:1,L=lab(s,r),w=Math.min(50,Math.abs(r-1)/0.15*50);
   return '<div class="def-c'+(s===(g.stat==='hs'?'h':'k')?' on':'')+'"><div class="def-t"><span>'+names[s]+'</span><b class="def-l '+L[1]+'">'+L[0]+'</b></div><div class="def-v"><b>'+o.toFixed(1)+'</b> <small>vs '+e.toFixed(1)+' avg</small></div>'+
   '<div class="opl-bar"><i class="z"></i><i class="b '+(r>=1?'o':'u')+'" style="'+(r>=1?'left:50%':'right:50%')+';width:'+w.toFixed(1)+'%"></i></div><div class="def-r">'+ord1(D.R[t][s])+' of '+D.n+' · '+(r>=1?'+':'')+Math.round((r-1)*100)+'% vs their usual</div></div>'}).join('')+
  '</div><div class="muted">What players average against '+esc(g.opp)+' compared with their own average over the same 120 days. Rank 1 = toughest (fewest kills, headshots and assists allowed; most deaths caused). '+(g.stat==='hs'?'Headshot defense is shown for context; the grade no longer uses it (it did not help in December).':'Kills defense feeds the grade for tiered events.')+'</div></div>'}
function gradeCard(g,o){o=o||{};var tab=sel.gtab||'insights';
 var head=pdDash(g,o);
 var tabs='<div class="gtabs" role="tablist">'+[['insights','Insights'],['grade','Breakdown'],['card','Card']].map(function(t){return '<button type="button" class="g'+(tab===t[0]?' on':'')+'" role="tab" aria-selected="'+(tab===t[0]?'true':'false')+'" data-act="gtab" data-tab="'+t[0]+'">'+t[1]+'</button>'}).join('')+'</div>';
 var ins=window.GPInsights?GPInsights.html(g,Object.assign(insightOpts(g),{skipPool:true})):'';
 var gradeView='<div class="stats"><div class="st"><b>'+g.over+'/'+g.of+'</b><span>Over, this season</span></div></div>'+
 (g.hits?'<h2 style="margin-top:12px">Hit rate vs '+g.line+'</h2>'+hitBoxes(g.hits)+'<div class="muted">Series ('+(g.period==='Map 1'?'Map 1':'Maps 1-2')+') that went over this exact line: the last 5 / 10 / 15 / 20, vs '+esc(g.opp||'this opponent')+' this season, and the full season. Display only: the letter comes from the edge versus the book\'s break-even, not from these hit rates. '+(GPModel.PARAMS.w_hr>0?'Blended into the chance at weight '+GPModel.PARAMS.w_hr+'.':'Shown for reference only: the backtest found it does not improve the grade, so it is not used in it.')+'</div>':'')+
 '<h2 style="margin-top:12px">Last 20 '+(g.stat==='hs'?'headshots':'kills')+' ('+(g.period==='Map 1'?'Map 1':'Maps 1-2')+')</h2>'+chart(g.cs,g.stat,g.line,20)+'<div class="muted">Oldest to newest, with the date under each bar. The grade uses every series this season ('+g.of+'); the chart shows the latest 20. Dashed line = '+g.line+'. Green = over, red = under.</div>'+
 '<h2 style="margin-top:12px">Breakdown</h2><div class="scroll"><table class="comp-table"><tr><th>Part</th><th>Value</th><th>Series used</th></tr>'+g.comp.map(function(c){return '<tr><td>'+esc(c.k)+'</td><td class="comp-val">'+(c.txt!=null?esc(c.txt):c.v==null?'no data':c.v.toFixed(c.f==null?1:c.f)+(c.u||''))+'</td><td>'+(c.n==null?'':c.n)+'</td></tr>'}).join('')+'</table></div>'+
 '<div class="muted" style="margin-top:6px">'+esc(g.adj)+'. '+GRADE_LEGEND+' Role is shown for context and is not a grade input; map veto is not in the data.</div>'+
 '<h2 style="margin-top:12px">Last 10 ('+(g.period==='Map 1'?'Map 1':'Maps 1-2')+')</h2><div class="scroll"><table><tr><th>Date</th><th>Opp</th><th>Maps</th><th>'+(g.stat==='hs'?'HS':'Kills')+'</th></tr>'+g.cs.slice(0,10).map(function(c){return '<tr><td>'+esc(c.date)+'</td><td>'+esc(c.opp)+'</td><td>'+esc(c.maps)+'</td><td>'+(c[g.stat]==null?'':c[g.stat])+'</td></tr>'}).join('')+'</table></div>';
 var btns='<div class="btns"><button class="b" data-act="gadd">Add to slip</button><button class="g" data-act="gimg">Download image</button><button class="g" data-act="gshare">Share</button></div>';
 var card='<div class="gview'+(tab==='card'?'':' hide')+'" data-gview="card" role="tabpanel">'+(window.GPCards?GPCards.html(g):'')+'<div class="muted" style="text-align:center">This card is what Download image and Share send.</div></div>';
 return '<div class="card gresult">'+head+btns+tabs+'<div class="gview'+(tab==='insights'?'':' hide')+'" data-gview="insights" role="tabpanel">'+(ins||'<div class="muted">No insights for this grade.</div>')+'</div><div class="gview'+(tab==='grade'?'':' hide')+'" data-gview="grade" role="tabpanel">'+gradeView+'</div>'+card+'</div>'}
// ---- auto slips: strong overs and strong unders, mixed
var svar='var',excl={},sbook=(function(){try{return localStorage.getItem('gp_sbook')||'all'}catch(e){return 'all'}})();
// which book a line or slip leg is from: pp = PrizePicks, ud = Underdog
function bookKey(o){var b=String((o&&o.book)||'').toLowerCase();return b.indexOf('prize')>-1?'pp':b.indexOf('underdog')>-1?'ud':'other'}
var BOOKN={pp:'PrizePicks',ud:'Underdog'};
function shuf(arr){if(svar!=='var')return arr;var t=arr.slice(0,10),r=arr.slice(10);for(var i=t.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1)),x=t[i];t[i]=t[j];t[j]=x}return t.concat(r)}
function buildSlip(n,mode){
 var best={};allLines().forEach(function(l){if(!l.g||!l.line||isCombo(l.player))return;if(sbook!=='all'&&bookKey(l)!==sbook)return;var k=norm(l.player),e=l.g.edgePP;if(!best[k]||e>best[k].e)best[k]={l:l,e:e}});
 var all=Object.keys(best).map(function(k){var l=best[k].l;return{l:l,pct:(l.g.pick==='OVER'?1:-1)*(100+l.g.edgePP)/100,e:l.g.edgePP}}),skipNote='';
 var fresh=all.filter(function(x){return !excl[norm(x.l.player)]});if(Object.keys(excl).length){if(fresh.length>=n)all=fresh;else skipNote=' Not enough new players left, so skipped ones were allowed back.'}
 var ov=all.filter(function(x){return isPlay(x.l.g)&&x.l.g.pick==='OVER'}).sort(function(a,b){return b.pct-a.pct});
 var un=all.filter(function(x){return isPlay(x.l.g)&&x.l.g.pick==='UNDER'}).sort(function(a,b){return a.pct-b.pct});
 var upFirst=un.length&&(!ov.length||Math.abs(un[0].pct)>ov[0].pct);ov=shuf(ov);un=shuf(un);
 var used={},out=[];
 function take(arr,cnt){var t=0;for(var i=0;i<arr.length&&t<cnt;i++){var k=norm(arr[i].l.player);if(used[k])continue;used[k]=1;out.push(arr[i]);t++}return t}
 var both=shuf(ov.concat(un).sort(function(a,b){return Math.abs(b.pct)-Math.abs(a.pct)}));
 if(mode==='safe'){take(both,n)}
 else if(mode==='deg'){ // biggest edges overall, but force at least one of each side when both exist
  if(ov.length&&un.length){var bo=ov[0],bu=un[0];used[norm(bo.l.player)]=1;used[norm(bu.l.player)]=1;out.push(bo,bu)}
  take(both,n-out.length)}
 else{ // balanced: 2 of the side with the bigger top edge + the rest from the other (3 legs), or 2 and 2 (4 legs)
  var a1=ov,a2=un,n1=Math.ceil(n/2),n2=n-n1;
  if(upFirst){a1=un;a2=ov}
  take(a1,n1);take(a2,n2)}
 var short=n-out.length;
 if(short>0)take(both,short);
 if(out.length<n){ // still short: use the best remaining graded lines, any grade
  take(all.slice().sort(function(a,b){return Math.abs(b.pct)-Math.abs(a.pct)}),n-out.length)}
 var res=out.map(function(x){var g=x.l.g||{};return{player:x.l.player,team:x.l.team||g.team||'',opp:x.l.opp||x.l.opponent||g.opp||'',stat:x.l.stat,line:x.l.line,pick:g.pick,grade:g.grade,book:x.l.book||g.book||''}});
 var no=res.filter(function(x){return x.pick==='OVER'}).length,nu=res.length-no,weak=out.filter(function(x){return !isPlay(x.l.g)}).length;
 var msg='Built '+res.length+'-leg '+(sbook!=='all'?BOOKN[sbook]+' ':'')+'slip: '+no+' Over'+(no===1?'':'s')+', '+nu+' Under'+(nu===1?'':'s')+(res.length<n?' (only '+res.length+' lines available)':'');
 if(res.length&&(!(no&&nu)||weak)&&mode!=='safe')msg+=weak?'. Not enough plays (A+/A/B+/B without a flag), so '+weak+' weaker leg'+(weak===1?' was':'s were')+' added (below break-even or flagged)':'. Only one side had strong picks';
 return{out:res,msg:msg+skipNote}}
function viewSlip(){var bc={all:0,pp:0,ud:0},seen={};allLines().forEach(function(l){if(!l.g||!l.line||isCombo(l.player)||!isPlay(l.g))return;var k=bookKey(l),id=k+'|'+norm(l.player);if(seen[id])return;seen[id]=1;if(k==='pp'||k==='ud')bc[k]++;if(!seen['a|'+norm(l.player)]){seen['a|'+norm(l.player)]=1;bc.all++}});
 var bchip=function(v,lab){return '<button class="fchip'+(sbook===v?' on':'')+'" data-act="sbook" data-b="'+v+'">'+lab+'<em>'+bc[v]+'</em></button>'};
 var h='<div class="card fbar"><div class="fgrp"><span class="flab">Book</span><div class="fchips">'+bchip('all','All')+bchip('pp','PrizePicks')+bchip('ud','Underdog')+'</div></div><div class="muted" style="font-size:12px">'+(sbook==='all'?'Auto slips can mix PrizePicks and Underdog props.':'Auto slips only use '+BOOKN[sbook]+' props.')+' Numbers are players with a play (B or better) on that book.</div></div>';
 h+='<div class="grid c2"><div class="card"><h2>Slip builder'+(sbook!=='all'?' · '+BOOKN[sbook]:'')+'</h2>'+emptyBoardHtml()+'<div class="btns four"><button class="g" data-act="auto" data-n="2" data-m="safe">Safe 2-Leg</button><button class="g" data-act="auto" data-n="3" data-m="bal">Balanced 3-Leg</button><button class="g" data-act="auto" data-n="4" data-m="bal">Balanced 4-Leg</button><button class="g" data-act="auto" data-n="4" data-m="deg">Degenerate 4-Leg</button></div><div class="btns" style="margin-top:8px"><button class="'+(svar==='var'?'b':'g')+'" data-act="svar" data-v="var">Variety</button><button class="'+(svar==='best'?'b':'g')+'" data-act="svar" data-v="best">Best edges</button><button class="g" data-act="sskip">Skip these players</button>'+(Object.keys(excl).length?'<button class="g" data-act="sskipclr">Reset skips ('+Object.keys(excl).length+')</button>':'')+'</div><details class="how"><summary>How auto slips work</summary><div class="muted">Variety picks from the top 10 plays on each side, so every tap gives a new mix. Best edges always takes the biggest edges. Skip these players leaves the players on your current slip out of the next builds.</div><div class="muted" style="margin-top:6px">Auto slips use only plays: grades A+, A, B+, or B (at least 8 points of edge versus the book\'s break-even), with no filter flag, one leg per player. LAN kills and bait-flagged props are capped at C+ so they are never auto-slip plays. When there are not enough plays the slip is filled with C+ / C / D / F legs and says so: those are weaker or capped. Safe 2-Leg takes the two biggest edges on either side. Balanced 3-Leg is 2 of one side and 1 of the other. Balanced 4-Leg is 2 Overs and 2 Unders. Degenerate 4-Leg takes the four biggest edges with at least one of each side. If a side runs short, the slip fills from the other side and says so.</div></details></div>';
 h+='<div class="card"><h2>Your slip · '+slip.length+' legs</h2>'+(slip.length?slip.map(function(s,i){var sg=slipGrade(s),wg=(sg&&!sg.missing)?sg:s;return '<div class="item"><div><b>'+esc(s.player)+'</b> <span class="pill '+(s.pick==='UNDER'?'u':'')+'">'+s.pick+' '+s.line+'</span>'+(BOOKN[bookKey(s)]?' <span class="bk bk-'+bookKey(s)+'">'+BOOKN[bookKey(s)]+'</span>':'')+warnIcon(wg)+'<br><span class="muted">'+sname(s.stat,s.period)+(s.grade?' · grade '+esc(s.grade):'')+'</span>'+blowPropLine(wg)+'</div><button class="g" data-act="sdel" data-i="'+i+'">✕</button></div>'}).join('')+'<div class="btns"><button class="b" data-act="scopy">Copy</button>'+(function(){var ks={};slip.forEach(function(s){ks[bookKey(s)]=1});var ud=ks.ud&&!ks.pp||(!ks.pp&&sbook==='ud');return ud?'<button class="g" data-act="sud">Open Underdog</button>':'<button class="g" data-act="spp">Open PrizePicks</button>'+(ks.ud?'<button class="g" data-act="sud">Open Underdog</button>':'')})()+'<button class="g" data-act="simg">Download cards</button><button class="g" data-act="sshare">Share cards</button><button class="g" data-act="sclear">Clear</button></div>':'<div class="muted">Empty. Add legs from Lines or Grader.</div>')+'</div></div>';return h}
function fv(x,d){return x==null||isNaN(x)?'–':x.toFixed(d==null?1:d)}
function pct(a,b){return b?(a/b*100):null}
function summ(cs){var n=cs.length,o={n:n,maps:n*2},kk=cs.reduce(function(a,c){return a+c.kills},0);o.kpm=n?kk/(2*n):null;
 var h=cs.filter(function(c){return c.hs!=null});o.hsp=pct(h.reduce(function(a,c){return a+c.hs},0),h.reduce(function(a,c){return a+c.kills},0));
 var d=cs.filter(function(c){return c.deaths!=null});o.kd=d.length?d.reduce(function(a,c){return a+c.kills},0)/(d.reduce(function(a,c){return a+c.deaths},0)||1):null;
 var a=cs.filter(function(c){return c.assists!=null});o.apm=a.length?a.reduce(function(x,c){return x+c.assists},0)/(2*a.length):null;
 o.adr=mean(cs.map(function(c){return c.adr}).filter(function(x){return x!=null}));o.kills=mean(cs.map(function(c){return c.kills}));o.hs=mean(nums(cs,'hs'));
 o.x={};cs.forEach(function(c){for(var k in c.x)(o.x[k]=o.x[k]||[]).push(c.x[k])});for(var k in o.x)o.x[k]=mean(o.x[k])/2;return o}
function pcard(){var p=find(sel.pl);if(!p)return '<div class="card"><div class="warn">No player named "'+esc(sel.pl)+'".</div></div>';
 var all=combos(p),v=sel.v||'all',n=sel.n||'10',o=sel.o||'',l1=parseFloat(sel.l1),l2=parseFloat(sel.l2);
 var hasEv=all.some(function(c){return c.ev});
 var base=all.filter(function(c){return v==='all'||c.ev===v});
 var opps={};all.forEach(function(c){if(c.opp)opps[c.opp]=1});
 var f=base.filter(function(c){return !o||norm(c.opp)===norm(o)});var cs=n==='all'?f:f.slice(0,+n);var S=summ(cs);
 var h='<div class="card"><h2>'+esc(p.name)+' · '+esc(p.team)+(rankOf(p.team)?' · #'+rankOf(p.team):'')+'</h2>';
 h+='<div class="row"><div><label>Sample</label><select id="pn">'+['5','10','15','all'].map(function(x){return '<option value="'+x+'"'+(x===n?' selected':'')+'>'+(x==='all'?'Full season':'Last '+x)+'</option>'}).join('')+'</select></div><div><label>Venue</label><select id="pv"><option value="all"'+(v==='all'?' selected':'')+'>All events</option><option value="lan"'+(v==='lan'?' selected':'')+'>LAN only</option><option value="online"'+(v==='online'?' selected':'')+'>Online only</option></select></div></div>';
 h+='<div class="row"><div><label>Opponent</label><select id="po"><option value="">Every team</option>'+Object.keys(opps).sort().map(function(t){return '<option'+(t===o?' selected':'')+'>'+esc(t)+'</option>'}).join('')+'</select></div><div><label>Kills line</label><input id="pl1" type="number" step="0.5" value="'+esc(sel.l1||'')+'" placeholder="Maps 1-2"></div><div><label>HS line</label><input id="pl2" type="number" step="0.5" value="'+esc(sel.l2||'')+'" placeholder="Maps 1-2"></div></div>';
 if(!hasEv)h+='<div class="warn">LAN / online labels are not in the data yet. Run the "Update CS2 data" workflow with the new script and they will appear.</div>';
 if(!S.n){h+='<div class="warn">No matches with both Map 1 and Map 2 for this selection.</div></div>';return h}
 if(S.n<3)h+='<div class="warn">Small sample: only '+S.n+' series. Read the numbers with care.</div>';
 var ov=function(st,ln){if(isNaN(ln))return '';var vv=nums(cs,st);var c=vv.filter(function(x){return x>ln}).length;return '<div class="st"><b>'+c+'/'+vv.length+'</b><span>Over '+ln+' ('+Math.round(c/Math.max(vv.length,1)*100)+'%)</span></div>'};
 var hbr=function(st,ln,lab){if(isNaN(ln))return '';var r=GPModel.hitrates(mctx(),p,st,ln,o||'');return '<div class="muted" style="margin-top:6px">'+lab+' over '+ln+' (research: last 5 / 10 / 15 / this season'+(o?' / vs '+esc(o):'')+')</div>'+hitBoxes(r,o?['l5','l10','l15','szn','h2h']:['l5','l10','l15','szn'])};
 h+='<div class="stats"><div class="st"><b>'+S.n+'</b><span>Series ('+S.maps+' maps)</span></div><div class="st"><b>'+fv(S.kills)+'</b><span>Kills M1-2</span></div><div class="st"><b>'+fv(S.hs)+'</b><span>HS M1-2</span></div><div class="st"><b>'+fv(S.kpm)+'</b><span>Kills / map</span></div><div class="st"><b>'+fv(S.hsp,0)+'%</b><span>Headshot %</span></div><div class="st"><b>'+fv(S.kd,2)+'</b><span>K/D</span></div><div class="st"><b>'+fv(S.apm)+'</b><span>Assists / map</span></div><div class="st"><b>'+fv(S.adr,0)+'</b><span>ADR</span></div>'+ov('kills',l1)+ov('hs',l2)+'</div>'+hbr('kills',l1,'Kills')+hbr('hs',l2,'Headshots');
 var xs=Object.keys(S.x);if(xs.length)h+='<div class="stats">'+xs.map(function(k){return '<div class="st"><b>'+fv(S.x[k],2)+'</b><span>'+esc(k.replace(/_/g,' '))+' / map</span></div>'}).join('')+'</div>';
 else h+='<div class="muted">Clutches, first kills and shot accuracy appear here once bo3.gg returns them in the per-map rows. Check the Actions log line "players_stats keys".</div>';
  if(o){var hk=h2hSeasonRows(all,'kills',o),hh=h2hSeasonRows(all,'hs',o);
  h+='<h2 style="margin-top:12px">Breakdown · head-to-head this season vs '+esc(o)+'</h2><div class="scroll"><table class="comp-table"><tr><th>Part</th><th>Value</th><th>Series used</th></tr>'+
  hk.concat(hh).map(function(c,i){var lab=c.k+', '+(i<2?'kills':'headshots');return '<tr><td>'+esc(lab)+'</td><td class="comp-val">'+esc(c.txt)+'</td><td>'+(c.n||'')+'</td></tr>'}).join('')+
  '</table></div><div class="muted">Display only: this season\'s last 10 / last 15 Maps 1-2 meetings vs this opponent. If fewer meetings exist, those are used. Not an input to the grade. The venue filter above does not apply here.</div>';}
 var cn=Math.min(cs.length,15);h+='<h2 style="margin-top:12px">Last '+cn+' kills (Maps 1-2)</h2>'+chart(cs,'kills',l1,cn)+'<h2 style="margin-top:12px">Last '+cn+' headshots (Maps 1-2)</h2>'+chart(cs,'hs',l2,cn)+'<div class="muted">Follows the venue and opponent filters above. Type a kills or HS line to draw the dashed line and color the bars.</div>';
 h+='<h2 style="margin-top:12px">Series (Maps 1-2)</h2><div class="scroll"><table><tr><th>Date</th><th>Opp</th><th>Event</th><th>Maps</th><th>K</th><th>HS</th><th>D</th><th>A</th><th>ADR</th></tr>'+cs.map(function(c){return '<tr><td>'+esc(c.date)+'</td><td>'+esc(c.opp)+'</td><td>'+(c.ev?c.ev.toUpperCase():'–')+'</td><td>'+esc(c.maps)+'</td><td>'+c.kills+'</td><td>'+(c.hs==null?'–':c.hs)+'</td><td>'+(c.deaths==null?'–':c.deaths)+'</td><td>'+(c.assists==null?'–':c.assists)+'</td><td>'+fv(c.adr,0)+'</td></tr>'}).join('')+'</table></div>';
 // per-opponent breakdown (venue filter applies, sample size does not)
 var by={};base.forEach(function(c){(by[c.opp||'?']=by[c.opp||'?']||[]).push(c)});
 var rows=Object.keys(by).map(function(t){return{t:t,s:summ(by[t]),cs:by[t]}}).sort(function(a,b){return b.s.n-a.s.n||a.t.localeCompare(b.t)});
 h+='<h2 style="margin-top:14px">'+(v==='lan'?'LAN':v==='online'?'Online':'All events')+' vs every team · Maps 1-2</h2><div class="scroll"><table><tr><th>Opponent</th><th>Series</th><th>Kills</th><th>HS</th><th>HS%</th><th>K/D</th><th>ADR</th><th>Kills over</th><th>HS over</th></tr>'+rows.map(function(r){var k=nums(r.cs,'kills'),hh=nums(r.cs,'hs');return '<tr><td>'+esc(r.t)+'</td><td>'+r.s.n+(r.s.n<3?' ⚠':'')+'</td><td>'+fv(r.s.kills)+'</td><td>'+fv(r.s.hs)+'</td><td>'+fv(r.s.hsp,0)+'</td><td>'+fv(r.s.kd,2)+'</td><td>'+fv(r.s.adr,0)+'</td><td>'+(isNaN(l1)?'–':k.filter(function(x){return x>l1}).length+'/'+k.length)+'</td><td>'+(isNaN(l2)||!hh.length?'–':hh.filter(function(x){return x>l2}).length+'/'+hh.length)+'</td></tr>'}).join('')+'</table></div><div class="muted">⚠ = fewer than 3 series. Set the kills and HS lines above to fill the over columns.</div>';
 h+='<div class="btns"><button class="b" data-act="pgrade">Grade a line</button><button class="g" data-act="pclose">Back to list</button></div></div>';return h}
function viewPlayers(){if(sel.pl)return pcard()+opts();var q=(sel.q||'').toLowerCase(),tm=sel.tm||'';var teams={};DB.forEach(function(p){teams[p.team]=1});
 var all=DB.filter(function(p){return(!tm||p.team===tm)&&(p.name+p.team).toLowerCase().indexOf(q)>-1}),lim=50*(sel.pmore||1),list=all.slice(0,lim);
 return '<div class="card"><h2>Players · '+DB.length+' active</h2><div class="row"><input id="pq" placeholder="Search players or teams" value="'+esc(sel.q||'')+'"><select id="pt"><option value="">All teams</option>'+Object.keys(teams).sort().map(function(t){return '<option'+(t===tm?' selected':'')+'>'+esc(t)+'</option>'}).join('')+'</select></div><div class="scroll"><table class="tight plt"><tr><th>Player</th><th>Kills</th><th>HS</th><th></th></tr>'+list.map(function(p){var cs=combos(p).slice(0,10);return '<tr><td><b>'+esc(p.name)+'</b><span class="plt-t">'+esc(p.team)+'</span></td><td>'+(cs.length?mean(nums(cs,'kills')).toFixed(1):'–')+'</td><td>'+(nums(cs,'hs').length?mean(nums(cs,'hs')).toFixed(1):'–')+'</td><td><button class="g" style="margin:0" data-act="plview" data-p="'+esc(p.name)+'">Stats</button></td></tr>'}).join('')+'</table></div>'+(all.length>lim?'<button class="g more" data-act="pmore">Show more · '+(all.length-lim)+' left</button>':'')+'<div class="muted">'+all.length+' players match. Kills and HS are averages over the last 10 series with both Map 1 and Map 2 played (Maps 1-2).</div></div>'}
// ---- Shadow S (admin only): Scout-style factor projection saved by shadow.py as e.shadow_s (scout_model.py). Test only:
// it never changes the live pick or letter.
function scoutSteps(s){if(!s||!s.steps)return '';var st=s.steps,base=st[0]?+st[0][1]:0;
 var rows=st.map(function(x,i){return '<tr><td>'+esc(x[0])+'</td><td class="comp-val">'+(i===0?(+x[1]).toFixed(1):((+x[1]>=0?'+':'')+(+x[1]).toFixed(2)))+'</td></tr>'}).join('')+'<tr><td><b>Projection</b></td><td class="comp-val"><b>'+s.proj+'</b></td></tr>';
 var I=s.inputs||{},inp=[];if(I.kpr!=null)inp.push('kills per round '+I.kpr+' (recent '+I.kpr_recent+', season '+I.kpr_szn+(I.kpr_h2h!=null?', vs this opponent '+I.kpr_h2h+' over '+I.h2h_maps+' maps':', no meetings')+')');
 if(I.rounds_per_map!=null)inp.push(I.rounds_per_map+' rounds per map x '+I.maps+(I.maps===1?' map':' maps'));if(I.hs_per_kill!=null)inp.push('headshots per kill '+I.hs_per_kill);
 if(I.opp_gives_up!=null)inp.push('opponent gives up '+I.opp_gives_up+' deaths per player-round vs '+I.opps_faced+' for the teams he faced');if(I.maps_in_sample!=null)inp.push(I.maps_in_sample+' maps in sample');if(s.ev)inp.push('setting '+(s.ev==='lan'?'LAN':'online'));if(I.lan_data)inp.unshift('LAN data: form, head-to-head, opponent and HS inputs from his '+I.lan_maps+' LAN maps (each shrunk to all maps by 150 rounds)');
 var lm=(s.likely_maps||[]).map(function(x){return esc(x[0])+' '+x[1]+'%'}).join(' · ');
 var bo=s.blowout,bl='';if(bo){var sg=function(v){return v==null?'':(v>=0?'+':'')+v.toFixed(1)},kp=bo.kpm||{},nn=bo.n||{},pr=function(k,l){return kp[k]==null?l+' no maps':l+' '+kp[k]+' kills/map ('+sg(kp[k]-bo.kpm_all)+', '+nn[k]+' maps)'};
  bl='<div class="muted">Context only (tested, not used in the projection): blowout risk '+Math.round(100*(bo.p_win+bo.p_loss))+'% per map ('+Math.round(100*bo.p_win)+'% his team wins 13-5 or wider, '+Math.round(100*bo.p_loss)+'% loses). This season he averages '+bo.kpm_all+' kills/map; '+pr('bw','blowout wins')+'; '+pr('bl','blowout losses')+'; '+pr('cl','close maps')+'.</div>'}
 return (I.lan_data?'<div><span class="pill lan">LAN data</span></div>':'')+'<div class="scroll"><table class="comp-table"><tr><th>What moved the projection</th><th>Kills'+(I.hs_per_kill!=null?' / HS':'')+'</th></tr>'+rows+'</table></div><div class="muted">'+esc(inp.join(' · '))+'</div>'+bl+(lm?'<div class="muted">Top '+((s.bo||3)>=5?'5':'3')+' likely maps (best-of-'+(s.bo||3)+'), from both teams\' recent picks and bans; share of the top '+((s.bo||3)>=5?'5':'3')+'. Context only: map stats did not improve the backtest, so they do not move the projection: '+lm+'</div>':'')}
function scoutFor(g){if(!HIST||!shadowOK()||!g)return null;var pn=norm(g.player),per=g.period==='Map 1'?'Map 1':'Maps 1-2',best=null;
 HIST.forEach(function(e){var s=e.shadow_s;if(!s||s.skipped||!s.steps||norm(e.player)!==pn||normStat(e.stat)!==g.stat)return;var ep=(typeof GPMap1!=='undefined'?GPMap1.periodOf(e):(e.period||'Maps 1-2'));if(ep!==per)return;
  var t=new Date(e.start).getTime();if(isNaN(t)||t<NOW()-6*3600e3)return;if(g.opp&&e.opponent&&norm(e.opponent).indexOf(norm(g.opp))<0&&norm(g.opp).indexOf(norm(e.opponent))<0)return;if(!best||e.start<best.e.start)best={e:e,s:s}});return best}
function scoutCard(g){var b=scoutFor(g);if(!b)return '';var s=b.s,e=b.e;
 return '<div class="card" style="margin-top:12px"><h2>Scout-factor projection · test, admin only</h2><div class="muted">'+esc(e.book||'')+' line '+s.line+' vs '+esc(e.opponent||'')+' · saved '+esc(String(s.at||'').slice(0,16).replace('T',' '))+' UTC. Shadow only: the grade above is the live one.</div><div style="margin:6px 0"><span class="pill '+(s.pick==='UNDER'?'u':'')+'">'+esc(s.pick)+' '+esc(s.grade)+'</span> <span class="muted">proj '+s.proj+'</span></div>'+scoutSteps(s)+'</div>'}
// ---- Shadow grader (admin only): the last-10 grade saved next to the live one (shadow.py writes e.shadow before each match starts).
function viewShadow(){var rows=[],up=[],skip=0,voids=0,wait=0;
 (HIST||[]).forEach(function(e){var s=e.shadow;if(!s)return;if(s.skipped){skip++;return}
  var t=new Date(e.start).getTime();if(isNaN(t))return;var lk=e.lock&&e.lock.grade?e.lock:null,it={e:e,s:s,lk:lk,st:normStat(e.stat)};
  if(t>NOW()){up.push(it);return}
  var rs=e.result;if(rs&&rs.outcome==='void'){voids++;return}
  if(!rs||rs.act==null){wait++;return}
  var act=+rs.act,line=+s.line;if(act===line)return;
  it.act=act;it.hit=s.pick==='OVER'?act>line:act<line;it.lhit=lk&&act!==+lk.line?(lk.pick==='OVER'?act>+lk.line:act<+lk.line):null;it.day=cday(e.start);rows.push(it)});
 rows.sort(function(a,b){return a.e.start<b.e.start?1:-1});up.sort(function(a,b){return a.e.start<b.e.start?-1:1});
 function wl(a){var w=a.filter(function(x){return x}).length;return a.length?w+'-'+(a.length-w)+' ('+Math.round(w/a.length*100)+'%)':'–'}
 function inp(s){var p=s.pieces||{};function c(k,l){var x=p[k];return x&&x.n?l+' '+x.over+'/'+x.n+(x.mean!=null?' (avg '+x.mean+')':''):l+' –'}return [c('l10','Last 10'),c('h2h','Head to head'),c('szn','Season'),c('tier','Similar rank')].join(' · ')}
 function bk(s){var b=s.book;if(!b)return '';return '<br><span class="muted">Book: '+(b.first_line!=null&&+b.line!==+b.first_line?'line '+b.first_line+' → '+b.line:'line '+b.line+' (no move)')+(b.odds!=null?' · over odds '+b.odds:'')+(b.lean?' · leans '+b.lean:' · no lean')+(b.match_win!=null?' · match win '+Math.round(b.match_win*100)+'%':'')+'</span>'}
 var both=rows.filter(function(r){return r.lhit!=null});
 var h='<div class="card"><h2>Shadow grader · admin only</h2><div class="muted">Grades each prop from the last 10 series (average and over count), then pulls in head to head, season and similar-rank games with small weights. It is saved before the match starts and never changes. Compare its record with the live grader on the same props.</div></div>';
 h+='<div class="card" style="margin-top:12px"><div class="stats"><div class="st"><b>'+wl(rows.map(function(r){return r.hit}))+'</b><span>Shadow record ('+rows.length+' settled)</span></div><div class="st"><b>'+wl(both.map(function(r){return r.hit}))+'</b><span>Shadow, props with a live grade</span></div><div class="st"><b>'+wl(both.map(function(r){return r.lhit}))+'</b><span>Live grader, same props</span></div><div class="st"><b>'+up.length+'</b><span>Upcoming shadow picks</span></div></div>'+
  '<div class="muted" style="margin-top:6px">'+wait+' finished and waiting for results, '+skip+' skipped (under 5 earlier series or player not in the data)'+(voids?', '+voids+' void':'')+'. A few hundred settled props are needed before the gap between the two means anything.</div></div>';
 var bR=rows.filter(function(r){var b=r.e.shadow_b;return b&&!b.skipped&&+b.line!==r.act});
 bR.forEach(function(r){var b=r.e.shadow_b;r.bhit=b.pick==='OVER'?r.act>+b.line:r.act<+b.line});
 var bDis=bR.filter(function(r){return r.e.shadow_b.pick!==r.s.pick}),bUp=up.filter(function(r){var b=r.e.shadow_b;return b&&!b.skipped}).length;
 h+='<div class="card" style="margin-top:12px"><h2>Shadow B vs Shadow A</h2><div class="muted">Shadow B is the same recipe with head to head, season and similar-rank games allowed to pull much harder (caps 2 / 4 / 3 instead of 0.25). Saved before each match, never changed, scored on the same props as A. B only exists for props locked after it went live, so the sample starts small. Look at the props where the two disagree.</div><div class="stats" style="margin-top:8px"><div class="st"><b>'+wl(bR.map(function(r){return r.bhit}))+'</b><span>Shadow B ('+bR.length+' settled)</span></div><div class="st"><b>'+wl(bR.map(function(r){return r.hit}))+'</b><span>Shadow A, same props</span></div><div class="st"><b>'+wl(bDis.map(function(r){return r.bhit}))+'</b><span>B when it disagrees ('+bDis.length+')</span></div><div class="st"><b>'+wl(bDis.map(function(r){return r.hit}))+'</b><span>A on those props</span></div><div class="st"><b>'+bUp+'</b><span>Upcoming B picks</span></div></div></div>';
 var sAll=[],sUp=0;(HIST||[]).forEach(function(e){var x=e.shadow_s;if(!x||x.skipped)return;if(GPModel.isMap1Period(e.period))return;var t=new Date(e.start).getTime();if(isNaN(t))return;if(t>NOW()){sUp++;return}
  var rs=e.result;if(!rs||rs.act==null||rs.outcome==='void')return;var act=+rs.act,line=+x.line;if(act===line)return;var lk=e.lock&&e.lock.grade?e.lock:null;
  sAll.push({x:x,st:normStat(e.stat),hit:x.pick==='OVER'?act>line:act<line,lhit:lk&&act!==+lk.line?(lk.pick==='OVER'?act>+lk.line:act<+lk.line):null})});
 var sBoth=sAll.filter(function(r){return r.lhit!=null});
 h+='<div class="card" style="margin-top:12px"><h2>Shadow S · Scout-factor projection</h2><div class="muted">Kills per round (recent maps, season and head to head) x expected rounds x maps, then an opponent adjustment (deaths per player-round the opponent gives up vs the teams he faced). Headshots = that x headshots per kill. Same letter cutoffs as live. Fitted on Apr 1 - Oct 19 matches only. In the Nov 13-22 replay it projected closer to the result than the live grader (kills miss 6.1 vs 6.4) but its picks did not hit more often. Saved before each match, never changed. Counts Maps 1-2 props only; Map 1 props are left out of this record.</div><div class="stats" style="margin-top:8px"><div class="st"><b>'+wl(sAll.map(function(r){return r.hit}))+'</b><span>Shadow S ('+sAll.length+' settled)</span></div><div class="st"><b>'+wl(sBoth.map(function(r){return r.lhit}))+'</b><span>Live grader, same props</span></div><div class="st"><b>'+wl(sBoth.map(function(r){return r.hit}))+'</b><span>Shadow S, props with a live grade</span></div><div class="st"><b>'+sUp+'</b><span>Upcoming S picks</span></div></div>'+
  '<div class="scroll"><table><tr><th>Letter</th><th>Props</th><th>Record</th><th>Kills</th><th>Headshots</th></tr>'+['A+','B','C','D','F'].map(function(G){var r=sAll.filter(function(x){return x.x.grade===G});return r.length?'<tr><td>'+G+'</td><td>'+r.length+'</td><td>'+wl(r.map(function(x){return x.hit}))+'</td><td>'+wl(r.filter(function(x){return x.st==='kills'}).map(function(x){return x.hit}))+'</td><td>'+wl(r.filter(function(x){return x.st==='hs'}).map(function(x){return x.hit}))+'</td></tr>':''}).join('')+'</table></div></div>';
 var sd=GPModel.shadowDaily(HIST,'shadow_s',cday,NOW(),{maps12Only:true});
 function sdw(w,n){return n?w+'-'+(n-w)+' ('+Math.round(w/n*100)+'%)':'–'}
 function sdrow(r,l){return '<tr><td>'+l+'</td><td>'+r.n+'</td><td>'+sdw(r.w,r.n)+'</td><td>'+sdw(r.lw,r.ln)+'</td><td>'+sdw(r.pw,r.pn)+'</td><td>'+sdw(r.kw,r.kn)+'</td><td>'+sdw(r.hw,r.hn)+'</td><td>'+sdw(r.ow,r.on)+'</td><td>'+sdw(r.uw,r.un)+'</td></tr>'}
 if(sd.days.length)h+='<div class="card" style="margin-top:12px"><h2>Shadow S (Scout) · hit rate by day</h2><div class="muted">Each day is the matches that started that Central day. Maps 1-2 props only (Map 1 left out). Settled props only (pushes and voids left out). Live is the live grader on the same props that had a live grade. C and up is Scout props with a letter the Track Record stakes. Break-even at -137 is about 58%.</div><div class="scroll"><table><tr><th>Date</th><th>Props</th><th>Scout</th><th>Live (same)</th><th>Scout C and up</th><th>Kills</th><th>Headshots</th><th>Overs</th><th>Unders</th></tr>'+sd.days.map(function(r){return sdrow(r,esc(dayLabel(r.day)))}).join('')+sdrow(sd.total,'<b>All days</b>')+'</table></div></div>';
 if(rows.length){var dm={},dl=[];rows.forEach(function(r){if(!dm[r.day]){dm[r.day]=[];dl.push(r.day)}dm[r.day].push(r)});dl.sort().reverse();
  h+='<div class="card" style="margin-top:12px"><h2>By day</h2><div class="scroll"><table><tr><th>Date</th><th>Props</th><th>Shadow</th><th>Live (same props)</th></tr>'+dl.map(function(d){var r=dm[d],b=r.filter(function(x){return x.lhit!=null});return '<tr><td>'+esc(dayLabel(d))+'</td><td>'+r.length+'</td><td>'+wl(r.map(function(x){return x.hit}))+'</td><td>'+wl(b.map(function(x){return x.lhit}))+'</td></tr>'}).join('')+'</table></div>'+
  '<h2 style="margin-top:10px">Book lean vs shadow (logged only, not used in the pick)</h2><div class="scroll"><table><tr><th>Book lean</th><th>Props</th><th>Shadow record</th></tr>'+[['Agrees with shadow',function(r){return r.s.book&&r.s.book.lean&&r.s.book.lean===r.s.pick}],['Disagrees',function(r){return r.s.book&&r.s.book.lean&&r.s.book.lean!==r.s.pick}],['No lean',function(r){return !(r.s.book&&r.s.book.lean)}]].map(function(x){var r=rows.filter(x[1]);return '<tr><td>'+x[0]+'</td><td>'+r.length+'</td><td>'+wl(r.map(function(y){return y.hit}))+'</td></tr>'}).join('')+'</table></div>'+
  '<h2 style="margin-top:10px">By shadow letter</h2><div class="scroll"><table><tr><th>Letter</th><th>Props</th><th>Record</th><th>Kills</th><th>Headshots</th></tr>'+['A+','B','C','D','F'].map(function(G){var r=rows.filter(function(x){return x.s.grade===G});return r.length?'<tr><td>'+G+'</td><td>'+r.length+'</td><td>'+wl(r.map(function(x){return x.hit}))+'</td><td>'+wl(r.filter(function(x){return x.st==='kills'}).map(function(x){return x.hit}))+'</td><td>'+wl(r.filter(function(x){return x.st==='hs'}).map(function(x){return x.hit}))+'</td></tr>':''}).join('')+'</table></div></div>'}
 function card(it,done){var e=it.e,s=it.s,lk=it.lk;return '<div class="item"><div><b>'+esc(e.player)+'</b> <span class="muted">'+esc(e.team)+(e.opponent?' vs '+esc(e.opponent):'')+'</span><br><span class="muted">'+(e.book?esc(e.book)+' · ':'')+sname(it.st,e.period)+' · '+esc(fmt(e.start))+' · line </span><b>'+s.line+'</b><br>'+
  '<span class="muted">Shadow: </span><b>'+esc(s.pick)+' '+esc(s.grade)+'</b><span class="muted"> · proj '+s.proj+' · live: </span><b>'+(lk?esc(lk.pick)+' '+esc(oldG(lk))+'</b><span class="muted"> · proj '+lk.proj+(lk.pick===s.pick?' · agree':' · differ')+'</span>':'–</b>')+
  '<br><span class="muted">'+inp(s)+'</span>'+bk(s)+(e.shadow_s&&!e.shadow_s.skipped?'<br><span class="muted">Shadow S: </span><b>'+esc(e.shadow_s.pick)+' '+esc(e.shadow_s.grade)+'</b><span class="muted"> · proj '+e.shadow_s.proj+'</span>'+(e.shadow_s.steps?'<details><summary class="muted">What moved it</summary>'+scoutSteps(e.shadow_s)+'</details>':''):'')+'</div>'+(done?'<div><span class="pill" style="'+(it.hit?'':'opacity:.55')+'">'+(it.hit?'WIN':'LOSS')+'</span><div class="muted">'+it.act+(it.lhit==null?'':' · live '+(it.lhit?'win':'loss'))+'</div></div>':'')+'</div>'}
 h+='<div class="card" style="margin-top:12px"><h2>Upcoming shadow picks · '+up.length+'</h2>'+(up.length?up.slice(0,150).map(function(it){return card(it,false)}).join('')+(up.length>150?'<div class="muted">Showing the first 150.</div>':''):'<div class="muted">None yet. Shadow picks are saved at the next hourly lines run after shadow.py and fetch_lines.py are uploaded, for props that have not started.</div>')+'</div>';
 h+='<div class="card" style="margin-top:12px"><h2>Settled shadow picks · '+rows.length+'</h2>'+(rows.length?rows.slice(0,80).map(function(it){return card(it,true)}).join('')+(rows.length>80?'<div class="muted">Showing the latest 80.</div>':''):'<div class="muted">Nothing settled yet. Results fill in by themselves after the matches finish.</div>')+'</div>';
 return h}
function viewWins(){return typeof GPWins!=='undefined'?GPWins.html():'<div class="card"><h2>Wins</h2><div class="warn">Wins is not loaded.</div></div>'}
function render(){if((tab==='shadow'||tab==='potd'||tab==='tennis'||tab==='hockey'||tab==='nba')&&!shadowOK())tab='dash';if(tab!=='potd'||sel.pvm==='promo')potdStop();if(tab!=='potd'||sel.pvm!=='promo')promoStop();document.body.setAttribute('data-tab',tab);if(tab==='games')setTimeout(function(){pollCito()},0);nav();chips();if(tab==='tennis'&&document.getElementById('tennis-root'))return; /* a redraw would wipe the search */var v={dash:viewDash,games:viewGames,lines:viewLines,grader:viewGrader,slip:viewSlip,wins:viewWins,players:viewPlayers,shadow:viewShadow,potd:viewPotd,tennis:GPTennis.html,hockey:GPHockey.html,nba:GPNba.html}[tab]();$('main').innerHTML=v+(tab==='lines'?opts():'');if(tab==='hockey')GPHockey.mount(function(){return adminKey()?{'X-Admin-Key':adminKey()}:{}});if(tab==='nba')GPNba.mount(function(){return adminKey()?{'X-Admin-Key':adminKey()}:{}});if(tab==='tennis')GPTennis.mount(function(){return adminKey()?{'X-Admin-Key':adminKey()}:{}});if(tab==='potd'){if(sel.pvm==='promo')promoMount();else potdMount()}if(tab==='wins'&&typeof GPWins!=='undefined'){if(!GPWins.state.loaded)GPWins.load(function(){if(tab!=='wins')return;var r=document.getElementById('wins-root');if(r){r.outerHTML=GPWins.html();GPWins.afterRender()}});else GPWins.afterRender()}}
function go(t){gpClose();tab=t;render();window.scrollTo(0,0)}
// ---- Pick of the Day video (admin only, same gate as Shadow). pick_video.js draws and records it in the browser.
// Display only: it uses the grade already on the Lines board and never changes a grade, a lock or a line.
var GRANK={'A+':8,'A':7,'B+':6,'B':5,'C+':4,'C':3,'D':2,'F':1};
var POTD={cs:[],day:'',data:null,assets:null,stop:null,cancel:null,busy:false,url:'',blob:null,ext:'',name:'',err:'',key:''};
function potdDays(){var t=cday();return [t,addDays(t,1)]}
// Best first: highest letter, then edge. Only props that have not started, no combos, no flagged props; one row per player + stat.
function potdCands(day){var now=NOW(),seen={};return allLines(true).filter(function(l){var t=new Date(l.start).getTime();return l.g&&!isCombo(l.player)&&!(l.g.reasons&&l.g.reasons.length)&&!isNaN(t)&&t>now&&cday(l.start)===day})
 .sort(function(a,b){return (GRANK[b.g.grade]||0)-(GRANK[a.g.grade]||0)||b.g.edgePP-a.g.edgePP})
 .filter(function(l){var k=norm(l.g.player)+'|'+l.stat+'|'+l.period;if(seen[k])return false;seen[k]=1;return true}).slice(0,8)}
function potdSel(){var cs=POTD.cs||[];return cs[Math.min(sel.pidx||0,cs.length-1)]||null}
function potdData(l){var g=l.g,st=g.stat,side=g.pick,day=cday(l.start);
 var game=GAMES.filter(function(x){return cday(x.start)===day&&((teq(x.team1,l.team)&&teq(x.team2,l.opp))||(teq(x.team2,l.team)&&teq(x.team1,l.opp)))})[0]||null;
 var bars=(g.cs||[]).filter(function(c){return c[st]!=null}).slice(0,10).reverse().map(function(c){return{v:c[st],d:String(c.date).slice(5).replace('-','/')}});
 var hm=g.hits||{},hits=[['L5','l5'],['L10','l10'],['L20','l20'],['H2H','h2h'],['SZN','szn']].map(function(k){var v=hm[k[1]]||[0,0],x=v[0],n=v[1];return{k:k[0],x:side==='UNDER'?n-x:x,n:n}}).filter(function(h){return h.n});
 var why={title:'',text:'',bullets:[]};
 try{if(window.GPInsights){var o=insightOpts(g);o.start=l.start;var ins=GPInsights.build(g,o);if(ins){why.title=ins.headline.title||'';why.text=ins.headline.text||'';why.bullets=(ins.support||[]).filter(function(x){return x.used}).concat((ins.support||[]).filter(function(x){return !x.used})).map(function(x){return x.text}).slice(0,3)}}}catch(e){}
 var photo=window.GPCards&&GPCards.photoSrc?(GPCards.photoSrc(g.player)||GPCards.photoSrc(l.player)):null;
 return{player:g.player,team:l.team||g.team,opp:l.opp,statLabel:sname(st,g.period),statShort:st==='hs'?'HS':'Kills',line:l.line,pick:side,grade:g.grade,glabel:GLABEL[g.grade]||'',proj:g.proj,pPick:g.pPick,edgePP:g.edgePP,book:l.book,
  when:dayLabel(day)+' · '+ftime(l.start)+' CT',event:game&&game.tournament||'',lan:game&&game.ev==='lan'?'LAN':game&&game.ev==='online'?'ONLINE':'',
  date:new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',month:'short',day:'numeric'}).format(new Date(l.start)).toUpperCase(),
  photo:photo,teamLogo:window.GPCards?GPCards.logoUrl(l.team||g.team):null,oppLogo:window.GPCards?GPCards.logoUrl(l.opp):null,
  bars:bars,avg10:bars.length?mean(bars.map(function(b){return b.v})):null,hits:hits,why:why,day:day}}
function potdCaption(d){if(!d)return '';return '🎯 Pick of the Day ('+d.date+')\n\n'+d.player+' '+d.pick+' '+d.line+' '+d.statLabel+' · '+d.book+'\nGrade: '+d.grade+' · Projection '+(d.proj!=null?d.proj.toFixed(1):'–')+'\n'+(d.team&&d.opp?d.team+' vs '+d.opp+'\n':'')+'\nJoin VIP for access to the beta 🔒\n18+ · Not financial advice\n\n#CS2 #PrizePicks #Underdog'}
function viewPotd(){var sw='<div class="btns" style="margin-bottom:10px"><button class="'+(sel.pvm!=='promo'?'b':'g')+'" data-act="pvm" data-v="potd">Pick of the Day</button><button class="'+(sel.pvm==='promo'?'b':'g')+'" data-act="pvm" data-v="promo">Promo video</button></div>';return sw+(sel.pvm==='promo'?viewPromo():viewPotdInner())}
function viewPotdInner(){var ds=potdDays(),day=sel.pday&&ds.indexOf(sel.pday)>-1?sel.pday:ds[0],cs=potdCands(day);POTD.cs=cs;POTD.day=day;var i=Math.min(sel.pidx||0,Math.max(cs.length-1,0));
 var h='<div class="card"><h2>Pick of the Day video</h2><div class="muted">Admin only. Picks the best graded prop that has not started yet (highest letter, then edge; no combos or flagged props) and makes a '+(window.GPVideo?GPVideo.DUR:21)+'-second vertical video (1080×1920) for X, TikTok, Reels and Shorts. It uses the grade already on the Lines board and changes nothing.</div>';
 h+='<div class="btns" style="margin-top:8px">'+ds.map(function(d){return '<button class="'+(d===day?'b':'g')+'" data-act="pday" data-d="'+d+'">'+esc(dayLabel(d))+'</button>'}).join('')+'</div></div>';
 if(!window.GPVideo)return h+'<div class="card"><div class="warn">pick_video.js did not load. Reload the page.</div></div>';
 if(!cs.length)return h+'<div class="card"><div class="empty-board">No graded props for '+esc(dayLabel(day))+' that have not started yet. Try the other day, or come back after the lines refresh.</div></div>';
 var vid='<div class="card"><h2>Video</h2><canvas id="potdcv" class="potd-cv" width="1080" height="1920" aria-label="Pick of the Day video preview"></canvas><div id="potdact">'+potdActInner()+'</div></div>';
 h+='<div class="grid c2">'+vid+'<div class="card potd-pick"><h2>Choose the pick</h2>'+cs.map(function(x,j){return '<div class="item'+(j===i?' on':'')+'"><div><b>'+esc(x.g.player)+'</b> <span class="muted">'+esc(x.team)+' vs '+esc(x.opp)+'</span><div class="muted">'+esc(x.book)+' · '+esc(sname(x.stat,x.period))+' · line '+x.line+' · proj '+x.g.proj+' · '+esc(ftime(x.start))+' CT</div></div><div class="item-side">'+gradePill(x.g)+pickChance(x.g)+'<button class="'+(j===i?'b':'g')+'" data-act="pidx" data-i="'+j+'" style="margin-top:6px">'+(j===i?'Selected':'Use this')+'</button></div></div>'}).join('')+'</div></div>';return h}
function potdActInner(){var h='';if(!GPVideo.supported())h+='<div class="warn">This browser cannot record video. Use Chrome, Edge or Safari (computer or phone).</div>';
 if(POTD.err)h+='<div class="warn">'+esc(POTD.err)+'</div>';
 if(POTD.busy)return h+'<div class="muted">Making the video… keep this tab open.</div><div class="pbar potd-bar"><i class="cash" style="width:0%"></i></div><div class="btns"><button class="g" data-act="potdcancel">Cancel</button></div>';
 h+='<div class="btns"><button class="b" data-act="potdmake">'+(POTD.url?'Make again':'Make video')+'</button><button class="g" data-act="potdcap">Copy caption</button></div>';
 if(POTD.url){h+='<div class="btns"><a class="potd-dl" href="'+POTD.url+'" download="'+esc(POTD.name)+'">⬇ Download .'+esc(POTD.ext)+'</a>'+(navigator.canShare?'<button class="g" data-act="potdshare">Share</button>':'')+'</div>';
  if(POTD.ext==='webm')h+='<div class="muted" style="margin-top:6px">This browser saves WebM. X and TikTok accept it; for Instagram, make it in Safari or a recent Chrome to get MP4.</div>'}
 return h}
function potdAct(){var el=$('potdact');if(el)el.innerHTML=potdActInner()}
function potdStop(){if(POTD.stop){POTD.stop();POTD.stop=null}if(POTD.busy&&POTD.cancel){POTD.cancel();POTD.busy=false;POTD.cancel=null}}
function potdMount(){var cv=$('potdcv');if(!cv||!window.GPVideo)return;if(POTD.stop){POTD.stop();POTD.stop=null}var l=potdSel();if(!l)return;var d=potdData(l),key=d.day+'|'+d.player+'|'+d.statLabel+'|'+d.line+'|'+d.book;
 if(key!==POTD.key){POTD.key=key;if(POTD.url)URL.revokeObjectURL(POTD.url);POTD.url='';POTD.err='';potdAct()}POTD.data=d;POTD.assets=null;
 GPVideo.load(d,function(A){if(!cv.isConnected||POTD.data!==d)return;POTD.assets=A;if(!POTD.busy)POTD.stop=GPVideo.preview(cv,d,A)})}
function potdMake(){var cv=$('potdcv');if(!cv||POTD.busy)return;if(!POTD.assets){toast('Still loading pictures…');return}if(POTD.stop){POTD.stop();POTD.stop=null}
 if(POTD.url){URL.revokeObjectURL(POTD.url);POTD.url=''}POTD.err='';POTD.busy=true;potdAct();var d=POTD.data;
 POTD.cancel=GPVideo.record(cv,d,POTD.assets,function(p){var b=document.querySelector('#potdact .potd-bar i');if(b)b.style.width=Math.round(p*100)+'%'},function(err,blob,ext){POTD.busy=false;POTD.cancel=null;
  if(err)POTD.err=err;else{POTD.blob=blob;POTD.ext=ext;POTD.url=URL.createObjectURL(blob);POTD.name='glocky-potd-'+d.day+'-'+norm(d.player)+'.'+ext;toast('Video ready')}
  potdAct();var c2=$('potdcv');if(c2&&POTD.data===d&&POTD.assets)POTD.stop=GPVideo.preview(c2,d,POTD.assets)})}
// ---- Promo video (same admin tab, "Promo" switch). promo_video.js draws it; wins come from the Wins tab feed (/wins/feed).
var PROMO={feed:null,loading:false,err:'',pick:null,names:false,rec:false,days:14,scope:'b',stop:null,cancel:null,busy:false,url:'',blob:null,ext:'',name:'',data:null,assets:null,key:''};
function promoFeed(){if(PROMO.feed||PROMO.loading)return;PROMO.loading=true;
 fetch('/wins/feed',{cache:'no-store',credentials:'include'}).then(function(r){return r.json()}).then(function(d){PROMO.feed=(d&&d.posts)||[];if(d&&d.setup===false)PROMO.err=d.error||'Wins is not set up.'})
  .catch(function(){PROMO.feed=[];PROMO.err='Could not load community wins (they only load on the Cloudflare site).'}).then(function(){PROMO.loading=false;if(tab==='potd'&&sel.pvm==='promo')render()})}
function promoStats(){if(!HIST||!PROMO.rec)return null;var R=recordData(),from=addDays(cday(),-PROMO.days);
 var top={'A+':1,'A':1,'B+':1,'B':1},rows=R.rows.filter(function(r){return r.period!=='Map 1'&&r.day>=from&&(PROMO.scope!=='b'||top[r.grade])}),w=rows.filter(function(r){return r.hit}).length,ap=rows.filter(function(r){return r.grade==='A+'}),aw=ap.filter(function(r){return r.hit}).length;
 return rows.length?{w:w,l:rows.length-w,days:PROMO.days,label:PROMO.scope==='b'?'Picks graded B or better':'Every graded pick',ap:{w:aw,l:ap.length-aw}}:null}
function promoWins(){var F=PROMO.feed||[];if(!PROMO.feed)return [];if(!PROMO.pick)PROMO.pick=F.slice(0,3).map(function(p){return p.id});return F.filter(function(p){return PROMO.pick.indexOf(p.id)>-1}).slice(0,4)}
function promoData(){return{matches:(function(){var m={};DB.forEach(function(p){(p.logs||[]).forEach(function(l){if(l.mid!=null)m[l.mid]=1})});return Object.keys(m).length})(),stats:promoStats(),wins:promoWins(),showNames:PROMO.names}}
function promoCaption(){var st=promoStats();return '🎯 Glocky\'s Prop Grader: every CS2 prop on PrizePicks & Underdog, graded A+ to F'+(st?'\n📈 Last '+st.days+' days ('+st.label.toLowerCase()+'): '+st.w+'-'+st.l+' ('+Math.round(100*st.w/(st.w+st.l))+'%)':'')+'\n💸 Community wins from our members\n\nJoin VIP for access to the beta 🔒\n18+ · Not financial advice\n\n#CS2 #PrizePicks #Underdog #CSGO'}
function viewPromo(){promoFeed();var h='<div class="card"><h2>Promo video</h2><div class="muted">Admin only. A vertical ad (1080×1920) for X, TikTok, Reels and Shorts: what the app does, community wins you pick below, and the Join VIP ending.</div></div>';
 if(!window.GPPromo)return h+'<div class="card"><div class="warn">promo_video.js did not load. Reload the page.</div></div>';
 var F=PROMO.feed;if(F)promoWins();
 var opts='<label class="pr-opt"><input type="checkbox" data-act="prnames"'+(PROMO.names?' checked':'')+'> Show usernames on wins (off: "VIP member")</label>';
 
 var wins=!F?'<div class="muted">Loading community wins…</div>':!F.length?'<div class="muted">'+esc(PROMO.err||'No community wins posted yet. The video will skip that part.')+'</div>':
  '<div class="muted">Pick up to 4 (featured first). Only wins visible in the Wins tab are listed.</div>'+F.slice(0,24).map(function(p){var on=PROMO.pick.indexOf(p.id)>-1;
   return '<div class="item'+(on?' on':'')+'"><img class="pr-th" src="'+esc(p.image)+'" alt="" loading="lazy"><div><b>@'+esc(p.user||'member')+'</b>'+(p.featured?' <span class="pill">Featured</span>':'')+'<div class="muted">'+esc([p.payout,p.caption||p.picks].filter(Boolean).join(' · ').slice(0,90))+'</div></div><div class="item-side"><button class="'+(on?'b':'g')+'" data-act="prpick" data-id="'+esc(p.id)+'">'+(on?'In video':'Add')+'</button></div></div>'}).join('');
 return h+'<div class="grid c2"><div class="card"><h2>Video</h2><canvas id="promocv" class="potd-cv" width="1080" height="1920" aria-label="Promo video preview"></canvas><div id="promoact">'+promoActInner()+'</div></div><div class="card potd-pick"><h2>Options</h2>'+opts+'<h2 style="margin-top:12px">Community wins</h2>'+wins+'</div></div>'}
function promoActInner(){var h='';if(PROMO.busy)return '<div class="muted">Making the video… keep this tab open.</div><div class="pbar potd-bar"><i class="cash" style="width:0%"></i></div><div class="btns"><button class="g" data-act="prcancel">Cancel</button></div>';
 if(PROMO.verr)h+='<div class="warn">'+esc(PROMO.verr)+'</div>';
 h+='<div class="btns"><button class="b" data-act="prmake">'+(PROMO.url?'Make again':'Make video')+'</button><button class="g" data-act="prcap">Copy caption</button></div>';
 if(PROMO.url)h+='<div class="btns"><a class="potd-dl" href="'+PROMO.url+'" download="'+esc(PROMO.name)+'">⬇ Download .'+esc(PROMO.ext)+'</a>'+(navigator.canShare?'<button class="g" data-act="prshare">Share</button>':'')+'</div>';return h}
function promoAct(){var el=$('promoact');if(el)el.innerHTML=promoActInner()}
function promoStop(){if(PROMO.stop){PROMO.stop();PROMO.stop=null}if(PROMO.busy&&PROMO.cancel){PROMO.cancel();PROMO.busy=false;PROMO.cancel=null}}
function promoMount(){var cv=$('promocv');if(!cv||!window.GPPromo)return;if(PROMO.stop){PROMO.stop();PROMO.stop=null}var d=promoData(),key=JSON.stringify([d.stats,d.wins.map(function(w){return w.id}),d.showNames]);
 if(key!==PROMO.key){PROMO.key=key;if(PROMO.url)URL.revokeObjectURL(PROMO.url);PROMO.url='';PROMO.verr='';promoAct()}PROMO.data=d;PROMO.assets=null;
 GPPromo.load(d,function(A){if(!cv.isConnected||PROMO.data!==d)return;PROMO.assets=A;if(!PROMO.busy)PROMO.stop=GPPromo.preview(cv,d,A)})}
function promoMake(){var cv=$('promocv');if(!cv||PROMO.busy)return;if(!PROMO.assets){toast('Still loading pictures…');return}promoStop();if(PROMO.url){URL.revokeObjectURL(PROMO.url);PROMO.url=''}
 PROMO.verr='';PROMO.busy=true;promoAct();var d=PROMO.data;
 PROMO.cancel=GPPromo.record(cv,d,PROMO.assets,function(p){var b=document.querySelector('#promoact .potd-bar i');if(b)b.style.width=Math.round(p*100)+'%'},function(err,blob,ext){PROMO.busy=false;PROMO.cancel=null;
  if(err)PROMO.verr=err;else{PROMO.blob=blob;PROMO.ext=ext;PROMO.url=URL.createObjectURL(blob);PROMO.name='glocky-promo-'+cday()+'.'+ext;toast('Video ready')}
  promoAct();var c2=$('promocv');if(c2&&PROMO.data===d&&PROMO.assets)PROMO.stop=GPPromo.preview(c2,d,PROMO.assets)})}
function promoShare(){if(!PROMO.blob)return;var f=new File([PROMO.blob],PROMO.name,{type:PROMO.blob.type});if(navigator.canShare&&navigator.canShare({files:[f]}))navigator.share({files:[f],text:promoCaption()}).catch(function(){});else toast('Sharing files is not supported here. Use Download.')}
// Hook for the daily job (potd_auto.mjs): makes today's video with no clicks. Same admin gate as the tab.
// cb({none}) when no prop reaches minGrade, cb({error}) on failure, else cb({name,ext,b64,caption,pick}).
window.GPPotdAuto={ready:function(){return DB.length>0&&LINES.length>0&&shadowOK()},
 make:function(o,cb){o=o||{};if(!shadowOK()){cb({error:'admin only'});return}var min=GRANK[o.minGrade||'B']||5,day=cday(),all=potdCands(day),cs=all.filter(function(l){return (GRANK[l.g.grade]||0)>=min});
  if(!cs.length){cb({none:true,day:day,checked:all.length,best:all[0]?all[0].g.grade:''});return}
  var d=potdData(cs[0]);GPVideo.load(d,function(A){var cv=document.createElement('canvas');cv.style.cssText='position:fixed;left:-9999px;top:0;width:10px;height:10px';document.body.appendChild(cv);
   GPVideo.record(cv,d,A,function(){},function(err,blob,ext){cv.remove();if(err){cb({error:err});return}var r=new FileReader();
    r.onload=function(){cb({ext:ext,name:'glocky-potd-'+d.day+'-'+norm(d.player)+'.'+ext,b64:String(r.result).split(',')[1],caption:potdCaption(d),pick:{player:d.player,team:d.team,opp:d.opp,stat:d.statLabel,line:d.line,pick:d.pick,grade:d.grade,book:d.book,when:d.when}})};r.readAsDataURL(blob)},{bps:o.bps})})}};
function potdShare(){if(!POTD.blob)return;var f=new File([POTD.blob],POTD.name,{type:POTD.blob.type});if(!(navigator.canShare&&navigator.canShare({files:[f]}))){toast('Sharing files is not supported here. Use Download.');return}
 navigator.share({files:[f],text:potdCaption(POTD.data)}).then(function(){toast('Shared')}).catch(function(){})}
// ---- images (grade + translucent logo only). Font: Russo One (bold, sporty), loaded from Google Fonts; falls back to Impact.
var IMGFONT='"Russo One",Impact,"Arial Black",sans-serif';
(function(){try{var l=document.createElement('link');l.rel='stylesheet';l.href='https://fonts.googleapis.com/css2?family=Russo+One&display=swap';document.head.appendChild(l)}catch(e){}})();
function fontReady(cb){var done=false;function go(){if(!done){done=true;cb()}}setTimeout(go,1500);try{document.fonts.load('60px "Russo One"').then(go,go)}catch(e){go()}}
function img(kind,cb){fontReady(function(){var c=document.createElement('canvas');c.width=1080;c.height=1350;var x=c.getContext('2d');x.fillStyle='#0a0a0a';x.fillRect(0,0,1080,1350);x.strokeStyle='#00FF66';x.lineWidth=10;x.strokeRect(24,24,1032,1302);
 var im=new Image();im.onload=function(){x.globalAlpha=.12;var w=760,h=w*im.height/im.width;x.drawImage(im,(1080-w)/2,(1350-h)/2,w,h);x.globalAlpha=1;draw();cb(c)};im.onerror=function(){draw();cb(c)};im.src='assets/logo.png';
 function T(t,y,size,color,glow,maxW){x.font=size+'px '+IMGFONT;while(maxW&&size>20&&x.measureText(t).width>maxW){size-=2;x.font=size+'px '+IMGFONT}
  x.shadowColor=glow||'transparent';x.shadowBlur=glow?28:0;x.fillStyle=color;x.fillText(t,540,y);x.shadowBlur=0}
 function draw(){x.textAlign='center';if(kind.g){var g=kind.g,gc=g.grade==='A+'||g.grade==='A'||g.grade==='B+'||g.grade==='B'?'#00FF66':g.grade==='C+'||g.grade==='C'||g.grade==='D'?'#ffc53d':'#ff4d6d';
  T(g.player.toUpperCase(),190,70,'#fff','#00FF66',960);T(sname(g.stat,g.period).toUpperCase(),262,44,'#00FF66',null,960);T('LINE '+g.line+'  ·  PROJ '+g.proj,335,48,'#fff',null,960);
  T(g.grade,640,320,gc,gc,900);T(g.label.toUpperCase(),770,64,gc,null,960);
  T('OVER '+g.over+'/'+g.of+' LAST '+g.of+(g.opp?'  ·  VS '+g.opp.toUpperCase():''),850,36,'#c8cdd2',null,960)}
  else{slip.slice(0,8).forEach(function(s,i){T(s.player.toUpperCase()+' '+sname(s.stat,s.period).toUpperCase(),220+i*120,40,'#fff',null,960);T(s.pick+' '+s.line+(s.grade?'  ·  '+s.grade:''),282+i*120,50,s.pick==='UNDER'?'#ff4d6d':'#00FF66','rgba(0,255,102,.5)',960)})}
  T('GLOCKYS PROP GRADER',1290,40,'#00FF66','#00FF66',960)}})}
function showImg(url,blob,name){var old=document.getElementById('imgov');if(old)old.remove();
 var ov=document.createElement('div');ov.id='imgov';ov.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;z-index:100;background:rgba(0,0,0,.96);overflow:auto;-webkit-overflow-scrolling:touch;padding:16px;text-align:center';
 var im=document.createElement('img');im.src=url;im.alt=name;im.style.cssText='display:block;margin:0 auto 12px;max-width:100%;max-height:68vh;border-radius:12px;-webkit-touch-callout:default;-webkit-user-select:auto;user-select:auto';
 var hint=document.createElement('div');hint.textContent='Press and hold the image, then tap Save to Photos';hint.style.cssText='color:#c8cdd2;font:600 14px system-ui;margin-bottom:12px';
 var row=document.createElement('div');row.style.cssText='display:flex;gap:10px;justify-content:center;flex-wrap:wrap;padding-bottom:24px';
 function btn(t,green){var b=document.createElement('button');b.textContent=t;b.style.cssText='font:800 15px system-ui;padding:13px 22px;border-radius:12px;border:1px solid #00FF66;cursor:pointer;'+(green?'background:#00FF66;color:#000':'background:#111;color:#00FF66');return b}
 function close(){ov.remove();setTimeout(function(){URL.revokeObjectURL(url)},500)}
 var f=null;try{f=new File([blob],name,{type:'image/png'})}catch(e){}
 if(f&&navigator.canShare&&navigator.canShare({files:[f]})){var sb=btn('Share',true);sb.onclick=function(){navigator.share({files:[f]}).then(function(){toast('Shared')}).catch(function(){})};row.appendChild(sb)}
 var db=btn('Download',!row.children.length);db.onclick=function(){var a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();toast('If nothing saved, press and hold the image')};row.appendChild(db);
 var cb=btn('Close',false);cb.onclick=close;row.appendChild(cb);
 ov.appendChild(im);ov.appendChild(hint);ov.appendChild(row);document.body.appendChild(ov)}
function dl(c,name){c.toBlob(function(b){if(!b){toast('Could not build the image');return}showImg(URL.createObjectURL(b),b,name)},'image/png')}
function share(c,name){dl(c,name)}
function curGrade(){var g=gradeFor(sel.player,sel.team||'',sel.stat,parseFloat(sel.line),sel.opp,{book:sel.book||'PrizePicks',odds:sel.odds,period:sel.period,start:sel.start});return g&&!g.missing?g:null}
function addSlip(g){if(slip.some(function(s){return norm(s.player)===norm(g.player)&&s.stat===g.stat&&(s.period||'Maps 1-2')===(g.period||'Maps 1-2')})){toast('Already on slip');return}slip.push({player:g.player,team:g.team||'',opp:g.opp||'',stat:g.stat,line:g.line,pick:g.pick,grade:g.grade,book:g.book||'',period:g.period||'Maps 1-2'});save('gp_slip',slip);toast('Added '+g.player+' '+g.pick+' '+g.line)}
function slipGrade(s){var team=s.team||'',p=find(s.player,team);return gradeFor(s.player,team||(p&&p.team)||'',s.stat,parseFloat(s.line),s.opp||'',{book:s.book||'PrizePicks',period:s.period})}
function exportSlipCards(){if(!window.GPCards){toast('Cards are not loaded');return}var i=0,out=[];
 function next(){if(i>=slip.length){if(!out.length){toast('Could not build slip cards');return}showCards(out);return}
  var s=slip[i++],g=slipGrade(s);if(!g||g.missing){next();return}
  GPCards.img(g,function(c){out.push({c:c,name:'glocky-card-'+(s.player||'player').replace(/[^A-Za-z0-9]+/g,'-')+'.png'});next()})}
 next()}
function showCards(items){if(items.length===1){dl(items[0].c,items[0].name);return}
 var old=document.getElementById('imgov');if(old)old.remove();
 var ov=document.createElement('div');ov.id='imgov';ov.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;z-index:100;background:rgba(0,0,0,.96);overflow:auto;-webkit-overflow-scrolling:touch;padding:16px;text-align:center';
 var hint=document.createElement('div');hint.textContent='One trading card per slip prop. Press and hold a card to save it.';hint.style.cssText='color:#c8cdd2;font:600 14px system-ui;margin-bottom:12px';
 ov.appendChild(hint);
 var files=[],urls=[];
 function btn(t,green){var b=document.createElement('button');b.textContent=t;b.style.cssText='font:800 15px system-ui;padding:13px 22px;border-radius:12px;border:1px solid #00FF66;cursor:pointer;margin:4px;'+(green?'background:#00FF66;color:#000':'background:#111;color:#00FF66');return b}
 var pending=items.length;
 items.forEach(function(it,i){it.c.toBlob(function(b){var url=URL.createObjectURL(b);urls.push(url);var im=document.createElement('img');im.src=url;im.alt=it.name;im.style.cssText='display:block;margin:0 auto 14px;max-width:min(360px,92%);border-radius:12px';ov.insertBefore(im,ov.children[1]||null);
  try{files.push(new File([b],it.name,{type:'image/png'}))}catch(e){}
  if(--pending===0){var row=document.createElement('div');row.style.cssText='display:flex;gap:10px;justify-content:center;flex-wrap:wrap;padding:8px 0 24px;position:sticky;bottom:0;background:linear-gradient(#0000,#000 30%)';
   if(files.length&&navigator.canShare&&navigator.canShare({files:files})){var sb=btn('Share all',true);sb.onclick=function(){navigator.share({files:files}).then(function(){toast('Shared')}).catch(function(){})};row.appendChild(sb)}
   var db=btn('Download all',!row.children.length);db.onclick=function(){items.forEach(function(it2,j){var a=document.createElement('a');a.href=urls[j];a.download=it2.name;document.body.appendChild(a);a.click();a.remove()});toast('If nothing saved, press and hold a card')};row.appendChild(db);
   var cb=btn('Close',false);cb.onclick=function(){ov.remove();urls.forEach(function(u){setTimeout(function(){URL.revokeObjectURL(u)},500)})};row.appendChild(cb);
   ov.appendChild(row)}},'image/png')});
 document.body.appendChild(ov)}
function rp(l){if(l.g||String(l.player||'').indexOf('+')>=0)return '';var p=find(l.player,l.team);return p?p.name:''}
function openP(n){gpClose();sel.pl=n;sel.v='all';sel.o='';var r=recents().filter(function(x){return x!==n});r.unshift(n);save('gp_recent',r.slice(0,8));tab='players';render();window.scrollTo(0,0);toast('Stats for '+n)}
// ---- game props side panel: tap See props on a game and that match's lines slide in on the right
function gpClose(){var p=document.getElementById('gpanel');if(p){p.classList.remove('open');setTimeout(function(){var q=document.getElementById('gpanel');if(q&&!q.classList.contains('open'))q.remove()},250)}}
function gpItem(a){var l=a[0],i=a[1],g=l.g,started=l.start&&new Date(l.start).getTime()<NOW();
 return '<div class="item"><div><b>'+esc(l.player)+'</b> <span class="muted">'+esc(sname(l.stat,l.period))+(l.period==='Map 1'?' · Map 1':'')+(l.book?' · '+esc(l.book):'')+(started?' · started':'')+'</span><br><span class="muted">line </span><b>'+l.line+'</b>'+(g?'<span class="muted"> · proj '+g.proj+' · over '+g.over+'/'+g.of+'</span>':'<span class="muted"> · can\'t grade this one'+(rp(l)?', research him in the Players tab':'')+'</span>')+blowPropLine(g||{team:l.team,opp:l.opp,start:l.start},{start:l.start,team:l.team,opp:l.opp})+'</div><div class="item-side">'+(g?gradePill(g)+pickChance(g)+'<button class="g" data-act="lg" data-i="'+i+'">Grade</button> <button class="g" data-act="ladd" data-i="'+i+'">+ Slip</button>':(rp(l)?'<button class="g" data-act="plview" data-p="'+esc(rp(l))+'">Research</button>':'<button class="g" data-act="lg" data-i="'+i+'">Grade</button>'))+'</div></div>'}
function openGP(id){var g=null;GAMES.forEach(function(x){if(String(x.id)===String(id))g=x});if(!g){toast('Game not found');return}
 var all=allLines(),mine=[];all.forEach(function(l,i){if(teq(l.team,g.team1)||teq(l.team,g.team2))mine.push([l,i])});
 function side(t){return mine.filter(function(a){return teq(a[0].team,t)}).sort(function(a,b){return a[0].player.toLowerCase()<b[0].player.toLowerCase()?-1:a[0].player.toLowerCase()>b[0].player.toLowerCase()?1:(a[0].stat<b[0].stat?-1:1)})}
 var s1=side(g.team1),s2=side(g.team2),gr=mine.filter(function(a){return a[0].g}).length;
 var body='<div class="muted">'+esc(g.tournament||'')+evBadge(g)+' · '+esc(fmt(g.start))+(g.bo?' · Bo'+esc(g.bo):'')+'</div><div class="big" style="margin:4px 0 2px">'+esc(g.team1)+' <span class="vs">vs</span> '+esc(g.team2)+'</div>'+blowGameLine(g)+'<div class="muted" style="margin-bottom:8px">'+(isUp(g)?mine.length+' props · '+gr+' graded'+(mine.some(function(a){return a[0].period==='Map 1'})?' · Map 1':' · Maps 1-2'):'')+'</div>';
 var started=!isUp(g);
 if(started){body+='<div class="warn" style="margin-top:10px">'+(g.status==='finished'?'This game is finished, so props are closed.':'This game is already live, so props are closed.')+'</div>'}
 else if(!mine.length)body+=(emptyBoardHtml()||'<div class="warn">No props posted for this match yet. PrizePicks and Underdog usually post a few hours before the start, and this list updates about every hour.</div>');
 else body+=[[g.team1,s1],[g.team2,s2]].map(function(t){return '<h2 style="margin-top:12px">'+esc(t[0])+(rankOf(t[0])?' #'+rankOf(t[0]):'')+' · '+t[1].length+'</h2>'+(t[1].length?t[1].map(gpItem).join(''):'<div class="muted">No props for this team yet.</div>')}).join('');
 var old=document.getElementById('gpanel');if(old)old.remove();
 var el=document.createElement('div');el.id='gpanel';el.innerHTML='<div class="gp-bg" data-act="gpclose"></div><aside class="gp-panel" role="dialog" aria-label="Props for this game"><div class="gp-head"><b>Props</b><button class="g gp-x" data-act="gpclose" aria-label="Close">✕</button></div><div class="gp-body">'+body+'</div></aside>';
 document.body.appendChild(el);void el.offsetWidth;el.classList.add('open')}
document.addEventListener('keydown',function(e){if(e.key==='Escape')gpClose();else if((e.key==='Enter'||e.key===' ')&&e.target&&e.target.classList&&e.target.classList.contains('tap')){e.preventDefault();e.target.click()}});
// ---- actions
document.addEventListener('click',function(e){var b=e.target.closest('[data-act],[data-t]');
 if(b&&b.dataset.act==='navmore'){NAVMORE=!NAVMORE;nav();return}
 if(NAVMORE){NAVMORE=false;nav();if(!b)return}
 if(!b)return;
 if(b.dataset.t&&!b.dataset.act){go(b.dataset.t);return}
 var a=b.dataset.act,i=+b.dataset.i;
 if(a==='go')go(b.dataset.t);
 else if(a==='reload'){toast('Reloading…');boot()}
 else if(a==='gsub'){sel.gv=b.dataset.v;render();pollLive(true)}
 else if(a==='gf'){sel.gf=b.dataset.f;render()}
 else if(a==='gopen'){var gi=b.dataset.i;sel.gopen=String(sel.gopen)===gi?null:gi;sel.gcito=null;render();pollLive(true)}
 else if(a==='gcito'){sel.gcito=String(sel.gcito)===b.dataset.i?null:b.dataset.i;render()}
 else if(a==='watch'){var id=b.dataset.i,si=+b.dataset.s;if(sel.watch&&String(sel.watch.id)===String(id)&&+sel.watch.s===si)sel.watch=null;else sel.watch={id:id,s:si};render()}
 else if(a==='lview'){sel.lv=b.dataset.v;sel.lmore=1;render()}
 else if(a==='lday'){sel.ld=b.dataset.d;sel.lmore=1;render()}
 else if(a==='lbook'){sel.lb=b.dataset.b;sel.lmore=1;render()}
 else if(a==='lbest'){sel.lgr='best';sel.lmore=1;go('lines')}
 else if(a==='lgr'){sel.lgr=b.dataset.g;sel.lmore=1;render()}
 else if(a==='lper'){sel.lp=b.dataset.p;sel.lmore=1;render()}else if(a==='lmore'){sel.lmore=(sel.lmore||1)+1;render()}else if(a==='rall'){sel.rall=!sel.rall;render()}else if(a==='pmore'){sel.pmore=(sel.pmore||1)+1;render()}
 else if(a==='oplf'){var f=b.dataset.f;OPPF[f]=OPPF[f]?0:1;var box=b.closest('.opl'),gg=box&&OPPW[box.getAttribute('data-k')];if(gg)box.outerHTML=pdOpp(gg)}
 else if(a==='gtab'){sel.gtab=b.dataset.tab||'insights';var card=b.closest('.gresult');if(card){card.querySelectorAll('.gtabs [data-act="gtab"]').forEach(function(x){var on=x.dataset.tab===sel.gtab;x.classList.toggle('on',on);x.setAttribute('aria-selected',on?'true':'false')});card.querySelectorAll('.gview').forEach(function(x){x.classList.toggle('hide',x.getAttribute('data-gview')!==sel.gtab)})}else render()}
 else if(a==='rday'){sel.rd=b.dataset.d;render()}
 else if(a==='gamegrade'){openGP(b.dataset.i)}
 else if(a==='gpclose'){gpClose()}
 else if(a==='dsearch'){var nm=($('ds').value||'').trim(),pp=find(nm);if(!pp){toast('No player named "'+nm+'"');return}openP(pp.name)}
 else if(a==='plview'){openP(b.dataset.p)}
 else if(a==='rclear'){save('gp_recent',[]);render();toast('Search history cleared')}
 else if(a==='gameopen'){toast('Search a player to see his stats')}
 else if(a==='pclose'){sel.pl='';render();toast('Back to list')}
 else if(a==='pgrade'){var pp2=find(sel.pl);sel.start='';sel.player=pp2.name;sel.line=sel.stat==='hs'?(sel.l2||''):(sel.l1||'');sel.opp=sel.o||'';go('grader');toast('Loaded '+pp2.name+' in the grader')}
 else if(a==='pg'){sel.start='';sel.player=b.dataset.p;var p=find(sel.player);sel.opp='';go('grader');toast('Loaded '+sel.player+'. Enter a line')}
 else if(a==='grade'){var np=$('gp').value;if(np!==sel.player)sel.team='';if(np!==sel.player||$('go').value!==sel.opp)sel.start='';sel.player=np;sel.stat=$('gs').value;sel.line=$('gl').value;sel.opp=$('go').value;if($('gper'))sel.period=$('gper').value;var nb=$('gb')?$('gb').value:'PrizePicks';if(nb!==sel.book||String(parseFloat(sel.line))!==String(sel.oddsLine))sel.odds=null;sel.book=nb;sel.gtab='insights';render();toast('Graded')}
 else if(a==='gadd'){var g=curGrade();if(g)addSlip(g)}
 else if(a==='gimg'){var g2=curGrade();if(g2)(window.GPCards?GPCards.img:function(g,f){img({g:g},f)})(g2,function(c){dl(c,'glocky-card.png')})}
 else if(a==='gshare'){var g3=curGrade();if(g3)(window.GPCards?GPCards.img:function(g,f){img({g:g},f)})(g3,function(c){share(c,'glocky-card.png')})}
 else if(a==='madd'){var n=$('mp').value.trim(),l=parseFloat($('ml').value);if(!n||isNaN(l)){toast('Enter a player and a line');return}var p2=find(n);manual.push({player:p2?p2.name:n,team:p2?p2.team:'',stat:$('ms').value,line:l,opponent:$('mo').value,period:'Maps 1-2',src:'manual'});save('gp_manual',manual);render();toast('Line saved')}
 else if(a==='ldel'){manual.splice(i-LINES.length,1);save('gp_manual',manual);render();toast('Line removed')}
 else if(a==='pdbar'){var ch=b.closest('.pd-chart');if(ch){var cp=ch.querySelector('.pd-cap');if(cp)cp.innerHTML=b.getAttribute('data-cap')||'';ch.querySelectorAll('.pd-bc,.pd-xc').forEach(function(x){x.classList.toggle('sel',x.getAttribute('data-cap')===b.getAttribute('data-cap'))})}}
 else if(a==='lg'){var l2=allLines(b.dataset.raw==='1')[i];sel={player:l2.player,stat:l2.stat,line:String(l2.line),opp:l2.opp,team:l2.team,book:l2.book||'PrizePicks',odds:l2.odds,oddsLine:String(+l2.line),period:l2.period||'Maps 1-2',start:l2.start||'',gtab:'insights'};go('grader');toast('Loaded '+l2.player)}
 else if(a==='ladd'){var l3=allLines(b.dataset.raw==='1')[i];if(!l3.g){toast('Can\'t grade this one. Research the player in the Players tab');return}addSlip(l3.g);render()}
 else if(a==='auto'){var r=buildSlip(+b.dataset.n,b.dataset.m||'bal');if(!r.out.length){toast('No graded lines yet. Add lines first');return}slip=r.out;save('gp_slip',slip);render();toast(r.msg)}
 else if(a==='svar'){svar=b.dataset.v;render();toast(svar==='var'?'Variety on: each build is a new mix':'Best edges: always the biggest edges')}
 else if(a==='sskip'){if(!slip.length){toast('Build a slip first');return}slip.forEach(function(x){excl[norm(x.player)]=1});slip=[];save('gp_slip',slip);render();toast('Skipping those players. Build again')}
 else if(a==='sskipclr'){excl={};render();toast('Skips cleared')}
 else if(a==='sdel'){slip.splice(i,1);save('gp_slip',slip);render();toast('Removed')}
 else if(a==='sclear'){slip=[];save('gp_slip',slip);render();toast('Slip cleared')}
 else if(a==='scopy'){var t=slip.map(function(s){return s.player+' '+sname(s.stat,s.period)+' '+s.pick+' '+s.line}).join('\n');(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){toast('Copied')}).catch(function(){toast('Copy not allowed here')})}
 else if(a==='sbook'){sbook=b.dataset.b;try{localStorage.setItem('gp_sbook',sbook)}catch(e){}render();toast(sbook==='all'?'Auto slips: all books':'Auto slips: '+BOOKN[sbook]+' only')}
 else if(a==='sud'){window.open('https://underdogfantasy.com/pick-em','_blank','noopener');toast('Opening Underdog. Enter your picks there')}
 else if(a==='spp'){window.open('https://app.prizepicks.com','_blank','noopener');toast('Opening PrizePicks. Enter your picks there')}
 else if(a==='simg'||a==='sshare'){if(!slip.length){toast('Slip is empty');return}exportSlipCards()}
 else if(a==='slipgrade'){slipGradeNow()}
 else if(a==='slipclear'){slipReset();render();toast('Slip reader cleared')}
 else if(a==='slipadd'){var rr=slipUI.results&&slipUI.results.results&&slipUI.results.results[i];if(!rr){toast('Grade the slip first');return}var gp=slipClientGrade(rr.pick||{});if(!gp){toast('Can\'t add this pick');return}addSlip(gp)}
 else if(a==='pday'){sel.pday=b.dataset.d;sel.pidx=0;render()}
 else if(a==='pidx'){if(POTD.busy){toast('Wait for the video to finish');return}sel.pidx=i;render()}
 else if(a==='potdmake')potdMake();
 else if(a==='pvm'){if(POTD.busy||PROMO.busy){toast('Wait for the video to finish');return}sel.pvm=b.dataset.v;render()}
 else if(a==='prdays'){if(PROMO.busy)return;PROMO.days=+b.dataset.d;render()}
 else if(a==='prpick'){if(PROMO.busy)return;var id=b.dataset.id,k=PROMO.pick.indexOf(id);if(k>-1)PROMO.pick.splice(k,1);else if(PROMO.pick.length>=4){toast('Up to 4 wins');return}else PROMO.pick.push(id);render()}
 else if(a==='prrec'){if(PROMO.busy){b.checked=PROMO.rec;return}PROMO.rec=!!b.checked;render()}
 else if(a==='prnames'){if(PROMO.busy){b.checked=PROMO.names;return}PROMO.names=!!b.checked;render()}
 else if(a==='prscope'){if(PROMO.busy)return;PROMO.scope=b.dataset.v;render()}
 else if(a==='prmake')promoMake();
 else if(a==='prcancel'){promoStop();promoAct();promoMount()}
 else if(a==='prshare')promoShare();
 else if(a==='prcap'){(navigator.clipboard?navigator.clipboard.writeText(promoCaption()):Promise.reject()).then(function(){toast('Caption copied')}).catch(function(){toast('Copy not allowed here')})}
 else if(a==='potdcancel'){if(POTD.cancel)POTD.cancel();POTD.busy=false;POTD.cancel=null;potdAct();potdMount()}
 else if(a==='potdshare')potdShare();
 else if(a==='potdcap'){(navigator.clipboard?navigator.clipboard.writeText(potdCaption(POTD.data)):Promise.reject()).then(function(){toast('Caption copied')}).catch(function(){toast('Copy not allowed here')})}
 else if(a==='slipto'){go('grader');var el=$('slipreader');if(el)setTimeout(function(){el.scrollIntoView({block:'start'})},50)}
});
document.addEventListener('input',function(e){if(e.target.id==='pq'){sel.q=e.target.value;sel.pmore=1;var pos=e.target.selectionStart;render();var n=$('pq');n.focus();n.setSelectionRange(pos,pos)}});
document.addEventListener('change',function(e){var i=e.target.id,m={pt:'tm',pn:'n',pv:'v',po:'o',pl1:'l1',pl2:'l2'};if(m[i]){sel[m[i]]=e.target.value;render();toast('Updated')}else if(i==='slipfile'||i==='aislip'){var f=e.target.files&&e.target.files[0];if(f){var nm=f.name||'image';if(i==='slipfile'){slipUI.fileName=nm;var sf=$('slipfname');if(sf){sf.textContent=nm;sf.classList.remove('hide')}}else{var af=$('aifname');if(af){af.textContent=nm;af.classList.remove('hide')}}if(i==='aislip')chatSlipFile(f);else slipReadFile(f)}e.target.value=''}});
// ---- data
// admin key: open the site once as  /#admin=YOURKEY  to unlock the Track record on this device ( #admin=off removes it )
(function(){try{var m=/admin=([^&]*)/.exec(location.hash||'');if(m){var k=decodeURIComponent(m[1]);if(k==='off')localStorage.removeItem('gp_admin');else localStorage.setItem('gp_admin',k);history.replaceState(null,'',location.pathname+location.search)}}catch(e){}})();
function adminKey(){try{return localStorage.getItem('gp_admin')||''}catch(e){return ''}}
function getJSON(u){var o={};if((u==='lines_history.json'||u==='tune_report.json')&&adminKey())o={headers:{'X-Admin-Key':adminKey()}};o.cache='no-cache';return fetch(u,o).then(function(r){if(r.status===401&&u!=='lines_history.json'&&u!=='tune_report.json'){location.href='/login?next='+encodeURIComponent(location.pathname);throw 0}if(!r.ok)throw 0;return r.json()})}
var FEED_V=0;function applyFeeds(g,l,h,p){FEED_V++;movesLoad();
 if(g){GAMES=(g.games||[]).filter(function(x){return x.start}).sort(function(a,b){return a.start<b.start?-1:1});META.games_iso=g.updated||'';META.games_at=(g.updated&&g.updated.indexOf('T')>-1)?fmt(g.updated):(g.updated||'')}
 if(l){LINES_FEED=l;LINES=l.lines||[];META.lines_at=l.observed_at?fmt(l.observed_at):(l.fetched_at?fmt(l.fetched_at):'')}
 if(h&&h.entries)HIST=h.entries;if(p&&p.entries)PREG=p.entries}
function feeds(){return Promise.all([getJSON('games.json').catch(function(){return null}),getJSON('lines.json').catch(function(){return null}),Promise.resolve(null),HIST?Promise.resolve(null):getJSON('pregame.json').catch(function(){return null})])}
// Admin pick history (about 25 MB): never blocks the first screen; reloaded only when the lines feed has changed
// (the hourly lines job writes both), not every minute.
var HIST_FOR=null,HIST_BUSY=false;
function histLoad(){if(HIST_BUSY)return;var want=(LINES_FEED&&(LINES_FEED.observed_at||LINES_FEED.fetched_at))||'x';if(HIST_FOR===want)return;HIST_BUSY=true;
 getJSON('lines_history.json').then(function(h){HIST_BUSY=false;HIST_FOR=want;if(h&&h.entries){HIST=h.entries;if(!document.getElementById('imgov'))render();getJSON('tune_report.json').then(function(t){TUNE=t;if(tab==='dash')render()}).catch(function(){})}}).catch(function(){HIST_BUSY=false;HIST_FOR=want})}
function boot(){Promise.all([getJSON('players.json'),feeds(),getJSON('team_strength.json').catch(function(){return null}),getJSON('roles.json').catch(function(){return null}),getJSON('players_cito.json').catch(function(){return null}),getJSON('cito_odds.json').catch(function(){return null})]).then(function(r){
 ODDS_CITO=(r[5]&&r[5].rows)||null;
 STRENGTH=r[2]||null;ROLES=(r[3]&&r[3].roles)||{};ROLES_N={};Object.keys(ROLES).forEach(function(k){ROLES_N[rkey(k)]=ROLES[k]});MCTX=null;r[0]=GPModel.decodePlayers(r[0])||{};DB=mergeCito(r[0].players||[],r[4]);RANK=r[0].ranks||{};META.updated=r[0].updated||'';applyFeeds(r[1][0],r[1][1],r[1][2],r[1][3]);render();oppLinesLoad();histLoad();
 }).catch(function(){$('main').innerHTML='<div class="card"><div class="warn">Could not load players.json. Open this from the hosted site.</div></div>';nav()})}
setInterval(function(){if(document.hidden||!DB.length)return;var ae=document.activeElement;if(ae&&/INPUT|SELECT|TEXTAREA/.test(ae.tagName))return;if(['games','lines','dash'].indexOf(tab)<0)return;
 feeds().then(function(r){applyFeeds(r[0],r[1],r[2],r[3]);if(!document.getElementById('imgov'))render();if(tab==='games')pollLive(true);histLoad()})},60000);
setInterval(function(){pollCito()},5000);
// ---- Ask Glocky: questions go to /ai/ask. The Worker looks up facts in our data and grades
// lines with the same v1e math as the Grader. Gemini only phrases the reply. The chat renders
// the current Grader trading card (GPCards.html) when a grade comes back.
var chatLog=[],chatBusy=false;
function chatSlipFile(file){
 if(chatBusy||!file)return;
 chatBusy=true;var wait=addMsg('a','Reading your slip...');
 prepareSlipImage(file,function(err,out){
  if(err||!out||!out.dataUrl){chatBusy=false;fillAssistant(wait,err||'Could not read that file.',null);return}
  fetch('/ai/slip/read',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({image:out.dataUrl,mime:out.mime||'image/jpeg'})})
   .then(function(r){return r.json().catch(function(){return{}}).then(function(d){return{ok:r.ok,status:r.status,d:d}})})
   .then(function(x){
     var a;
     if(x.status===401)a='Please sign in to use the slip reader.';
     else if(x.d&&x.d.error&&!(x.ok&&x.d.picks&&x.d.picks.length))a=slipErrText(x.d);
     else if(x.ok&&x.d&&x.d.picks&&x.d.picks.length){
       slipApplyRead(x.d);
       var lines=x.d.picks.map(function(p){return (p.player||'?')+' '+(p.side||'')+' '+(p.line!=null?p.line:'')+' '+(p.stat==='hs'?'headshots':'kills')+' '+(p.period||'')});
       a='I found '+x.d.picks.length+' pick'+(x.d.picks.length===1?'':'s')+' on this slip:\n'+lines.join('\n')+'\n\nYou can fix any misreads on the Grader tab, then grade the slip.';
     }else a=slipErrText(x.d,'We couldn\'t read that image. Try a clearer screenshot of a CS2 slip.');
     fillAssistant(wait,String(a).replace(/^\s*glocky says[:\-\s]*/i,''),null);
     if(x.ok&&x.d&&x.d.picks&&x.d.picks.length){
       var btn=document.createElement('button');btn.type='button';btn.className='b';btn.setAttribute('data-act','slipto');btn.textContent='Review on Grader';
       wait.appendChild(btn);
     }
   })
   .catch(function(){fillAssistant(wait,'Could not reach Glocky. Check your connection and try again.',null)})
   .then(function(){chatBusy=false;scrollChat(wait)});
 });
}

function chatUI(){if($('aibtn'))return;
 var b=document.createElement('button');b.id='aibtn';b.type='button';b.textContent='Ask Glocky';document.body.appendChild(b);
 var p=document.createElement('div');p.id='aipanel';p.className='hide';
 p.innerHTML='<div class="aih"><b>Ask Glocky</b><button type="button" id="aix" aria-label="Close">✕</button></div><div id="aimsgs"></div><div class="aif"><label class="aiup" title="Upload image"><input type="file" id="aislip" class="slip-file" accept="image/png,image/jpeg,image/webp,image/*" aria-label="Upload image"><span class="slip-up-txt">Upload image</span></label><span class="slip-fname muted hide" id="aifname"></span><input id="aiq" placeholder="e.g. What is EliGE\'s HS% on LAN?" maxlength="400" autocomplete="off"><button type="button" id="ais">Send</button></div>';
 document.body.appendChild(p);
 function show(){p.classList.toggle('hide');document.body.classList.toggle('aipanel-open',!p.classList.contains('hide'));if(!p.classList.contains('hide')){if(!chatLog.length)addMsg('a',"Ask me about our players and teams — for example EliGE's headshot percentage on LAN, a team's VRS rank, or 'EliGE over 35.5 kills maps 1-2?'. I only answer from Glocky's data, and I'll grade a line with the same math as the Grader.");$('aiq').focus()}}
 b.onclick=show;$('aix').onclick=show;
 $('ais').onclick=send;$('aiq').addEventListener('keydown',function(e){if(e.key==='Enter')send()})}
function addMsg(who,text){var d=document.createElement('div');d.className='aim '+who;if(who==='a'){var h=document.createElement('div');h.className='aisay';h.textContent='Glocky says';var tx=document.createElement('div');tx.className='aitxt';tx.textContent=text;d.appendChild(h);d.appendChild(tx)}else d.textContent=text;var m=$('aimsgs');m.appendChild(d);m.scrollTop=m.scrollHeight;return d}
function fillAssistant(el,text,grade){
 el.innerHTML='';
 var h=document.createElement('div');h.className='aisay';h.textContent='Glocky says';
 var tx=document.createElement('div');tx.className='aitxt';tx.textContent=text;
 el.appendChild(h);el.appendChild(tx);
 if(grade&&grade.player&&typeof gradeFor==='function'){
  try{
   var g=gradeFor(grade.player,grade.team,grade.stat,grade.line,grade.opp,{book:grade.book,odds:grade.odds,period:grade.period,start:grade.start});
   if(g&&!g.missing&&window.GPCards){var wrap=document.createElement('div');wrap.className='aicard';wrap.innerHTML=GPCards.html(g);el.appendChild(wrap)}
  }catch(e){}
 }
 scrollChat(el);
}
function scrollChat(el){var m=$('aimsgs');if(!m)return;if(el){var top=el.offsetTop-8;m.scrollTop=Math.max(0,top)}else m.scrollTop=m.scrollHeight}
function send(){if(chatBusy)return;var inp=$('aiq'),q=(inp.value||'').trim();if(!q)return;inp.value='';addMsg('u',q);
 chatBusy=true;var wait=addMsg('a','Thinking...');
 var hist=chatLog.slice(-6);
 fetch('/ai/ask',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q,history:hist})})
  .then(function(r){return r.json().catch(function(){return{}}).then(function(d){return{ok:r.ok,status:r.status,d:d}})})
  .then(function(x){
    var a;
    if(x.status===503&&x.d&&x.d.error)a=x.d.error;
    else if(x.status===401)a='Please sign in to ask Glocky.';
    else if(x.status===429&&x.d&&x.d.error)a=x.d.error;
    else if(x.ok&&x.d&&x.d.answer)a=x.d.answer;
    else a=(x.d&&x.d.error)||'Something went wrong. Try again.';
    a=String(a).replace(/^\s*glocky says[:\-\s]*/i,'');
    fillAssistant(wait,a,x.ok&&x.d?x.d.grade:null);
    if(x.ok&&x.d&&x.d.answer)chatLog.push({role:'user',content:q},{role:'assistant',content:a});
  })
  .catch(function(){fillAssistant(wait,'Could not reach Glocky. Check your connection and try again.',null)})
  .then(function(){chatBusy=false;scrollChat(wait)})}
nav();boot();chatUI();
document.addEventListener('gp-photos',function(){if(tab==='grader')render()});
})();

