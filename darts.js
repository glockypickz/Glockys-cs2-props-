// Darts tab (admin only): paste Dartslytics widget code, saved on the server through /admin/darts (darts_api.js).
(function(root){
 var S={list:null,err:'',busy:false,msg:''},hdr=function(){return {}};
 function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
 function okUrl(u){try{var x=new URL(String(u||'').trim());return x.protocol==='https:'&&!x.username&&!x.port&&/^(?:[a-z0-9-]+\.)*dartslytics\.com$/.test(x.hostname)?x.href:''}catch(e){return ''}}
 // Pasted text -> {src,h} (iframe or plain link), {code} (script embed) or {error}
 function parse(t){t=String(t||'').trim();if(!t)return {error:'Paste a widget code or link first'};
  if(/^(?:https?:)?\/\//i.test(t)&&!/[<\s]/.test(t)){var l=okUrl(t.replace(/^\/\//,'https://').replace(/^http:/i,'https:'));return l?{src:l}:{error:'That link is not from dartslytics.com'}}
  if(!/dartslytics\.com/i.test(t))return {error:'That code is not from dartslytics.com'};
  if(/<script/i.test(t))return t.length>6000?{error:'That code is too long'}:{code:t};
  var f=t.match(/<iframe\b[^>]*>/i);if(!f)return {error:'No widget found. Copy the whole embed code (it has <iframe or <script in it)'};
  var s=f[0].match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i),u=okUrl(s&&(s[1]||s[2]||s[3]||'').replace(/&amp;/g,'&').replace(/^\/\//,'https://'));
  if(!u)return {error:'That widget is not from dartslytics.com'};
  var h=f[0].match(/\bheight\s*[=:]\s*["']?(\d{2,4})(?!\d|%)/i);return {src:u,h:h?+h[1]:0}}
 function frame(w){var a=' title="'+esc(w.title||'Darts widget')+'" loading="lazy" style="height:'+w.h+'px"';
  // script embeds get no same-origin access, so pasted code can never reach the admin login
  return w.src?'<iframe'+a+' sandbox="allow-scripts allow-same-origin allow-popups allow-forms" src="'+esc(w.src)+'"></iframe>'
   :'<iframe'+a+' sandbox="allow-scripts allow-popups allow-forms" srcdoc="'+esc('<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0;background:#050807;color:#d7ffe3;font-family:sans-serif}</style>'+w.code)+'"></iframe>'}
 function card(w,i,n){var b=function(d,t,l,off){return '<button type="button" class="g" data-dw="'+d+'" data-id="'+esc(w.id)+'" aria-label="'+l+'"'+(off?' disabled':'')+'>'+t+'</button>'};
  return '<div class="card dw" data-w="'+esc(w.id)+'"><h2>'+esc(w.title||'Darts widget')+'</h2>'+frame(w)+'<div class="dw-ctl">'+b('up','↑','Move up',i===0)+b('down','↓','Move down',i===n-1)+b('short','Shorter','Make shorter')+b('tall','Taller','Make taller')+b('del','Remove','Remove widget')+'</div></div>'}
 function add(){return '<div class="card"><h2>Add a darts widget</h2><div class="muted">Admin only. Copy a widget\'s embed code or link from <a href="https://dartslytics.com/widgets" target="_blank" rel="noopener">dartslytics.com/widgets</a> and paste it here.</div>'
  +'<label for="dw-t">Name</label><input id="dw-t" maxlength="60" placeholder="e.g. 180s leaders"><label for="dw-c">Widget code or link</label><textarea id="dw-c" rows="4" placeholder="&lt;iframe src=&quot;https://dartslytics.com/...&quot;&gt;"></textarea>'
  +'<div class="btns"><button type="button" class="b" data-dw="add">Add widget</button></div><div id="dw-msg" class="muted" role="status"></div></div>'}
 function html(){return '<div id="darts-root">'+add()+'<div id="dw-list">'+listHtml()+'</div></div>'}
 function listHtml(){if(S.err)return '<div class="card"><div class="warn">'+esc(S.err)+'</div></div>';if(!S.list)return '<div class="card"><div class="muted">Loading your widgets…</div></div>';
  return S.list.length?S.list.map(function(w,i){return card(w,i,S.list.length)}).join(''):'<div class="card"><div class="muted">No widgets yet. The first one you add shows up here.</div></div>'}
 function draw(){var e=document.getElementById('dw-list');if(e)e.innerHTML=listHtml()}
 function say(m){S.msg=m;var e=document.getElementById('dw-msg');if(e)e.textContent=m}
 function call(method,body){var h=hdr();if(body)h['Content-Type']='application/json';return fetch('/admin/darts',{method:method,headers:h,cache:'no-store',credentials:'same-origin',body:body?JSON.stringify(body):undefined}).then(function(r){return r.json().catch(function(){return {}}).then(function(d){if(!r.ok)throw new Error(d.error||'Could not reach the server');return d})})}
 function load(){call('GET').then(function(d){S.list=d.widgets||[];S.err='';draw()}).catch(function(e){S.err='Could not load your widgets: '+e.message;draw()})}
 // Saves first, then updates only what changed on screen, so the other widgets do not reload
 function save(next,done,ok){if(S.busy)return;S.busy=true;say('Saving…');call('PUT',{widgets:next}).then(function(d){S.list=d.widgets;done();say(ok)}).catch(function(e){say('Not saved: '+e.message)}).then(function(){S.busy=false})}
 function click(ev){var b=ev.target.closest&&ev.target.closest('[data-dw]');if(!b||S.busy)return;var a=b.getAttribute('data-dw'),L=(S.list||[]).slice(),i=L.map(function(w){return w.id}).indexOf(b.getAttribute('data-id'));
  if(a==='add'){if(!S.list){say('Your widgets have not loaded yet');return}var c=document.getElementById('dw-c'),t=document.getElementById('dw-t'),p=parse(c.value);if(p.error){say(p.error);return}
   if(L.length>=30){say('30 widgets is the limit');return}
   var w={id:Date.now().toString(36),title:t.value.trim()||'Darts widget',h:p.h||480};if(p.src)w.src=p.src;else w.code=p.code;
   save(L.concat([w]),function(){c.value='';t.value='';var e=document.getElementById('dw-list');if(L.length&&e){e.insertAdjacentHTML('beforeend',card(S.list[L.length],L.length,L.length+1));arrows()}else draw()},'Added');return}
  if(i<0)return;var el=b.closest('.dw');
  if(a==='del'){if(!confirm('Remove "'+(L[i].title||'this widget')+'"?'))return;L.splice(i,1);save(L,function(){if(L.length)el.remove();else draw();arrows()},'Removed')}
  else if(a==='short'||a==='tall'){var h=Math.min(2000,Math.max(160,L[i].h+(a==='tall'?120:-120)));L[i]=Object.assign({},L[i],{h:h});save(L,function(){el.querySelector('iframe').style.height=h+'px'},'Saved')}
  else{var j=a==='up'?i-1:i+1;if(j<0||j>=L.length)return;var x=L[i];L[i]=L[j];L[j]=x;save(L,draw,'Moved')}}
 function arrows(){var c=document.querySelectorAll('#dw-list .dw');c.forEach(function(e,i){e.querySelector('[data-dw="up"]').disabled=i===0;e.querySelector('[data-dw="down"]').disabled=i===c.length-1})}
 function mount(headers){hdr=headers||hdr;var r=document.getElementById('darts-root');if(r)r.addEventListener('click',click);load()}
 var api={html:html,mount:mount,parse:parse,frame:frame};root.GPDarts=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
