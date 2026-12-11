/** 周界、事务、重试及真实云函数入口的离线契约验证；不连接云端。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import{createRequire}from'node:module';import{createHash}from'node:crypto';
const require=createRequire(import.meta.url),{WeeklyCompetition,competitionWeek}=require('../cloudfunctions/arenaWeekly/weekly-core.js');
const sunday=Date.parse('2026-11-29T23:59:59.999+08:00'),monday=sunday+1;let passed=0;
async function test(name,run){await run();passed++;console.log('PASS',name);}
function fixture(now=monday){
 let data={receipts:{},attempts:{a:{id:'a',playerId:'p',status:'verified',awardedPoints:30}},totals:{p:100},weeks:{},balance:{stars:4,energy:3},wins:7,inventory:{magnet:2}},time=now,fail=false,tail=Promise.resolve();
 const service=new WeeklyCompetition({serverNow:()=>time,transaction:work=>{
  const run=tail.then(async()=>{const next=structuredClone(data);const r=await work({receipt:async id=>next.receipts[id]??null,attempt:async id=>next.attempts[id]??null,lifetime:async id=>next.totals[id]??0,weekPoints:async(p,w)=>next.weeks[p+':'+w]??0,
   commit:async(r,total,weekly)=>{next.receipts[r.attemptId]=r;next.totals[r.playerId]=total;if(fail)throw Error('write failed');next.weeks[r.playerId+':'+r.periodId]=weekly;next.attempts[r.attemptId].status='settled';}});data=next;return r;});tail=run.catch(()=>{});return run;
 }});
 return{service,get data(){return data;},set time(v){time=v;},set fail(v){fail=v;},add(id,points=20){data.attempts[id]={id,playerId:'p',status:'verified',awardedPoints:points};}};
}
await test('北京时间周日最后1ms归旧周，周一零点归新周，年界正确',()=>{
 assert.deepEqual(competitionWeek(sunday),{id:'2026-11-23',startsAt:Date.parse('2026-11-23T00:00:00+08:00'),endsAt:monday});
 assert.equal(competitionWeek(monday).id,'2026-11-30');assert.equal(competitionWeek(monday+1).id,'2026-11-30');
 assert.equal(competitionWeek(Date.parse('2027-01-01T00:00:00+08:00')).id,'2026-12-28');
 for(const n of [NaN,Infinity,-1,.5,Number.MAX_SAFE_INTEGER])assert.throws(()=>competitionWeek(n));
});
await test('设备时区不同不影响归周',()=>{const old=process.env.TZ;try{for(const zone of ['UTC','Asia/Tokyo','America/Los_Angeles']){process.env.TZ=zone;assert.equal(competitionWeek(monday).id,'2026-11-30');}}finally{if(old===undefined)delete process.env.TZ;else process.env.TZ=old;}});
await test('跨周整局30分入结算周，不拆分，不清理余额道具胜场',async()=>{
 const f=fixture();f.data.attempts.a.startedAt=sunday-600000;const before=structuredClone(f.data);const r=await f.service.settle('p','a');
 assert.deepEqual(r,{attemptId:'a',playerId:'p',periodId:'2026-11-30',settledAt:monday,points:30});assert.equal(f.data.totals.p,130);assert.deepEqual(f.data.weeks,{'p:2026-11-30':30});
 for(const k of ['balance','wins','inventory'])assert.deepEqual(f.data[k],before[k]);
});
await test('响应丢失后跨周重试仍返回旧凭据；历史周分保留',async()=>{
 const f=fixture(sunday),first=await f.service.settle('p','a');f.data.receipts.a={...f.data.receipts.a,_id:'database-added-id'};f.time=monday;assert.deepEqual(await f.service.settle('p','a'),first);assert.equal(f.data.totals.p,130);assert.equal(f.data.weeks['p:2026-11-23'],30);
 f.add('b');await f.service.settle('p','b');assert.deepEqual(f.data.weeks,{'p:2026-11-23':30,'p:2026-11-30':20});assert.equal(f.data.totals.p,150);
});
await test('20个并发重复请求只入账一次',async()=>{const f=fixture();const results=await Promise.all(Array.from({length:20},()=>f.service.settle('p','a')));assert.ok(results.every(r=>r.periodId==='2026-11-30'));assert.equal(f.data.totals.p,130);assert.equal(Object.keys(f.data.receipts).length,1);});
await test('挑战同分守擂成功，失败分仍累计，超过目标才挑战成功',async()=>{
 const f=fixture();f.data.attempts.a.challenge={targetAttemptId:'target',targetPlayerId:'defender',targetScore:30};
 const tie=await f.service.settle('p','a');assert.equal(tie.challenge.outcome,'lost');assert.equal(f.data.weeks['p:2026-11-30'],30);
 assert.deepEqual((await f.service.settle('p','a')).challenge,tie.challenge);
 f.add('b',31);f.data.attempts.b.challenge={targetAttemptId:'target',targetPlayerId:'defender',targetScore:30};
 assert.equal((await f.service.settle('p','b')).challenge.outcome,'won');assert.equal(f.data.weeks['p:2026-11-30'],61);
});
await test('写入失败全量回滚，跨周重试使用成功事务的新周',async()=>{
 const f=fixture(sunday),before=structuredClone(f.data);f.fail=true;await assert.rejects(()=>f.service.settle('p','a'));assert.deepEqual(f.data,before);f.fail=false;f.time=monday;assert.equal((await f.service.settle('p','a')).periodId,'2026-11-30');
});
await test('错误玩家、未验证记录、无记录和溢出拒绝且不写账',async()=>{
 const f=fixture();await assert.rejects(()=>f.service.settle('q','a'));await assert.rejects(()=>f.service.settle('p','missing'));f.data.attempts.a.status='playing';await assert.rejects(()=>f.service.settle('p','a'));
 f.data.attempts.a.status='verified';for(const amount of [-1,NaN,Infinity,1.5]){f.data.attempts.a.awardedPoints=amount;await assert.rejects(()=>f.service.settle('p','a'));}
 f.data.attempts.a.awardedPoints=Number.MAX_SAFE_INTEGER;await assert.rejects(()=>f.service.settle('p','a'));assert.deepEqual(f.data.receipts,{});assert.equal(f.data.totals.p,100);
});
// 加载将交付的实际云函数入口，不改其鉴权／写入代码。
const key=(...v)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');let dbState={},owner='p',clock=monday;
function database(state){return{collection:name=>({doc:id=>({get:async()=>{if(!state[name]?.[id])throw{errCode:-501001};return{data:structuredClone(state[name][id])};},set:async({data})=>{(state[name]??={})[id]=structuredClone(data);},update:async({data})=>{Object.assign(state[name][id],data);}})})};}
const db={collection:name=>database(dbState).collection(name),runTransaction:async work=>{const copy=structuredClone(dbState);const r=await work(database(copy));dbState=copy;return r;}};
const cloudRequire=createRequire(new URL('../cloudfunctions/arenaWeekly/index.js',import.meta.url));
const exports={};vm.runInNewContext(fs.readFileSync(new URL('../cloudfunctions/arenaWeekly/index.js',import.meta.url),'utf8'),{exports,require:name=>name==='wx-server-sdk'?{init(){},database:()=>db,getWXContext:()=>({OPENID:owner})}:name==='./weekly-core'?{WeeklyCompetition,competitionWeek}:cloudRequire(name),Date:{now:()=>clock},console:{error(){}}});
await test('旧 settle 入口忽略额外客户端字段，只用已存成绩与服务器时刻',async()=>{
 dbState.arena_verified_attempts={[key('x')]:{id:'x',playerId:'p',status:'verified',awardedPoints:17,startedAt:sunday-1000}};
 const r=await exports.main({action:'settle',attemptId:'x',playerId:'q',score:99999,points:99999,periodId:'1900-01-01',settledAt:sunday});assert.equal(r.ok,true);assert.equal(r.receipt.points,17);assert.equal(r.receipt.periodId,'2026-11-30');
 clock=monday+7*86400000;assert.equal((await exports.main({action:'settle',attemptId:'x'})).receipt.periodId,'2026-11-30');
 owner='q';assert.equal((await exports.main({action:'settle',attemptId:'x'})).ok,false);owner='';assert.equal((await exports.main({action:'status'})).ok,false);owner='p';
});
await test('云端新周查询为0，历史累计17不变，旧周记录仍在；无验证记录不伪造成功',async()=>{
 const r=await exports.main({action:'status'});assert.equal(r.ok,true);assert.equal(r.weeklyPoints,0);assert.equal(r.lifetimePoints,17);assert.equal(dbState.arena_weekly_scores[key('p','2026-11-30')].points,17);
 assert.equal((await exports.main({action:'settle',attemptId:'unverified',points:123})).ok,false);
});
console.log(JSON.stringify({checks:passed,cloud:'offline contract only',deployed:false}));
