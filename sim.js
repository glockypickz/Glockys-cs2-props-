// Game simulator for the admin NBA and Hockey tabs. Team ratings come from the last 45 days of scores (adjusted for who they played), then the game is played 10,000 times.
// Backtested on games it had not seen: NBA picked the winner in 67% of 1,158 games with honest chances, hockey only 56% of 452. Players being out did not improve NBA win chances, so it is not counted.
(function(root){
 var CF={nba:{pull:8,home:1.8,min:8},nhl:{pull:20,home:.15,min:8}},N=10000;
 // games: [home, away, home score, away score]
 function rate(games,cf){var n={},o={},d={},mu=0,h=cf.home/2,k,t;games.forEach(function(g){mu+=g[2]+g[3];[0,1].forEach(function(i){n[g[i]]=(n[g[i]]||0)+1;o[g[i]]=d[g[i]]=0})});mu/=2*games.length||1;
  for(k=0;k<12;k++){var so={},sd={};for(t in n)so[t]=sd[t]=0;games.forEach(function(g){var H=g[2]-mu-h,A=g[3]-mu+h;so[g[0]]+=H-d[g[1]];so[g[1]]+=A-d[g[0]];sd[g[1]]+=H-o[g[0]];sd[g[0]]+=A-o[g[1]]});for(t in n){o[t]=.5*o[t]+.5*so[t]/(n[t]+cf.pull);d[t]=.5*d[t]+.5*sd[t]/(n[t]+cf.pull)}}
  return {mu:mu,n:n,o:o,d:d}}
 function means(kind,games,away,home){var cf=CF[kind],R=rate(games,cf);if(!(R.n[away]>=cf.min)||!(R.n[home]>=cf.min))return null;return [R.mu-cf.home/2+R.o[away]+R.d[home],R.mu+cf.home/2+R.o[home]+R.d[away]]}
 function rng(seed){var s=seed>>>0;return function(){s=(s+0x6D2B79F5)>>>0;var t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
 function hash(x){var h=2166136261;String(x).split('').forEach(function(c){h=Math.imul(h^c.charCodeAt(0),16777619)});return h>>>0}
 function tools(seed){var U=rng(seed),Z=function(){return Math.sqrt(-2*Math.log(1-U()))*Math.cos(2*Math.PI*U())},P=function(m){if(!(m>0))return 0;if(m>40)return Math.max(0,Math.round(m+Math.sqrt(m)*Z()));var k=0,p=Math.exp(-m),c=p,u=U();while(u>c&&k<200){k++;p*=m/k;c+=p}return k},
  G=function(a){if(a<1)return G(a+1)*Math.pow(1-U(),1/a);var d=a-1/3,c=1/Math.sqrt(9*d),z,v;for(;;){z=Z();v=Math.pow(1+c*z,3);if(v>0&&Math.log(1-U())<z*z/2+d-d*v+d*Math.log(v))return d*v}};return {U:U,Z:Z,P:P,G:G}}
 function pct(a,q){return a[Math.min(a.length-1,Math.floor(q*a.length))]}
 // m: expected [away, home] score
 function play(kind,m,seed){var T=tools(seed),i,a,h,w=0,sa=0,sh=0,M=[],O=[],ot=0,last;
  for(i=0;i<N;i++){if(kind==='nba'){var t=m[0]+m[1]+19.2*T.Z(),x=m[1]-m[0]+14.8*T.Z();a=Math.round((t-x)/2);h=Math.round((t+x)/2);if(a===h)ot++;while(a===h){a+=Math.max(2,Math.round(11+4*T.Z()));h+=Math.max(2,Math.round(11+4*T.Z()))}}
   else{a=T.P(m[0]);h=T.P(m[1]);if(a===h){ot++;if(T.U()<m[1]/(m[0]+m[1]))h++;else a++}}
   if(h>a)w++;sa+=a;sh+=h;M.push(h-a);O.push(a+h);last=[a,h]}
  O.sort(function(p,q){return p-q});return {win:[1-w/N,w/N],avg:[sa/N,sh/N],margins:M,total:[pct(O,.1),pct(O,.5),pct(O,.9)],last:last,n:N}}
 // points, rebounds, assists for one player; a shared swing in his minutes ties the three together
 function player(p,seed){var T=tools(seed),mv=.03,D=function(m,f){f=Math.max(1.02,f-m*mv);return m>0?T.P(T.G(m/(f-1))*(f-1)):0},A=[[],[],[]],dd=0,i;for(i=0;i<N;i++){var c=T.G(1/mv)*mv,x=[D(p.pts*c,2.8),D(p.reb*c,1.27),D(p.ast*c,1.17)];x.forEach(function(v,k){A[k].push(v)});if((x[0]>9)+(x[1]>9)+(x[2]>9)>1)dd++}
  return {r:A.map(function(a){a.sort(function(p,q){return p-q});return [pct(a,.1),pct(a,.5),pct(a,.9)]}),dd:dd/N}}
 var BK={nba:[[1,5],[6,10],[11,20],[21,999]],nhl:[[1,1],[2,2],[3,3],[4,99]]};
 // t: [{ab, name, color}] away then home
 function html(kind,s,t,attr){var P=function(v){return Math.round(100*v)+'%'},B=BK[kind],mx=0,rows=[1,0].map(function(side){return B.map(function(b){var c=s.margins.filter(function(m){var v=side?m:-m;return v>=b[0]&&v<=b[1]}).length/s.n;mx=Math.max(mx,c);return [side,b,c]})}),lab=function(b){return b[1]>90?b[0]+'+':b[0]===b[1]?''+b[0]:b[0]+'–'+b[1]},fav=s.win[0]>s.win[1]?0:1,w=[Math.round(100*s.win[0])];w[1]=100-w[0];
  var bars=function(R){return R.map(function(r){return '<div class="sm-r"><span>'+t[r[0]].ab+' by '+lab(r[1])+'</span><i><u style="width:'+(100*r[2]/mx).toFixed(1)+'%;background:'+t[r[0]].color+'"></u></i><b>'+P(r[2])+'</b></div>'}).join('')};
  return '<div class="card sm-c"><h2>Who wins</h2><div class="sm-w">'+[0,1].map(function(i){return '<div'+(i===fav?' class="on"':'')+'><b>'+w[i]+'%</b><span>'+t[i].ab+'</span></div>'}).join('')+'</div><div class="sm-b" role="img" aria-label="'+t[0].ab+' '+w[0]+'%, '+t[1].ab+' '+w[1]+'%"><i style="width:'+w[0]+'%;background:'+t[0].color+'"></i><i style="background:'+t[1].color+'"></i></div>'
   +'<dl class="hk-why"><div><dt>Average score</dt><dd>'+[0,1].map(function(i){return t[i].ab+' '+s.avg[i].toFixed(kind==='nba'?0:1)}).join(', ')+'</dd></div><div><dt>Total '+(kind==='nba'?'points':'goals')+', most games</dt><dd>'+s.total[0]+' to '+s.total[2]+'</dd></div>'+(kind==='nba'?'<div><dt>Decided by 15 or more</dt><dd>'+P(s.margins.filter(function(m){return Math.abs(m)>=15}).length/s.n)+'</dd></div>':'')+'<div><dt>One simulated game</dt><dd>'+t[0].ab+' '+s.last[0]+', '+t[1].ab+' '+s.last[1]+'</dd></div></dl><button type="button" class="sm-go" '+attr+'>Simulate 10,000 more</button></div>'
   +'<div class="card"><h2>Winning margin</h2>'+bars(rows[1].slice().reverse())+'<hr class="sm-h">'+bars(rows[0])+'</div><div class="muted tn-note">'+(kind==='nba'?'Uses each team\'s scores from the last 45 days. In testing it picked 67% of NBA winners. Injuries are not counted in the win chance.':'Uses each team\'s scores from the last 45 days. Hockey is close to a coin flip: in testing it picked only 56% of winners. Goalies and injuries are not counted.')+'</div>'}
 var api={rate:rate,means:means,play:play,player:player,html:html,hash:hash};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.GPSim=api})(typeof window!=='undefined'?window:globalThis);
