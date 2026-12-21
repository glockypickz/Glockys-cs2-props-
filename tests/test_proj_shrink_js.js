// model.js PROJ_SHRINK on grade(): shrunk projection drives pick/letter; o.shrink overrides (1 = off). Hermetic, local files.
const assert=require('assert'),fs=require('fs'),path=require('path');
const M=require(path.join(__dirname,'..','model.js'));
assert.ok(M.PROJ_SHRINK>=0.90&&M.PROJ_SHRINK<=1.00);assert.strictEqual(M.VERSION,'v1f');
const d=M.decodePlayers(JSON.parse(fs.readFileSync(path.join(__dirname,'..','players.json'),'utf8')));
const ctx=M.build(d.players,null,null,d.ranks||{});
let n=0;const K=M.PROJ_SHRINK*M.KILLS_LOW_LIFT;   // a 30.5 kill line is under HIGH_LINE_AT
d.players.filter(p=>(p.logs||[]).length>=10).slice(0,15).forEach(p=>{
 const a=M.grade(ctx,p,'kills',30.5,'',{before:'9999'}),b=M.grade(ctx,p,'kills',30.5,'',{before:'9999',shrink:1});
 if(!a)return;n++;
 assert.ok(Math.abs(a.shrink-K)<1e-9);assert.strictEqual(b.shrink,1);assert.strictEqual(a.projRaw,b.proj);
 assert.ok(Math.abs(a.proj-b.proj*K)<=0.11);
 const c=M.v1Result({P:M.PARAMS},a.projRaw*K,30.5,'kills',undefined,undefined,[],undefined,1);
 if(Math.abs(a.proj-c.proj)<1e-9){assert.strictEqual(a.pick,c.pick)}
 assert.strictEqual(a.pick, a.pOver>1-a.pOver-a.pPush?'OVER':'UNDER');
});
assert.ok(n>5);
console.log('all ok',n);
