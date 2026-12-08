import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const{PlayerAccount}=require('../assets/Game/Application/PlayerAccount.ts');const report=[];
function fixture(raw={version:1,balance:{stars:3,energy:4}}){const db={value:raw,fail:false};const a=new PlayerAccount({load:async()=>db.value,save:async s=>{if(db.fail)throw Error('disk');db.value=structuredClone(s);}});return{a,db};}
async function test(name,run){await run();report.push(name);console.log('PASS',name);}
await test('资源再战只扣1星1体力，不再额外收取入场体力',async()=>{const{a}=fixture();await a.init(1000);const t=await a.reserveArena(1,1000,'retry-resources');assert.equal(t.payment,'retry-resources');assert.deepEqual(a.balance,{stars:2,energy:3});await a.confirmArena(t.id);assert.equal(await a.reserveArena(2,1000,'retry-resources'),null);assert.deepEqual(a.balance,{stars:2,energy:3});});
await test('资源缺一项不能资源支付，完整视频路径零费用且0体力可开局',async()=>{for(const balance of [{stars:0,energy:3},{stars:2,energy:0}]){const{a}=fixture({version:1,balance});await a.init(1000);assert.equal(await a.reserveArena(1,1000,'retry-resources'),null);const t=await a.reserveArena(1,1000,'retry-ad');assert.ok(t);assert.deepEqual(a.balance,balance);await a.confirmArena(t.id);assert.deepEqual(a.balance,balance);}});
await test('加载失败按实际资源费用退1加1，重复退款不增加',async()=>{const{a}=fixture();await a.init(1000);const t=await a.reserveArena(1,1000,'retry-resources');assert.equal(await a.cancelLoading(t.id,1000),true);assert.deepEqual(a.balance,{stars:3,energy:4});assert.equal(await a.cancelLoading(t.id,1000),false);});
await test('资源加载中崩溃重载退款，已开局不退费',async()=>{for(const playing of [false,true]){const{a,db}=fixture();await a.init(1000);const t=await a.reserveArena(1,1000,'retry-resources');if(playing)await a.confirmArena(t.id);const b=fixture(db.value).a;await b.init(1000);assert.deepEqual(b.balance,playing?{stars:2,energy:3}:{stars:3,energy:4});assert.equal(b.snapshot.activeArena,null);}});
await test('视频零费用加载失败或崩溃不凭空退款',async()=>{const{a,db}=fixture({version:1,balance:{stars:0,energy:0}});await a.init(1000);let t=await a.reserveArena(1,1000,'retry-ad');await a.cancelLoading(t.id,1000);assert.deepEqual(a.balance,{stars:0,energy:0});t=await a.reserveArena(2,1000,'retry-ad');const b=fixture(db.value).a;await b.init(1000);assert.deepEqual(b.balance,{stars:0,energy:0});});
await test('支付写盘失败状态不动，退款写盘失败保留票据可重试',async()=>{const{a,db}=fixture();await a.init(1000);const before=a.snapshot;db.fail=true;await assert.rejects(()=>a.reserveArena(1,1000,'retry-resources'));assert.deepEqual(a.snapshot,before);db.fail=false;const t=await a.reserveArena(1,1000,'retry-resources');db.fail=true;await assert.rejects(()=>a.cancelLoading(t.id,1000));assert.equal(a.snapshot.activeArena.id,t.id);db.fail=false;await a.cancelLoading(t.id,1000);assert.deepEqual(a.balance,{stars:3,energy:4});});
await test('普通擂台入口与旧加载票据仍只收退1体力',async()=>{const{a,db}=fixture();await a.init(1000);const t=await a.reserveArena(1,1000);assert.equal(t.payment,undefined);assert.deepEqual(a.balance,{stars:3,energy:3});const b=fixture(db.value).a;await b.init(1000);assert.deepEqual(b.balance,{stars:3,energy:4});await assert.rejects(()=>a.reserveArena(1,1000,'invalid'));});
await test('首次入场只在真正开局后消耗优惠，重进和回大厅不能再用单体力入口',async()=>{
 const{a,db}=fixture({version:1,balance:{stars:2,energy:6}});await a.init(1000);
 let t=await a.reserveArena(1,1000);assert.equal(a.snapshot.arenaIntroPlayed,false);
 assert.equal(await a.cancelLoading(t.id,1000),true);assert.deepEqual(a.balance,{stars:2,energy:6});
 t=await a.reserveArena(2,1000);await a.confirmArena(t.id);assert.equal(a.snapshot.arenaIntroPlayed,true);
 await a.finishArena(t.id,false);assert.equal(await a.reserveArena(3,1000),null);
 const reloaded=fixture(db.value).a;await reloaded.init(1000);assert.equal(reloaded.snapshot.arenaIntroPlayed,true);
 assert.equal(await reloaded.reserveArena(3,1000),null);
 const next=await reloaded.reserveArena(3,1000,'retry-resources');assert.equal(next.payment,'retry-resources');
 assert.deepEqual(reloaded.balance,{stars:1,energy:4});await reloaded.cancelLoading(next.id,1000);
 assert.deepEqual(reloaded.balance,{stars:2,energy:5});
});
await test('旧玩家不可重置首局优惠；旧首次加载失败仍可单体力重试',async()=>{
 const prior=fixture({version:2,balance:{stars:0,energy:4},energyRecoveryAt:360000,arenaStarts:2,arenaWins:0,activeArena:null}).a;
 await prior.init(1000);assert.equal(prior.snapshot.arenaIntroPlayed,true);assert.equal(await prior.reserveArena(3,1000),null);
 assert.equal(await prior.reserveArena(3,1000,'retry-resources'),null);
 const oldLoading=fixture({version:2,balance:{stars:0,energy:5},energyRecoveryAt:360000,arenaStarts:1,arenaWins:0,activeArena:{id:'arena-1',seed:1,status:'loading'}}).a;
 await oldLoading.init(1000);assert.equal(oldLoading.snapshot.arenaIntroPlayed,false);
 assert.deepEqual(oldLoading.balance,{stars:0,energy:6});assert.ok(await oldLoading.reserveArena(2,1000));
});
fs.mkdirSync('docs/reports/arena-retry06',{recursive:true});fs.writeFileSync('docs/reports/arena-retry06/payment-matrix.json',JSON.stringify({checks:report.length,report},null,2));console.log(JSON.stringify({checks:report.length}));
