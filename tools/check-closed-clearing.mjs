/** HU-CLOSED：独立匹配搜索、任意合法分支、正式会话与洗牌验证；不代签微信/真机。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const {closedClearingUnits,remainingClosedUnits}=require('../assets/Game/Domain/ClosedClearing.ts');
const {enumerateCandidates}=require('../assets/Game/Domain/CombinationResolver.ts');
const {deriveGroupState,assertPositionInvariants}=require('../assets/Game/Domain/GameState.ts');
const {selectPairCleanupTargets}=require('../assets/Game/Domain/HandResolver.ts');
const {validateLevel}=require('../assets/Game/Domain/LevelValidator.ts');
const {isUltimateUnit}=require('../assets/Game/Domain/UltimateResolver.ts');
const {verifyClearingRoute}=require('../assets/Game/Domain/EndgamePlanner.ts');
// 不调用生产配方/结构证书推导预期。
const equal=(a,b)=>a.suit===b.suit&&a.rank===b.rank;
function legal(a,b){const cards=a.cards.concat(b.cards);if(cards.length===4)return cards.every(c=>equal(c,cards[0]));if(cards.length!==3)return false;if(cards.every(c=>equal(c,cards[0])))return true;const ranks=cards.map(c=>c.rank).sort((a,b)=>a-b);return ['wan','tong','tiao'].includes(cards[0].suit)&&cards.every(c=>c.suit===cards[0].suit)&&ranks[1]===ranks[0]+1&&ranks[2]===ranks[1]+1;}
function canPairAll(blocks){if(!blocks.length)return true;for(let i=1;i<blocks.length;i++)if(legal(blocks[0],blocks[i])&&canPairAll(blocks.filter((_,j)=>j!==0&&j!==i)))return true;return false;}
const card=rank=>({suit:'tong',rank}),S=rank=>({kind:'single',cards:[card(rank)]}),D=rank=>({kind:'identicalPair',cards:[card(rank),card(rank)]});
const seq=(a,b)=>({kind:b-a===1?'sequencePair':'gapPair',cards:[card(a),card(b)]});
function position(specs,phase='Collecting'){
 const blocks=specs.map((s,i)=>({definition:{...s,id:'B'+String(i+1).padStart(2,'0'),groupId:'G'+String(Math.floor(i/2)+1).padStart(2,'0')},placement:{blockId:'B'+String(i+1).padStart(2,'0'),x:0,y:0,layer:1,blockedBy:[],coveredBy:[]},location:'board',enterOrder:null}));
 const byId=new Map(blocks.map(b=>[b.definition.id,b]));
 const groups=Array.from({length:blocks.length/2},(_,i)=>deriveGroupState({definition:{id:blocks[i*2].definition.groupId,blockIds:[blocks[i*2].definition.id,blocks[i*2+1].definition.id]},integrity:'intact',everBroken:false},byId));
 return {closedUnits:true,phase,blocks,groups,bufferIds:[],melds:[],logicalLocks:[],bufferCapacity:6,inventory:{blockIds:blocks.map(b=>b.definition.id),groupIds:groups.map(g=>g.definition.id),totalTiles:blocks.reduce((n,b)=>n+b.definition.cards.length,0),maxCopies:8}};
}
// 旧“一条解”反例必须被新生成约束拒绝，不能偷偷修改普通配方。
const unsafe=[S(1),D(1),S(4),seq(2,3)].map((s,i)=>({...s,id:'B'+i}));
assert.ok(canPairAll(unsafe));assert.equal(closedClearingUnits(unsafe),null);assert.ok(legal(unsafe[0],unsafe[3]));assert.equal(canPairAll([unsafe[1],unsafe[2]]),false);
// 小样本穷举每个实际合法删除分支，以及其中每块将与每种同面伙伴的整组收尾。
const small=generateLevel(2,3).level.blocks.slice(0,14),seen=new Set();let states=0,ordinaryTransitions=0,eyes=0,chosenEyeChecks=0;
function explore(blocks){const key=blocks.map(b=>b.id).sort().join(',');if(seen.has(key))return;seen.add(key);states++;assert.ok(canPairAll(blocks));assert.notEqual(closedClearingUnits(blocks),null);
 for(const eye of blocks.filter(b=>b.kind==='identicalPair')){
  const p={closedUnits:true,blocks:blocks.map(definition=>({definition,location:definition.id===eye.id?'pair':'board',enterOrder:null})),groups:[]};
  const cleanup=selectPairCleanupTargets(p,{pairKind:'doubleBlock',blockIds:[eye.id],cards:eye.cards});assert.equal(cleanup.length,1);
  const partner=blocks.find(b=>b.id===cleanup[0].blockId);assert.ok(legal(eye,partner));assert.ok(canPairAll(blocks.filter(b=>b.id!==eye.id&&b.id!==partner.id)));chosenEyeChecks++;
 }
 for(let i=0;i<blocks.length;i++)for(let j=i+1;j<blocks.length;j++)if(legal(blocks[i],blocks[j])){const rest=blocks.filter((_,k)=>k!==i&&k!==j);ordinaryTransitions++;assert.ok(canPairAll(rest));if(blocks[i].kind==='identicalPair'||blocks[j].kind==='identicalPair')eyes++;explore(rest);}}
explore(small);
// 原组的单五筒已用于跨组碰；留下的两个双五筒必须互补成杠，任意一个作将均立即胡。
let explicitHus=0;
for(const selected of ['B02','B04']){
 let p=position([S(5),D(5),D(5),D(5),S(6),D(6),S(7),D(7),S(8),D(8)],'Tenpai');
 const pairs=[['B01','B03'],['B05','B06'],['B07','B08'],['B09','B10']];
 p.melds=pairs.map((ids,i)=>({meldId:'M0'+(i+1),kind:'peng',blockIds:ids,cards:Array(3).fill(card(i===0?5:i+5))}));
 const removed=new Set(pairs.flat());p.blocks=p.blocks.map((b,i)=>removed.has(b.definition.id)?{...b,location:'meld',enterOrder:i+1}:b);
 const byId=new Map(p.blocks.map(b=>[b.definition.id,b]));p.groups=p.groups.map(g=>deriveGroupState(g,byId));
 const session=new GameSession({level:generateLevel(2,1).level,nextSessionId:()=> 'cross-eye'});session.position=p;session.awaitingDealPose=false;session.snapshot=session.buildSnapshot(p,'cross-eye',0);
 const before=JSON.stringify(p.blocks.map(b=>b.definition)),r=session.dispatch({kind:'select',sessionId:session.getSnapshot().sessionId,blockId:selected});
 assert.ok(r.accepted);assert.equal(r.snapshot.phase,'Won');assert.equal(r.snapshot.deferredWinningPair,false);
 const hu=r.events.find(e=>e.kind==='ultimate-resolved');assert.ok(hu);assert.equal(hu.payload.pairCleanup.length,1);assert.equal(hu.payload.pairCleanup[0].cards.length,2);assert.notEqual(hu.payload.pairCleanup[0].blockId,selected);
 assert.equal(JSON.stringify(session.position.blocks.map(b=>b.definition)),before);explicitHus++;session.dispose();
}
// 将牌先在底槽，玩家继续完成第四副；同事务必须胡，不能等待再次点将牌。
{
 const p=position([D(5),S(5),S(1),D(1),S(2),D(2),S(3),D(3),S(4),D(4)]);
 p.melds=[0,1,2].map(i=>({meldId:'M0'+(i+1),kind:'peng',blockIds:['B'+String(i*2+3).padStart(2,'0'),'B'+String(i*2+4).padStart(2,'0')],cards:Array(3).fill(card(i+1))}));
 const counted=new Set(p.melds.flatMap(m=>m.blockIds));
 p.blocks=p.blocks.map((b,i)=>b.definition.id==='B01'?{...b,location:'buffer',enterOrder:1}:counted.has(b.definition.id)?{...b,location:'meld',enterOrder:i+2}:b);
 p.bufferIds=['B01'];const byId=new Map(p.blocks.map(b=>[b.definition.id,b]));p.groups=p.groups.map(g=>deriveGroupState(g,byId));
 const s=new GameSession({level:generateLevel(2,1).level,nextSessionId:()=> 'existing-closed-eye'});s.position=p;s.awaitingDealPose=false;s.snapshot=s.buildSnapshot(p,'existing-closed-eye',0);
 assert.ok(s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:'B09'}).accepted);
 const r=s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:'B10'});
 assert.ok(r.accepted);assert.equal(r.snapshot.phase,'Won');assert.equal(r.events.filter(e=>e.kind==='ultimate-resolved').length,1);assert.equal(r.snapshot.deferredWinningPair,false);explicitHus++;s.dispose();
}
// 两单牌不再作将；字牌相邻也不能吃。
const two=position([S(1),S(1)]);two.phase='Tenpai';two.blocks=two.blocks.map((b,i)=>({...b,location:'buffer',enterOrder:i+1}));two.bufferIds=two.blocks.map(b=>b.definition.id);assert.equal(enumerateCandidates(two).length,0);
// 补将不能占用高番原来的奖励名额：清碰5组，另补将1组，足够时必须清满。
{
 const p=position([D(9),S(9),...[4,5,6,7,8,1,2,3,1].flatMap(n=>[S(n),D(n)])],'Tenpai');
 const activeCount=12;
 p.melds=[0,1,2,3].map(i=>({meldId:'M0'+(i+1),kind:'peng',blockIds:p.blocks.slice(activeCount+i*2,activeCount+i*2+2).map(b=>b.definition.id),cards:Array(3).fill(card([1,2,3,1][i]))}));
 p.blocks=p.blocks.map((b,i)=>i>=activeCount?{...b,location:'meld',enterOrder:i+1}:b);
 const indexed=new Map(p.blocks.map(b=>[b.definition.id,b]));p.groups=p.groups.map(g=>deriveGroupState(g,indexed));
 const s=new GameSession({level:generateLevel(2,1).level,nextSessionId:()=> 'high-fan-budget'});s.position=p;s.awaitingDealPose=false;s.snapshot=s.buildSnapshot(p,'high-fan-budget',0);
 const r=s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:'B01'});assert.ok(r.accepted);
 const hu=r.events.find(e=>e.kind==='ultimate-resolved');assert.equal(hu.payload.fan,'qingpeng');assert.equal(hu.payload.targets.length,5);assert.equal(hu.payload.pairCleanup.length,1);assert.equal(r.snapshot.phase,'Won');s.dispose();
}
const seeds=process.env.MAJING_CLOSED_SEEDS?process.env.MAJING_CLOSED_SEEDS.split(',').map(Number):[1,7,19];
const matrix=[];let hus=0,randomSessions=0,randomSelections=0,faceKinds=new Set();
for(const tiles of [16,48,72,108,180,216,324])for(const seed of seeds){
 const t=performance.now(),g=generateLevel(tiles===16?1:2,seed,{...DIFFICULTY_PROFILES[2],tiles}),generationMs=performance.now()-t;assert.deepEqual(validateLevel(g.level),[]);
 g.level.blocks.forEach(b=>b.cards.forEach(c=>faceKinds.add(c.suit+':'+c.rank)));
 const session=new GameSession({level:g.level,nextSessionId:()=> 'closed-'+tiles+'-'+seed});assert.ok(verifyClearingRoute(session.position,g.route));const original=JSON.stringify(session.position.blocks.map(b=>b.definition));let maxSelectMs=0,localHu=0;
 for(const id of g.route){if(session.getSnapshot().phase==='Won')break;const t=performance.now(),r=session.dispatch({kind:'select',sessionId:session.getSnapshot().sessionId,blockId:id});maxSelectMs=Math.max(maxSelectMs,performance.now()-t);assert.ok(r.accepted);assert.equal(JSON.stringify(session.position.blocks.map(b=>b.definition)),original);assert.notEqual(remainingClosedUnits(session.position),null);assertPositionInvariants(session.position);
  for(const e of r.events)if(e.kind==='ultimate-resolved'){localHu++;assert.equal(e.payload.hand.pair.pairKind,'doubleBlock');assert.equal(e.payload.pairCleanup.length,1);if(e.payload.fan==='pinghu')assert.equal(e.payload.targets.length,0);for(const unit of e.payload.targets)assert.ok(legal(unit.blocks[0].definition,unit.blocks[1].definition));}}
 assert.equal(session.getSnapshot().phase,'Won');assert.equal(session.getSnapshot().board.length,0);assert.equal(session.getSnapshot().occupiedSlots,0);hus+=localHu;session.dispose();
 // 自由选择实际合法组合，去掉布局仅隔离验证消除规则；不依赖开局推荐路线或原组。
 if(tiles!==16){const level={...g.level,placements:g.level.placements.map(p=>({...p,pile:undefined,coveredBy:[],blockedBy:[]})),concealedBlocks:{}};const s=new GameSession({level,nextSessionId:()=> 'random-'+tiles+'-'+seed});let rng=seed;
  while(s.getSnapshot().phase!=='Won'){
   const live=s.position.blocks.filter(b=>b.location==='board');const choices=[];
   if(s.position.phase==='Tenpai')for(const b of live)if(b.definition.kind==='identicalPair')choices.push([b.definition.id]);
   if(!choices.length)for(let i=0;i<live.length;i++)for(let j=i+1;j<live.length;j++)if(legal(live[i].definition,live[j].definition))choices.push([live[i].definition.id,live[j].definition.id]);
   assert.ok(choices.length,'合法组合不能耗尽后剩孤牌');rng=(Math.imul(rng,1664525)+1013904223)>>>0;
   for(const id of choices[rng%choices.length]){if(s.getSnapshot().phase==='Won'||!s.position.blocks.some(b=>b.definition.id===id&&b.location==='board'))break;const r=s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:id});assert.ok(r.accepted);assert.notEqual(remainingClosedUnits(s.position),null);assert.equal(r.snapshot.deferredWinningPair,false);randomSelections++;}
  }assert.equal(s.getSnapshot().occupiedSlots,0);randomSessions++;s.dispose();}
 matrix.push({tiles,seed,generationMs:Math.round(generationMs),maxSelectMs:Math.round(maxSelectMs),hu:localHu,ms:Math.round(performance.now()-t)});console.log('PASS '+JSON.stringify(matrix.at(-1)));
}
const report={states,ordinaryTransitions,eyes,chosenEyeChecks,explicitHus,realSessions:matrix.length,hus,randomSessions,randomSelections,faceKinds:faceKinds.size,faceChangesDuringHu:0,ordinaryLinkedClears:0,matrix,notVerified:['微信开发者工具','手机真机']};
fs.mkdirSync('temp/hu-closed-units-20261212',{recursive:true});fs.writeFileSync('temp/hu-closed-units-20261212/'+(process.env.MAJING_CLOSED_REPORT??'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({...report,matrix:undefined}));
