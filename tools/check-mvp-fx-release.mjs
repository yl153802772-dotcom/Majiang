import assert from'node:assert/strict';import fs from'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const{FX_CHOREOGRAPHY:timing,crossedComboContact,sampleComboFx,COMBO_FX_SECONDS,ComboFxClock,sampleRemovalPetal,REMOVAL_BLOOM}=require('../assets/Game/Presentation/UI/MahjongFxTimeline.ts');
for(const kind of ['chi','peng','kong','hu']){
 const t=timing[kind];assert.ok(t.contact<=.15,'人声后撞牌等待不能超过150ms');
 assert.ok(sampleComboFx(kind,t.contact-.001).displayAlpha===0,'撞牌前不抢先显示主字');
 const impact=sampleComboFx(kind,t.contact);assert.ok(impact.displayAlpha>=.6);assert.equal(impact.merge,1,'声音触发时牌应到接触位置');
 for(const fps of [15,30,60]){let hits=0;for(let age=0;age<COMBO_FX_SECONDS[kind];age+=1/fps)if(crossedComboContact(kind,age,1/fps))hits++;assert.equal(hits,1,'每段特效只发一次碰撞音效');}
 assert.ok(crossedComboContact(kind,0,.2),'慢帧跨过接触点时发一次碰撞事件');
 assert.equal(crossedComboContact(kind,0,2),false,'整段画面过期后不补播孤立碰撞音效');
 const clock=new ComboFxClock();clock.play({id:kind,kind,cards:Array.from({length:kind==='hu'?2:kind==='kong'?4:3},()=>({suit:'tong',rank:1}))});clock.paused=true;clock.update(1);assert.equal(clock.slots[0].age,0);clock.cancel();assert.equal(clock.activeCount,0);
}
assert.ok(REMOVAL_BLOOM.petalsPerCard*REMOVAL_BLOOM.maxCards<=192,'保持花瓣池预算');
assert.ok(REMOVAL_BLOOM.maxCards>=22,'覆盖最大5组杠及将牌伙伴');
const positions=new Set();
for(let i=0;i<192;i++)for(const age of [0,.08,.26,.51,.52,1]){const p=sampleRemovalPetal(i,age);assert.ok(Object.values(p).every(v=>typeof v!=='number'||Number.isFinite(v)));assert.ok(p.scale>0&&p.alpha>=0&&p.alpha<=255);if(age>=.52){assert.ok(p.done);assert.equal(p.alpha,0);}if(age===0)assert.ok(p.scale*REMOVAL_BLOOM.petalWidth>=30,'爆开的花瓣应清晰可辨');if(age===.26&&i<6)positions.add([p.x.toFixed(2),p.y.toFixed(2)].join(','));}
assert.equal(positions.size,6,'六瓣轨迹不能重叠成一点');
console.log('PASS 四类声画同拍、接触合牌、15/30/60fps与慢帧唯一碰撞、暂停取消、192花瓣预算与22张覆盖');
