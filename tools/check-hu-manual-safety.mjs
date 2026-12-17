/** 胡牌安全回归：独立重放纯手动路线，不允许后续大招/改牌替证明收尾。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {planEndgame,settleUltimate,isSafeWinningPair}=require('../assets/Game/Domain/EndgamePlanner.ts');
const {selectUltimateTargets}=require('../assets/Game/Domain/UltimateResolver.ts');
const {selectPairCleanupTargets,applyCombination}=require('../assets/Game/Domain/HandResolver.ts');
const {chooseCandidate}=require('../assets/Game/Domain/CombinationResolver.ts');
const {canVirtualInsert}=require('../assets/Game/Domain/TerminalRules.ts');
const {deriveGroupState}=require('../assets/Game/Domain/GameState.ts');
const face=(rank)=>({suit:'tong',rank});
const single=(rank,location='board')=>({kind:'single',cards:[face(rank)],location});
const pair=(rank,location='board')=>({kind:'identicalPair',cards:[face(rank),face(rank)],location});
function fixture(specs){
 const blocks=specs.map((s,i)=>{const id='B'+String(i+1).padStart(2,'0'),groupId='G'+String(Math.floor(i/2)+1).padStart(2,'0');return {definition:{id,groupId,kind:s.kind,cards:s.cards},placement:{blockId:id,x:0,y:0,layer:1,blockedBy:[],coveredBy:[]},location:s.location,enterOrder:s.location==='pair'||s.location==='buffer'?i+1:null};});
 const indexed=new Map(blocks.map(b=>[b.definition.id,b]));
 const groups=Array.from({length:blocks.length/2},(_,i)=>deriveGroupState({definition:{id:blocks[i*2].definition.groupId,blockIds:blocks.slice(i*2,i*2+2).map(b=>b.definition.id)},integrity:'intact',everBroken:false},indexed));
 return {phase:'Collecting',blocks,groups,bufferIds:blocks.filter(b=>b.location==='buffer').map(b=>b.definition.id),melds:[],logicalLocks:[],bufferCapacity:6,inventory:{blockIds:blocks.map(b=>b.definition.id),groupIds:groups.map(g=>g.definition.id),totalTiles:blocks.reduce((n,b)=>n+b.definition.cards.length,0),maxCopies:8}};
}
function replayManual(p,route){
 let state=p;
 for(const id of route){
  if(state.phase==='Won')return state;
  assert.ok(canVirtualInsert(state,id).legal,'证书的每次取牌都必须合法');
  const order=Math.max(0,...state.blocks.map(b=>b.enterOrder??0))+1;
  let blocks=state.blocks.map(b=>b.definition.id===id?{...b,location:'buffer',enterOrder:order}:b),indexed=new Map(blocks.map(b=>[b.definition.id,b]));
  state={...state,blocks,bufferIds:state.bufferIds.concat(id),groups:state.groups.map(g=>deriveGroupState(g,indexed))};
  let newest=id;
  for(let i=0;i<100;i++){
   const candidate=chooseCandidate(state,newest);newest=null;if(!candidate)break;
   const step=applyCombination(state,candidate);state=step.next;
   if(step.winningHand)state=settleUltimate(state,[],[]);
  }
 }
 assert.ok(state.blocks.every(b=>b.location!=='board')&&state.bufferIds.length===0,'证书必须不靠额外奖励/改牌手动清空');
 return state;
}
const p=fixture([pair(5,'pair'),single(5),pair(5),single(5,'removed')]);
const eye={pairKind:'doubleBlock',blockIds:['B01'],cards:[face(5),face(5)]};
const cleanup=selectPairCleanupTargets(p,eye);assert.equal(cleanup.length,1);
replayManual(settleUltimate(p,[],[]),['B02','B03']);
const before=JSON.stringify(p),plan=planEndgame(p,[],cleanup,true);
assert.ok(plan,'将牌伙伴清理不安全时，必须尝试保留伙伴的安全方案');
assert.equal(plan.cleanup.length,0,'不能自动删掉唯一能和剩余双牌成碰的单牌');
assert.deepEqual(plan.changes,[],'胡牌不能依赖偷换牌面证明安全');
replayManual(plan.next,plan.route);assert.equal(JSON.stringify(p),before);

// 两张单一筒跨两副吃作将后，剩余两块二三筒；0组奖励也不能使其成为合法吃/碰/杠。
const brokenEyes=fixture([
 single(1,'pair'),{kind:'sequencePair',cards:[face(2),face(3)],location:'board'},
 single(1,'pair'),{kind:'sequencePair',cards:[face(2),face(3)],location:'board'},
]);
assert.equal(planEndgame(brokenEyes,[],[],true),null,'将牌本身拆坏余牌的反例必须被识别，不能伪造安全证明');

// 高番型允许动态减少：留下的牌需要后续另一次胡牌，而不是允许自动清奖励的伪证明。
for(const specs of [[single(2),pair(2),single(3),pair(3)],[pair(4),pair(4),single(6),pair(6)]]){
 const state=fixture(specs),snapshot=JSON.stringify(state),targets=selectUltimateTargets(state,5);
 const result=planEndgame(state,targets,[],true);assert.ok(result);assert.deepEqual(result.changes,[]);
 replayManual(result.next,result.route);assert.equal(JSON.stringify(state),snapshot);
}
console.log('PASS 将牌伙伴安全选择、允许0组、3/4张整组、无改牌及纯手动证书重放；跨组单将无解反例已识别');

let meter={};
if(process.env.MAJING_HU_PROFILE==='1'){
 const planner=require('../assets/Game/Domain/EndgamePlanner.ts');
 for(const name of ['isSafeWinningPair','planEndgame','planResidualRepair']){const original=planner[name];planner[name]=(...args)=>{const start=performance.now();try{return original(...args);}finally{const value=meter[name]??{calls:0,ms:0};value.calls++;value.ms+=performance.now()-start;meter[name]=value;}};}
}
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const {DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts');
const {assertPositionInvariants}=require('../assets/Game/Domain/GameState.ts');
// 正式会话：两单将先暂缓，仍能完成两个吃；不通过换牌/删除将牌掩盖无解。
const chiSpec=[single(1,'buffer'),{kind:'sequencePair',cards:[face(2),face(3)],location:'board'},single(1),{kind:'sequencePair',cards:[face(2),face(3)],location:'board'}];
const guardSpecs=chiSpec.concat([6,7,8,9].flatMap(rank=>[single(rank,'meld'),pair(rank,'meld')]));
const guardPosition=fixture(guardSpecs);
guardPosition.phase='Tenpai';
guardPosition.melds=[0,1,2,3].map(i=>({meldId:'M0'+(i+1),kind:'peng',blockIds:['B'+String(i*2+5).padStart(2,'0'),'B'+String(i*2+6).padStart(2,'0')],cards:[face(i+6),face(i+6),face(i+6)]}));
guardPosition.blocks=guardPosition.blocks.map((b,i)=>i>=4?{...b,enterOrder:i+1}:b);
guardPosition.groups=guardPosition.groups.map(g=>({...g,everBroken:g.integrity!=='intact'}));
assertSafePosition(guardPosition);
const guarded=new GameSession({level:generateLevel(2,1).level,nextSessionId:()=> 'pair-deferral'});
guarded.position=guardPosition;guarded.awaitingDealPose=false;
guarded.snapshot=guarded.buildSnapshot(guardPosition,guarded.getSnapshot().sessionId,0);
assert.equal(guarded.snapshot.board.find(b=>b.definition.id==='B03').highlight,'normal','不安全将牌不能显示必胡高亮');
const frozen=guardPosition.blocks.map(b=>b.definition);
for(const [i,blockId] of ['B03','B02','B04'].entries()){
 const r=guarded.dispatch({kind:'select',sessionId:guarded.getSnapshot().sessionId,blockId});
 assert.ok(r.accepted);assert.deepEqual(guarded.position.blocks.map(b=>b.definition),frozen);
 assert.ok(!r.events.some(e=>e.kind==='ultimate-resolved'),'这里必须先正常吃，不触发拆坏余牌的胡牌');
 if(i===0){assert.equal(r.snapshot.buffer.length,2);assert.equal(r.snapshot.phase,'Tenpai');assert.equal(r.snapshot.stalled,false);assert.equal(r.snapshot.deferredWinningPair,true,'已有将牌被暂缓时必须明确提示');}
}
assert.equal(guarded.getSnapshot().phase,'Won');guarded.dispose();
console.log('PASS 正式会话暂缓跨组单将、提示一致、原牌手动两次吃清桌');
// 将牌先入底槽，继续操作其他牌型凑齐第四副，必须在同一事务重新判胡。
for (const double of [false,true]) {
 const specs = (double ? [pair(5,'buffer'),single(5)] : [single(5,'buffer'),single(5,'buffer')])
  .concat([1,2,3].flatMap(rank=>[single(rank,'meld'),pair(rank,'meld')]),[single(4),pair(4)]);
 const p=fixture(specs);
 p.melds=[0,1,2].map(i=>({meldId:'M0'+(i+1),kind:'peng',blockIds:['B'+String(3+i*2).padStart(2,'0'),'B'+String(4+i*2).padStart(2,'0')],cards:[face(i+1),face(i+1),face(i+1)]}));
 p.blocks=p.blocks.map((b,i)=>b.location==='meld'?{...b,enterOrder:i+1}:b);
 const s=new GameSession({level:generateLevel(2,1).level,nextSessionId:()=> 'existing-eye-'+double});
 s.position=p;s.awaitingDealPose=false;s.snapshot=s.buildSnapshot(p,s.getSnapshot().sessionId,0);
 assert.ok(s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:'B09'}).accepted);
 const r=s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:'B10'});
 assert.ok(r.accepted);assert.equal(r.events.filter(e=>e.kind==='ultimate-resolved').length,1);
 assert.equal(r.snapshot.phase,'Won');assert.equal(r.snapshot.deferredWinningPair,false);
 s.dispose();
}
console.log('PASS 两单将/同牌双块先入槽，操作其他组合完成第四副，同一事务即胡牌并清桌');
const tutorial=generateLevel(1,1),intro=new GameSession({level:tutorial.level,nextSessionId:()=> 'hu-intro'});
for(const blockId of tutorial.route){if(intro.getSnapshot().phase==='Won')break;assert.ok(intro.dispatch({kind:'select',sessionId:intro.getSnapshot().sessionId,blockId}).accepted);}
assert.equal(intro.getSnapshot().phase,'Won');intro.dispose();
console.log('PASS 首关16张双块作将并整组收尾清桌');
let sessions=0,hus=0,extraGroups=0,maxGroups=0;
const matrix=[];
const testTiles=process.env.MAJING_HU_FIXTURES_ONLY==='1'?[]:process.env.MAJING_HU_TEST_TILES?process.env.MAJING_HU_TEST_TILES.split(',').map(Number):[48,72,108,216,324];
const testSeeds=process.env.MAJING_HU_TEST_SEEDS?process.env.MAJING_HU_TEST_SEEDS.split(',').map(Number):[1,2,3,4,5,6];
for(const tiles of testTiles)for(const seed of testSeeds){
 const start=performance.now(),g=generateLevel(2,seed,{...DIFFICULTY_PROFILES[2],tiles});
 const session=new GameSession({level:g.level,nextSessionId:()=>`hu-safety-${tiles}-${seed}`});
 const original=session.position.blocks.map(b=>b.definition);
 let steps=0,maxSelectMs=0,peak=null;
 for(const blockId of g.route){
  if(session.getSnapshot().phase==='Won')break;
  meter={};const beforeSnapshot=session.getSnapshot();
  const beforeSelect=performance.now();
  const result=session.dispatch({kind:'select',sessionId:session.getSnapshot().sessionId,blockId});
  const selectMs=performance.now()-beforeSelect;
  if(selectMs>maxSelectMs){maxSelectMs=selectMs;peak={blockId,phase:beforeSnapshot.phase,boardTiles:beforeSnapshot.board.reduce((n,b)=>n+b.definition.cards.length,0),events:result.events.map(e=>e.kind),meter};}
  assert.ok(result.accepted,`${tiles}/${seed}/${blockId}正式路线被拒绝`);steps++;
  assertSafePosition(session.position);
  assert.deepEqual(session.position.blocks.map(b=>b.definition),original,'发牌证书整局不允许换牌');
  for(const event of result.events){
   if(event.kind==='endgame-planned')assert.equal(event.payload.changes.length,0,'胡牌及证书重放不改牌');
   if(event.kind==='ultimate-resolved'){
    hus++;extraGroups+=event.payload.targets.length;maxGroups=Math.max(maxGroups,event.payload.targets.length);
    assert.ok(event.payload.targets.length<=event.payload.power);
    for(const target of event.payload.targets){
     const cards=target.blocks.flatMap(b=>b.definition.cards),ranks=cards.map(c=>c.rank).sort((a,b)=>a-b);
     assert.ok([3,4].includes(cards.length));assert.ok(cards.every(c=>c.suit===cards[0].suit));
     assert.ok(cards.every(c=>c.rank===cards[0].rank)||cards.length===3&&ranks[1]===ranks[0]+1&&ranks[2]===ranks[1]+1);
    }
   }
  }
 }
 assert.equal(session.getSnapshot().phase,'Won',`${tiles}/${seed}正式证书未能清空`);
 assert.equal(session.getSnapshot().board.length,0);assert.equal(session.getSnapshot().buffer.length,0);
 sessions++;console.log(`PASS session ${tiles}/${seed}: maxSelect=${Math.round(maxSelectMs)}ms`);matrix.push({tiles,seed,steps,maxSelectMs:Math.round(maxSelectMs),peak,ms:Math.round(performance.now()-start)});session.dispose();
}
const report={sessions,hus,extraGroups,maxGroups,matrix};
fs.mkdirSync('temp/hu-route-safety-20261211',{recursive:true});
if(sessions)fs.writeFileSync('temp/hu-route-safety-20261211/'+(process.env.MAJING_HU_REPORT??'session-matrix.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({sessions,hus,extraGroups,maxGroups,manualFaceChanges:0}));

function assertSafePosition(position) {
    return assertPositionInvariants(position, position.inventory ? require('../assets/Game/Domain/EndgamePlanner.ts').isSafeWinningPair : undefined);
}
