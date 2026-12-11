import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const {ts}=loadTypeScript(),require=createRequire(import.meta.url);
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {PlayerAccount}=require('../assets/Game/Application/PlayerAccount.ts');
const {RevivalFlow}=require('../assets/Game/Application/RevivalFlow.ts');
const {RewardedActionFlow}=require('../assets/Game/Application/RewardedActionFlow.ts');
const {generateArenaLevel}=require('../assets/Game/Config/ArenaConfig.ts');
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const {validateLevel}=require('../assets/Game/Domain/LevelValidator.ts');
const now=1000000,interval=360000;let checks=0,serial=0;
const clone=x=>x==null?null:JSON.parse(JSON.stringify(x));
function account(initial=null,fail=false){const db={value:clone(initial),writes:0,fail};const a=new PlayerAccount({load:async()=>clone(db.value),save:async data=>{if(db.fail)throw Error('disk');db.value=clone(data);db.writes++;}});return{a,db};}
async function test(name,run){await run();checks++;console.log('PASS '+name);}
await test('初始6体力、开局扣1，已开局退出不退',async()=>{
 const {a}=account();await a.init(now);assert.deepEqual(a.balance,{stars:0,energy:6});
 const t=await a.reserveArena(11,now);assert.equal(a.balance.energy,5);assert.equal(a.secondsToEnergy(now),360);
 assert.equal(await a.confirmArena(t.id),true);assert.equal(await a.cancelLoading(t.id,now),false);
 assert.equal(await a.finishArena(t.id,false),true);assert.equal(a.balance.energy,5);assert.equal(a.snapshot.arenaWins,0);
});
await test('每6分钟恢复1，离线恢复封顶6，不积攒满体后的恢复次数',async()=>{
 const {a,db}=account({version:1,balance:{stars:2,energy:6}});await a.init(now);let t=await a.reserveArena(1,now);await a.confirmArena(t.id);await a.finishArena(t.id,false);
 t=await a.reserveArena(2,now+1000,'retry-resources');await a.confirmArena(t.id);await a.finishArena(t.id,false);assert.equal(a.balance.energy,4);assert.equal(a.balance.stars,1);
 await a.recover(now+interval-1);assert.equal(a.balance.energy,4);await a.recover(now+interval);assert.equal(a.balance.energy,5);
 const b=account(db.value).a;await b.init(now+10*interval);assert.equal(b.balance.energy,6);assert.equal(b.secondsToEnergy(now+10*interval),null);
 await b.reserveArena(3,now+10*interval,'retry-resources');assert.equal(b.secondsToEnergy(now+10*interval),360);
});
await test('旧5点钱包迁移为6点上限，旧15分钟进度只换算一次',async()=>{
 const old={version:2,balance:{stars:2,energy:5},energyRecoveryAt:null,arenaStarts:0,arenaWins:0,arenaPoints:0,activeArena:null};
 const {a,db}=account(old);await a.init(now);assert.equal(a.balance.energy,5);assert.equal(a.secondsToEnergy(now),360);
 const reloaded=account(db.value).a;await reloaded.init(now+1000);assert.equal(reloaded.secondsToEnergy(now+1000),359);
 await reloaded.recover(now+interval);assert.equal(reloaded.balance.energy,6);assert.equal(reloaded.secondsToEnergy(now+interval),null);
 const oldPartial={...old,balance:{stars:2,energy:3},energyRecoveryAt:now+900000};
 const partial=account(oldPartial).a;await partial.init(now);assert.equal(partial.secondsToEnergy(now),360);
 await partial.recover(now+interval);assert.equal(partial.balance.energy,4);
 await partial.recover(now+3*interval);assert.equal(partial.balance.energy,6);
});
await test('广告补1、上限6，取消/失败/重复均不赠送',async()=>{
 const {a}=account();await a.init(now);const ticket=await a.reserveArena(1,now);await a.confirmArena(ticket.id);await a.finishArena(ticket.id,false);
 for(const status of ['canceled','failed','unsupported']){const flow=new RewardedActionFlow(async()=>({status}));let committed=false;
  assert.equal(await flow.attempt('energy',{isCurrent:()=>true,commit:()=>{committed=true;return true;}}),status);assert.equal(committed,false);assert.equal(a.balance.energy,5);}
 assert.equal(await a.addAdEnergy(now),true);assert.equal(a.balance.energy,6);assert.equal(await a.addAdEnergy(now),false);assert.equal(a.balance.energy,6);
});
await test('开局加载失败及未确认票据重启退款，已入局重启不退款',async()=>{
 for(const started of [false,true]){const {a,db}=account();await a.init(now);const ticket=await a.reserveArena(4,now);
  if(started)await a.confirmArena(ticket.id);const b=account(db.value).a;await b.init(now+1000);assert.equal(b.balance.energy,started?5:6);assert.equal(b.snapshot.activeArena,null);}
 const {a}=account();await a.init(now);const t=await a.reserveArena(5,now);assert.equal(await a.cancelLoading(t.id,now),true);assert.equal(await a.cancelLoading(t.id,now),false);assert.equal(a.balance.energy,6);
});
await test('连点开局只扣一次，最后一点可进入，0体力不可进入',async()=>{
 const {a}=account({version:1,balance:{stars:0,energy:1}});await a.init(now);
 const tickets=await Promise.all([a.reserveArena(1,now),a.reserveArena(2,now)]);assert.equal(tickets.filter(Boolean).length,1);assert.equal(a.balance.energy,0);
 const t=tickets.find(Boolean);await a.confirmArena(t.id);await a.finishArena(t.id,false);assert.equal(await a.reserveArena(3,now),null);
});
await test('胜场仅实际赢局记一次，取消/败局不增长',async()=>{
 const {a}=account();await a.init(now);const t=await a.reserveArena(1,now);
 assert.equal(await a.finishArena(t.id,true),false);await a.confirmArena(t.id);assert.equal(await a.finishArena(t.id,true),true);
 assert.equal(await a.finishArena(t.id,true),false);assert.equal(a.snapshot.arenaWins,1);
});
await test('钱包V1迁移、复活与擂台共用余额、退款不覆盖自然恢复',async()=>{
 const {a}=account({version:1,balance:{stars:3,energy:5}});await a.init(now);
 const flow=new RevivalFlow({load:async()=>a.balance,balance:()=>a.balance,save:(b,e)=>a.setBalance(b,e,now),showAd:async()=>({status:'completed'})});await flow.init();
 const t=await a.reserveArena(1,now);await a.confirmArena(t.id);assert.equal(flow.balance.energy,4);
 assert.equal(await flow.attempt({isCurrent:()=>true,commit:()=>true}),'revived-resources');assert.deepEqual(a.balance,{stars:2,energy:3});
 const expected={...a.balance};await a.recover(now+interval);assert.equal(a.balance.energy,4);
 await a.setBalance({stars:3,energy:4},expected,now+interval);assert.deepEqual(a.balance,{stars:3,energy:5});assert.equal(a.secondsToEnergy(now+interval),360);
 await assert.rejects(()=>a.setBalance({stars:3,energy:4},expected,now+interval));
});
await test('广告时长不计入体力恢复，时间回拨不额外赠送',async()=>{
 const {a}=account();await a.init(now);const t=await a.reserveArena(1,now);await a.confirmArena(t.id);
 await a.pauseRecovery(30000);await a.recover(now+interval);assert.equal(a.balance.energy,5);await a.recover(now-10000);assert.equal(a.balance.energy,5);
 await a.recover(now+interval+30000);assert.equal(a.balance.energy,6);
});
await test('保存失败不扣体力，异常钱包拒绝，不清零覆盖',async()=>{
 const {a,db}=account();await a.init(now);db.fail=true;await assert.rejects(()=>a.reserveArena(1,now));assert.equal(a.balance.energy,6);assert.equal(a.snapshot.activeArena,null);
 for(const value of [{version:1,balance:{stars:0,energy:7}},{version:3,balance:{stars:0,energy:5}}])await assert.rejects(()=>account(value).a.init(now));
});
await test('异常时钟不写入钱包、不额外恢复体力',async()=>{
 const {a}=account();await a.init(now);const before=a.snapshot;
 assert.throws(()=>a.recover(Infinity),/clock/);assert.throws(()=>a.addAdEnergy(NaN),/clock/);
 await assert.rejects(()=>a.reserveArena(1,-1),/clock/);assert.deepEqual(a.snapshot,before);
});
await test('180张、600秒、六格、每次不同种子，十个种子的完整合法通关',()=>{
 let first;
 for(let seed=1;seed<=10;seed++){
  const generated=generateArenaLevel(seed,'arena-'+seed);assert.deepEqual(validateLevel(generated.level),[]);
  const s=new GameSession({level:generated.level,mode:'arena',roundId:'arena-'+seed,nextSessionId:()=>`arena-test-${++serial}`});
  const initial=s.getSnapshot();assert.equal(initial.roundSeconds,600);assert.equal(initial.remainingSeconds,600);assert.equal(initial.audit.totalTileCount,180);assert.equal(initial.bufferCapacity,6);
  if(first)assert.notDeepEqual(initial.board.map(b=>b.placement),first);first=initial.board.map(b=>b.placement);
  for(const id of generated.route){if(s.getSnapshot().phase==='Won')break;const r=s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:id});assert.equal(r.accepted,true);assert.ok(r.snapshot.occupiedSlots<=6);}
  assert.equal(s.getSnapshot().phase,'Won');assert.equal(s.dispatch({kind:'next-level',sessionId:s.getSnapshot().sessionId}).accepted,false);
 }
});
await test('擂台10分钟、普通教学关3分钟，切换与超时不污染普通关定义',()=>{
 const normal=generateLevel(1,7).level,arena=generateArenaLevel(9,'arena-1').level;
 const s=new GameSession({level:normal,nextSessionId:()=>`switch-${++serial}`});assert.equal(s.getSnapshot().roundSeconds,180);assert.equal(s.getSnapshot().remainingSeconds,180);
 let r=s.dispatch({kind:'start-round',sessionId:s.getSnapshot().sessionId,mode:'arena',roundId:'arena-1',level:normal});assert.equal(r.accepted,false);assert.equal(s.getSnapshot().mode,'normal');
 r=s.dispatch({kind:'start-round',sessionId:s.getSnapshot().sessionId,mode:'arena',roundId:'arena-1',level:arena});assert.equal(r.accepted,true);
 s.dispatch({kind:'advance-time',sessionId:s.getSnapshot().sessionId,elapsedMs:s.getSnapshot().roundSeconds*1000-1});assert.equal(s.getSnapshot().remainingSeconds,1);
 s.dispatch({kind:'advance-time',sessionId:s.getSnapshot().sessionId,elapsedMs:1});assert.equal(s.getSnapshot().terminal.reason,'time-expired');
 r=s.dispatch({kind:'start-round',sessionId:s.getSnapshot().sessionId,mode:'normal',roundId:'normal-1',level:normal});assert.equal(r.accepted,true);assert.equal(r.snapshot.roundSeconds,180);assert.equal(r.snapshot.remainingSeconds,180);assert.equal(r.snapshot.audit.totalTileCount,14);
 r=s.dispatch({kind:'advance-time',sessionId:s.getSnapshot().sessionId,elapsedMs:s.getSnapshot().roundSeconds*1000-1});assert.equal(r.accepted,true);assert.equal(r.snapshot.remainingSeconds,1);assert.equal(r.snapshot.terminal,null);
 r=s.dispatch({kind:'advance-time',sessionId:s.getSnapshot().sessionId,elapsedMs:1});assert.equal(r.accepted,true);assert.equal(r.snapshot.terminal.reason,'time-expired');
});
console.log(JSON.stringify({arenaChecks:checks,completeArenaSeeds:10,scoringRegression:'tools/check-arena-scoring.mjs'}));
