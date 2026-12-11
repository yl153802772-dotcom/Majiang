import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {initialArenaScore,awardArenaMeld,awardArenaHu,advanceArenaCombo}=require('../assets/Game/Domain/ArenaScoring.ts');
const {MahjongSettlement}=require('../assets/Game/Presentation/UI/MahjongSettlement.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const {generateArenaLevel}=require('../assets/Game/Config/ArenaConfig.ts');
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {canVirtualInsert}=require('../assets/Game/Domain/TerminalRules.ts');
const {PlayerAccount}=require('../assets/Game/Application/PlayerAccount.ts');
const {replay}=require('../assets/Game/Application/GameReplay.ts');
let serial=0;const reports=[];
const cmd=(s,kind,extra={})=>s.dispatch({kind,sessionId:s.getSnapshot().sessionId,...extra});
const make=(seed=1)=>{const generated=generateArenaLevel(seed,'arena-1');return{generated,s:new GameSession({level:generated.level,mode:'arena',roundId:'arena-1',nextSessionId:()=>`score-${++serial}`})};};
async function test(name,run){await run();reports.push(name);console.log('PASS',name);}
await test('碰6、吃7、杠7，40次消除跨10/20/30档且奖励封顶',()=>{
 assert.equal(awardArenaMeld(initialArenaScore(),'peng').totalPoints,6);assert.equal(awardArenaMeld(initialArenaScore(),'chi').totalPoints,7);assert.equal(awardArenaMeld(initialArenaScore(),'kong').totalPoints,7);
 let score=initialArenaScore();const expected={9:[63,0],10:[70,1],19:[133,10],20:[140,13],29:[203,40],30:[210,45],40:[280,95]};
 for(let n=1;n<=40;n++){score=awardArenaMeld(score,'chi');if(expected[n])assert.deepEqual([score.basePoints,score.comboPoints],expected[n]);}
 assert.equal(score.totalPoints,375);assert.equal(score.comboCount,40);assert.equal(score.bestCombo,40);assert.ok(Object.isFrozen(score));
});
await test('擂台十连击人声只在第10副结算演出触发，连续多副按拍判定',()=>{
 const event=id=>({kind:'combination-resolved',payload:{meld:{meldId:id,blockIds:[],kind:'chi'},counted:true}});
 const makeBeat=(mode,count,events)=>new MahjongSettlement({mode,arenaScore:{comboCount:count},buffer:[],melds:[],board:[]},
     {events,snapshot:{board:[]}});
 assert.equal(makeBeat('arena',9,[event('ten')]).isTenthArenaComboBeat,true);
 assert.equal(makeBeat('arena',10,[event('eleven')]).isTenthArenaComboBeat,false);
 assert.equal(makeBeat('normal',9,[event('ten')]).isTenthArenaComboBeat,false);
 const multiple=makeBeat('arena',8,[event('nine'),event('ten')]);
 assert.equal(multiple.isTenthArenaComboBeat,false);
 for(let i=0;i<100&&multiple.event.payload.meld.meldId!=='ten';i++)multiple.update(.1,true,true);
 assert.equal(multiple.event.payload.meld.meldId,'ten');
 assert.equal(multiple.isTenthArenaComboBeat,true);
});
await test('7999ms仍连击、8000ms断连，胡牌八型接口暂不追加分或连击',()=>{
 const first=awardArenaMeld(initialArenaScore(),'peng');assert.equal(awardArenaMeld(advanceArenaCombo(first,7999),'chi').comboCount,2);
 const expired=advanceArenaCombo(first,8000);assert.equal(expired.comboCount,0);assert.equal(expired.totalPoints,6);assert.equal(awardArenaMeld(expired,'chi').comboCount,1);
 for(const fan of ['pinghu','qingyise','qingpeng','sigang','quandaiyao','yitiaolong','pengpenghu','duanyaojiu'])assert.equal(awardArenaHu(first,fan),first);
 assert.throws(()=>advanceArenaCombo(first,NaN));assert.throws(()=>advanceArenaCombo(first,-1));
});
await test('10个真实180张整局事件独立核分，胡和大招不重复计分',()=>{
 for(let seed=1;seed<=10;seed++){
  const{s,generated}=make(seed);let base=0,bonus=0,streak=0,combinations=0;
  for(const id of generated.route){
   if(s.getSnapshot().phase==='Won')break;
   const r=cmd(s,'select',{blockId:id});assert.equal(r.accepted,true);
   for(const event of r.events)if(event.kind==='combination-resolved'){
    const kind=event.payload.meld.kind;base+=kind==='peng'?6:7;streak++;combinations++;
    bonus+=streak<10?0:streak<20?1:streak<30?3:5;
   }
   const score=r.snapshot.arenaScore;assert.equal(score.totalPoints,base+bonus);assert.equal(score.basePoints,base);assert.equal(score.comboPoints,bonus);assert.equal(score.combinations,combinations);
  }
  assert.equal(s.getSnapshot().phase,'Won');const before=s.getSnapshot();assert.equal(cmd(s,'select',{blockId:'B01'}).accepted,false);assert.deepEqual(s.getSnapshot(),before);
  assert.equal(cmd(s,'finish-arena',{reason:'cleared'}).accepted,true);assert.equal(s.getSnapshot().arenaOutcome.outcome,'won');
 }
});
await test('有效操作时钟、强制发牌不耗连击窗口；非法时钟事务不改状态',()=>{
 const{s,generated}=make(7);for(const id of generated.route){const r=cmd(s,'select',{blockId:id});assert.equal(r.accepted,true);if(r.events.some(e=>e.kind==='combination-resolved'))break;}
 const initial=s.getSnapshot().arenaScore;assert.equal(initial.comboRemainingMs,8000);
 cmd(s,'advance-time',{elapsedMs:3000,comboElapsedMs:0});assert.equal(s.getSnapshot().arenaScore.comboRemainingMs,8000);
 cmd(s,'advance-time',{elapsedMs:7900});assert.equal(s.getSnapshot().arenaScore.comboRemainingMs,100);
 const before=s.getSnapshot();assert.equal(cmd(s,'advance-time',{elapsedMs:10,comboElapsedMs:11}).accepted,false);assert.deepEqual(s.getSnapshot(),before);
 cmd(s,'advance-time',{elapsedMs:100});assert.equal(s.getSnapshot().arenaScore.comboCount,0);assert.equal(s.getSnapshot().arenaScore.totalPoints,initial.totalPoints);
});
function fullFailure(){
 for(let seed=1;seed<=12;seed++){
  const{s,generated}=make(seed);for(const id of generated.route.slice(0,2))assert.equal(cmd(s,'select',{blockId:id}).accepted,true);
  let random=seed;const next=()=>((random=(Math.imul(random,1664525)+1013904223)>>>0)/4294967296);
  for(let n=0;n<30&&!s.getSnapshot().terminal;n++){
   const moves=s.getSnapshot().board.filter(b=>canVirtualInsert(s.position,b.definition.id).legal);if(!moves.length)break;
   assert.equal(cmd(s,'select',{blockId:moves[Math.floor(next()*moves.length)].definition.id}).accepted,true);
  }
  if(s.getSnapshot().terminal?.reason==='full-buffer-stable')return s;
 }throw Error('No real full-buffer fixture');
}
await test('满槽断连保留积分，复活继续本局；不用了独立擂台胜利且不伪造清桌',()=>{
 const s=fullFailure(),before=s.getSnapshot();assert.equal(before.arenaScore.comboCount,0);
 assert.equal(cmd(s,'revive',{failureRevision:before.revision}).accepted,true);assert.equal(s.getSnapshot().arenaScore.totalPoints,before.arenaScore.totalPoints);assert.equal(s.getSnapshot().arenaScore.comboCount,0);
 const closed=fullFailure(),lost=closed.getSnapshot();assert.equal(cmd(closed,'finish-arena',{reason:'cleared'}).accepted,false);
 const result=cmd(closed,'finish-arena',{reason:'declined-revive'});assert.equal(result.accepted,true);assert.equal(result.events[0].kind,'arena-finished');
 assert.equal(result.snapshot.phase,'Lost');assert.equal(result.snapshot.arenaOutcome.outcome,'won');assert.deepEqual(result.snapshot.board,lost.board);assert.deepEqual(result.snapshot.buffer,lost.buffer);assert.deepEqual(result.snapshot.arenaScore,lost.arenaScore);
 assert.equal(cmd(closed,'finish-arena',{reason:'declined-revive'}).accepted,false);assert.equal(cmd(closed,'revive',{failureRevision:result.snapshot.revision}).accepted,false);
});
await test('超时分数冻结，拒绝前不结算，拒绝后首摆胜利且恰好一次',()=>{
 const{s,generated}=make(17);for(const id of generated.route.slice(0,4))assert.equal(cmd(s,'select',{blockId:id}).accepted,true);
 const total=s.getSnapshot().arenaScore.totalPoints;cmd(s,'advance-time',{elapsedMs:600000});const before=s.getSnapshot();
 assert.equal(before.arenaOutcome,null);assert.equal(before.arenaScore.totalPoints,total);assert.equal(before.arenaScore.comboCount,0);
 assert.equal(cmd(s,'finish-arena',{reason:'time-expired'}).accepted,true);assert.equal(s.getSnapshot().arenaOutcome.reason,'time-expired');assert.equal(s.getSnapshot().phase,'Lost');
 assert.equal(cmd(s,'finish-arena',{reason:'time-expired'}).accepted,false);
});
await test('新局清零、普通关不计分且不能走首摆胜利',()=>{
 const{s,generated}=make(2);for(const id of generated.route.slice(0,2))cmd(s,'select',{blockId:id});assert.ok(s.getSnapshot().arenaScore.totalPoints>0);
 cmd(s,'restart');assert.equal(s.getSnapshot().arenaScore.totalPoints,0);assert.equal(s.getSnapshot().arenaOutcome,null);
 const level=generateLevel(1,1).level;assert.equal(cmd(s,'start-round',{mode:'normal',roundId:'normal-1',level}).accepted,true);assert.equal(s.getSnapshot().arenaScore,null);assert.equal(cmd(s,'finish-arena',{reason:'declined-revive'}).accepted,false);
});
await test('超时复活候选补120秒，空底槽也能恢复，累计用时不被补时倒减',()=>{
 const{s}=make(5);cmd(s,'advance-time',{elapsedMs:600000});let before=s.getSnapshot();assert.equal(before.elapsedSeconds,600);
 assert.equal(cmd(s,'revive',{failureRevision:before.revision}).accepted,true);assert.equal(s.getSnapshot().remainingSeconds,120);assert.equal(s.getSnapshot().elapsedSeconds,600);assert.equal(s.getSnapshot().terminal,null);
 cmd(s,'advance-time',{elapsedMs:120000});before=s.getSnapshot();assert.equal(before.elapsedSeconds,720);assert.equal(before.terminal.reason,'time-expired');
 assert.equal(cmd(s,'finish-arena',{reason:'time-expired'}).accepted,true);assert.equal(cmd(s,'revive',{failureRevision:s.getSnapshot().revision}).accepted,false);
 const normal=new GameSession({level:generateLevel(1,1).level,nextSessionId:()=>`normal-${++serial}`});assert.equal(cmd(normal,'advance-time',{elapsedMs:normal.getSnapshot().roundSeconds*1000}).accepted,true);assert.equal(normal.getSnapshot().terminal.reason,'time-expired');assert.equal(cmd(normal,'revive',{failureRevision:normal.getSnapshot().revision}).accepted,false);
});
await test('旧钱包补积分字段，胜场和累计积分原子去重；退出不计分',async()=>{
 let saved={version:2,balance:{stars:0,energy:5},energyRecoveryAt:null,arenaStarts:0,arenaWins:0,activeArena:null};
 const a=new PlayerAccount({load:async()=>saved,save:async value=>{saved=structuredClone(value);}});await a.init(1000);assert.equal(a.snapshot.arenaPoints,0);
 const ticket=await a.reserveArena(1,1000);await a.confirmArena(ticket.id);assert.equal(await a.finishArena(ticket.id,true,375),true);assert.equal(await a.finishArena(ticket.id,true,375),false);assert.equal(a.snapshot.arenaWins,1);assert.equal(a.snapshot.arenaPoints,375);
 const t=await a.reserveArena(2,1000,'retry-ad');await a.confirmArena(t.id);await a.finishArena(t.id,false,999);assert.equal(a.snapshot.arenaPoints,375);assert.equal(a.snapshot.arenaWins,1);
 await assert.rejects(()=>a.finishArena('bad',true,-1));
});
await test('积分写盘失败可重试且不提前清票据，不重复奖励',async()=>{
 let saved=null,fail=false;const a=new PlayerAccount({load:async()=>saved,save:async value=>{if(fail)throw Error('disk');saved=structuredClone(value);}});await a.init(1000);
 const t=await a.reserveArena(1,1000);await a.confirmArena(t.id);const before=a.snapshot;fail=true;
 await assert.rejects(()=>a.finishArena(t.id,true,375));assert.deepEqual(a.snapshot,before);
 fail=false;assert.equal(await a.finishArena(t.id,true,375),true);assert.equal(await a.finishArena(t.id,true,375),false);assert.equal(a.snapshot.arenaPoints,375);assert.equal(a.snapshot.arenaWins,1);
});
await test('挑战回执延迟到达时补记积分与胜场，重复回执不重复加分',async()=>{
 let saved=null;const a=new PlayerAccount({load:async()=>saved,save:async value=>{saved=structuredClone(value);}});await a.init(1000);
 const first=await a.reserveArena(1,1000);await a.confirmArena(first.id);
 await a.finishArena(first.id,false,0);
 assert.equal(await a.applyVerifiedChallenge(first.id,7,'lost'),true);
 assert.equal(await a.applyVerifiedChallenge(first.id,7,'lost'),false);
 assert.equal(a.snapshot.arenaPoints,7);assert.equal(a.snapshot.arenaWins,0);
 const second=await a.reserveArena(2,1000,'retry-ad');await a.confirmArena(second.id);
 assert.equal(await a.applyVerifiedChallenge(second.id,11,'won'),true);
 assert.equal(a.snapshot.activeArena,null);assert.equal(a.snapshot.arenaWins,1);assert.equal(a.snapshot.arenaPoints,18);
 await assert.rejects(()=>a.applyVerifiedChallenge(second.id,12,'won'));
 const reloaded=new PlayerAccount({load:async()=>saved,save:async value=>{saved=structuredClone(value);}});await reloaded.init(2000);
 assert.equal(await reloaded.applyVerifiedChallenge(second.id,11,'won'),false);
 assert.equal(reloaded.snapshot.arenaPoints,18);
});
await test('计分、8秒时钟和首摆结算进入确定性回放，重复选牌不重复计分',()=>{
 const normal=generateLevel(1,4).level,g=generateArenaLevel(21,'arena-replay');
 const select=id=>({kind:'select',sessionId:'replay-2',blockId:id});
 const commands=[{kind:'start-round',sessionId:'replay-1',mode:'arena',roundId:'arena-replay',level:g.level},...g.route.slice(0,2).map(select),select(g.route[0]),{kind:'advance-time',sessionId:'replay-2',elapsedMs:4000},...g.route.slice(2).map(select),{kind:'finish-arena',sessionId:'replay-2',reason:'cleared'}];
 const input={levelId:normal.id,contentVersion:normal.contentVersion,commands,levels:[g.level]};const first=replay(normal,input),second=replay(normal,input);assert.deepEqual(first,second);assert.ok(first.final.arenaScore.totalPoints>0);assert.equal(first.final.arenaOutcome.outcome,'won');assert.equal(first.final.elapsedSeconds,4);assert.equal(first.steps[3].accepted,false);
});
fs.mkdirSync('docs/reports/arena-score',{recursive:true});fs.writeFileSync('docs/reports/arena-score/node-matrix.json',JSON.stringify({checks:reports.length,reports},null,2));
console.log(JSON.stringify({checks:reports.length,complete180Seeds:10,windowMs:8000,huPoints:'not configured'}));
