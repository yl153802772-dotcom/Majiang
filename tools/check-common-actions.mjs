import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,file);
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {RewardedActionFlow}=require('../assets/Game/Application/RewardedActionFlow.ts');
const {replay}=require('../assets/Game/Application/GameReplay.ts');
const {tableRotation,boxesIntersect}=require('../assets/Game/Domain/MahjongContacts.ts');
let serial=0,count=0;
const make=level=>new GameSession({level:level??generateLevel(1,91).level,nextSessionId:()=>`actions-${++serial}`});
const cmd=(s,kind,more={})=>s.dispatch({kind,sessionId:s.getSnapshot().sessionId,...more});
const select=(s,id)=>assert.equal(cmd(s,'select',{blockId:id}).accepted,true,id);
const expand=s=>assert.equal(cmd(s,'expand-buffer',{expectedCapacity:s.getSnapshot().bufferCapacity}).accepted,true);
async function test(name,run){await run();count++;console.log('PASS '+name);}
await test('六格起步、逐次解锁至八格、拒绝重复与第九格',()=>{
 const s=make(),original=s.getSnapshot();assert.equal(original.bufferCapacity,6);
 expand(s);let snapshot=s.getSnapshot();assert.equal(snapshot.bufferCapacity,7);assert.deepEqual(snapshot.board,original.board);
 assert.equal(cmd(s,'expand-buffer',{expectedCapacity:6}).accepted,false);assert.deepEqual(s.getSnapshot(),snapshot);
 expand(s);snapshot=s.getSnapshot();assert.equal(snapshot.bufferCapacity,8);
 assert.equal(cmd(s,'expand-buffer',{expectedCapacity:8}).accepted,false);assert.deepEqual(s.getSnapshot(),snapshot);
});
for(const capacity of [6,7,8])await test(`${capacity}格硬容量：不能靠随后吃碰绕过剩余一格`,()=>{
 const s=make();while(s.getSnapshot().bufferCapacity<capacity)expand(s);
 for(const id of ['B01','B03','B05','B08'])select(s,id); // 1+1+1+2=5，不产生组合。
 if(capacity>=7)select(s,'B09');if(capacity>=8)select(s,'B10');
 const before=s.getSnapshot();assert.equal(before.occupiedSlots,capacity-1);
 for(const id of ['B04','B06']){const result=cmd(s,'select',{blockId:id});assert.equal(result.accepted,false);assert.equal(result.reason,'insufficient-space');assert.deepEqual(s.getSnapshot(),before);}
});
for(const capacity of [6,7,8])await test(`${capacity}格稳定满槽立即失败，复活保留容量，重开归六`,()=>{
 const s=make();while(s.getSnapshot().bufferCapacity<capacity)expand(s);
 for(const id of ['B01','B03','B06','B08'])select(s,id);
 if(capacity>=7)select(s,'B09');if(capacity>=8)select(s,'B10');
 const failed=s.getSnapshot();assert.equal(failed.occupiedSlots,capacity);assert.equal(failed.terminal.reason,'full-buffer-stable');
 assert.equal(cmd(s,'expand-buffer',{expectedCapacity:capacity}).accepted,false);
 assert.equal(cmd(s,'revive',{failureRevision:failed.revision}).accepted,true);assert.equal(s.getSnapshot().bufferCapacity,capacity);assert.equal(s.getSnapshot().buffer.length,0);
 assert.equal(cmd(s,'restart').accepted,true);assert.equal(s.getSnapshot().bufferCapacity,6);
});
await test('跨关归六，扩槽不改变牌桌、计时、操作数及凑副',()=>{
 let index=0;const a=generateLevel(1,7),b=generateLevel(2,9);
 const s=new GameSession({level:a.level,nextSessionId:()=>`next-${++index}`,nextLevel:()=>b.level});
 const before=s.getSnapshot();expand(s);expand(s);const expanded=s.getSnapshot();
 assert.deepEqual(expanded.board,before.board);assert.equal(expanded.remainingSeconds,before.remainingSeconds);assert.equal(expanded.moveCount,0);
 for(const id of a.route){if(s.getSnapshot().phase==='Won')break;select(s,id);}
 assert.equal(s.getSnapshot().phase,'Won');assert.equal(cmd(s,'next-level').accepted,true);assert.equal(s.getSnapshot().bufferCapacity,6);
});
await test('容量进入回放摘要，旧版本不能混用',()=>{
 const level=generateLevel(1,1).level;
 const result=replay(level,{levelId:level.id,contentVersion:level.contentVersion,commands:[
  {kind:'expand-buffer',sessionId:'replay-1',expectedCapacity:6},
  {kind:'expand-buffer',sessionId:'replay-1',expectedCapacity:7},
 ]});assert.equal(result.final.bufferCapacity,8);
 assert.throws(()=>replay(level,{levelId:level.id,contentVersion:'endless-v8',commands:[]}));
});
for(const status of ['canceled','failed','unsupported','requested'])await test(`扩槽广告${status}：不提交、不发奖`,async()=>{
 const s=make(),before=s.getSnapshot();let calls=0;
 const flow=new RewardedActionFlow(async()=>({status}));
 const result=await flow.attempt('expand-buffer',{isCurrent:()=>true,commit:()=>{calls++;return cmd(s,'expand-buffer',{expectedCapacity:6}).accepted;}});
 assert.equal(result,status==='requested'?'failed':status);assert.equal(calls,0);assert.deepEqual(s.getSnapshot(),before);
});
await test('广告完成只提交一次，扩槽与翻面共用单一队列防连点',async()=>{
 const s=make();let finish,calls=0;
 const flow=new RewardedActionFlow(()=>new Promise(resolve=>finish=resolve));
 const target={isCurrent:()=>s.getSnapshot().bufferCapacity===6,commit:()=>{calls++;return cmd(s,'expand-buffer',{expectedCapacity:6}).accepted;}};
 const waiting=flow.attempt('expand-buffer',target);assert.equal(await flow.attempt('flip',target),'busy');
 finish({status:'completed'});assert.equal(await waiting,'applied');assert.equal(calls,1);assert.equal(s.getSnapshot().bufferCapacity,7);
 assert.equal(await flow.attempt('expand-buffer',target),'stale');
});
await test('换局和销毁后广告迟到，不对新局解锁',async()=>{
 for(const dispose of [false,true]){
  const s=make();const old=s.getSnapshot().sessionId;let finish;
  const flow=new RewardedActionFlow(()=>new Promise(resolve=>finish=resolve));
  const waiting=flow.attempt('expand-buffer',{isCurrent:()=>s.getSnapshot().sessionId===old,commit:()=>cmd(s,'expand-buffer',{expectedCapacity:6}).accepted});
  if(dispose)flow.dispose();else cmd(s,'restart');
  finish({status:'completed'});assert.equal(await waiting,'stale');assert.equal(s.getSnapshot().bufferCapacity,6);
 }
});
await test('一次翻正所有可点击倒扣/侧位，包括完整联牌，遮挡牌保持原样',()=>{
 const source=generateLevel(2,2).level;
 const custom={B01:{x:100,y:250,depth:200,tilt:180},B02:{x:500,y:300,depth:300,tilt:90},B03:{x:350,y:500,depth:200,tilt:180},B04:{x:350,y:500,depth:400,tilt:180}};
 const level={...source,concealedBlocks:{B01:'back',B02:'edge',B03:'back',B04:'back'},placements:source.placements.map((p,i)=>{
  const override=custom[p.blockId]??{x:120+i%3*180,y:800+i%2*100,depth:500+i*60,tilt:0};
  return {...p,pile:{...p.pile,...override,angle:0,rotation:tableRotation(0,override.tilt)}};
 })};
 const s=make(level),before=s.getSnapshot();assert.equal(before.board.find(b=>b.definition.id==='B03').selectable,false);
 const targets=before.board.filter(b=>b.selectable&&b.concealed).map(b=>b.definition.id);assert.deepEqual(targets,['B01','B02','B04']);
 const r=cmd(s,'use-tool',{tool:'flip'});assert.equal(r.accepted,true);assert.deepEqual(r.events[0].payload.blockIds,targets);
 const after=s.getSnapshot();assert.equal(after.bufferCapacity,6);assert.equal(after.audit.totalTileCount,48);
 assert.equal(after.board.find(b=>b.definition.id==='B02').definition.cards.length,2);
 assert.equal(after.remainingSeconds,before.remainingSeconds);assert.deepEqual(after.buffer,before.buffer);assert.deepEqual(after.melds,before.melds);
 for(const block of after.board){const old=before.board.find(b=>b.definition.id===block.definition.id);assert.deepEqual(block.definition,old.definition);
  if(targets.includes(block.definition.id)){assert.equal(block.concealed,undefined);assert.equal(block.placement.pile.tilt,0);}
  else { assert.deepEqual(block.placement,old.placement);assert.equal(block.concealed,old.concealed); }
 }
 for(const id of targets){const a=after.board.find(b=>b.definition.id===id);for(const b of after.board.filter(b=>b!==a))
  assert.equal(boxesIntersect({id,count:a.definition.cards.length,pose:a.placement.pile},{id:b.definition.id,count:b.definition.cards.length,pose:b.placement.pile}),false);}
 assert.equal(after.board.find(b=>b.definition.id==='B03').concealed,'back');
});
console.log(JSON.stringify({commonActionChecks:count,base:6,max:8,realAds:'not configured'}));
