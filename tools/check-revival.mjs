/** 普通关复活：真实GameSession事务、独立库存核对、异步扣费及微信广告回调。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,file);
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const {RevivalFlow}=require('../assets/Game/Application/RevivalFlow.ts');
const {boxesIntersect}=require('../assets/Game/Domain/MahjongContacts.ts');
let count=0,serial=0;
async function test(name,run){await run();count++;console.log('PASS '+name);}
const create=level=>new GameSession({level,nextSessionId:()=>`revive-${++serial}`});
const command=(s,kind,more={})=>s.dispatch({kind,sessionId:s.getSnapshot().sessionId,...more});
function lose(level,minMelds=0){
 for(let attempt=1;attempt<=60;attempt++){
  const s=create(level);let rng=attempt;
  for(let move=0;move<120;move++){
   const snap=s.getSnapshot();if(snap.phase==='Lost'){if(snap.melds.length>=minMelds)return s;break;}if(snap.phase==='Won')break;
   const legal=snap.board.filter(b=>b.selectable&&b.definition.cards.length<=snap.bufferCapacity-snap.occupiedSlots);if(!legal.length)break;
   rng=(Math.imul(rng,1664525)+1013904223)>>>0;
   const result=command(s,'select',{blockId:legal[rng%legal.length].definition.id});assert.equal(result.accepted,true);
  }
 }
 throw Error('未找到正常选牌产生的满槽失败');
}
const level=generateLevel(2,20261125).level;
function target(s){const old=s.getSnapshot();return{
 isCurrent:()=>s.getSnapshot().sessionId===old.sessionId&&s.getSnapshot().revision===old.revision,
 commit:()=>command(s,'revive',{failureRevision:old.revision}).accepted,
};}
function flow(balance,ad='completed',extra={}){
 const state={stored:balance,ads:0,writes:[]};
 const f=new RevivalFlow({load:async()=>state.stored,save:async value=>{state.stored={...value};state.writes.push({...value});},
  showAd:async()=>{state.ads++;return{status:ad};},...extra});
 return{f,state};
}
await test('满槽复活守恒：整槽退回、连牌不拆、其他牌不改、时间与凑副不变',()=>{
 const s=lose(level),before=s.getSnapshot();assert.equal(before.terminal.reason,'full-buffer-stable');
 const revived=command(s,'revive',{failureRevision:before.revision});assert.equal(revived.accepted,true);
 const after=revived.snapshot;assert.equal(after.sessionId,before.sessionId);assert.equal(after.revision,before.revision+1);
 assert.equal(after.terminal,null);assert.equal(after.occupiedSlots,0);assert.equal(after.buffer.length,0);
 assert.deepEqual(after.melds,before.melds);assert.equal(after.remainingSeconds,before.remainingSeconds);assert.equal(after.moveCount,before.moveCount);
 for(const b of before.board)assert.deepEqual(after.board.find(a=>a.definition.id===b.definition.id).placement,b.placement);
 for(const b of before.buffer)assert.deepEqual(after.board.find(a=>a.definition.id===b.blockId).definition.cards,b.cards);
 assert.equal(after.board.reduce((n,b)=>n+b.definition.cards.length,0),before.board.reduce((n,b)=>n+b.definition.cards.length,0)+before.occupiedSlots);
 assert.deepEqual(after.audit.blocks.map(b=>[b.blockId,b.tileCount]),before.audit.blocks.map(b=>[b.blockId,b.tileCount]));
 const asTile=b=>({id:b.definition.id,count:b.definition.cards.length,pose:b.placement.pile});
 for(const returned of after.board.filter(b=>before.buffer.some(old=>old.blockId===b.definition.id)))
  for(const other of after.board.filter(b=>b!==returned))assert.equal(boxesIntersect(asTile(returned),asTile(other)),false,`${returned.definition.id}/${other.definition.id}`);
 assert.equal(command(s,'revive',{failureRevision:before.revision}).accepted,false);
});
await test('已凑副的满槽复活仍保留整副与非目标牌',()=>{
 const s=lose(generateLevel(6,7131,DIFFICULTY_PROFILES[1]).level,1),before=s.getSnapshot();
 assert.ok(before.melds.length>0,'样本需先产生凑副');
 assert.equal(command(s,'revive',{failureRevision:before.revision}).accepted,true);
 assert.deepEqual(s.getSnapshot().melds,before.melds);
});
await test('资源1+1只扣一次并恢复真实普通关',async()=>{
 const s=lose(level),{f,state}=flow({stars:1,energy:1});await f.init();
 const t=target(s),first=f.attempt(t);assert.equal(await f.attempt(t),'busy');
 assert.equal(await first,'revived-resources');assert.deepEqual(f.balance,{stars:0,energy:0});
 assert.deepEqual(state.stored,{stars:0,energy:0});assert.equal(state.ads,0);assert.equal(state.writes.length,1);
 assert.equal(await f.attempt(t),'stale');assert.equal(state.writes.length,1);
});
for(const balance of [{stars:0,energy:5},{stars:7,energy:0},{stars:0,energy:0}])await test(`缺少任一资源走视频免费复活 ${JSON.stringify(balance)}`,async()=>{
 const s=lose(level),{f,state}=flow(balance);await f.init();assert.equal(await f.attempt(target(s)),'revived-ad');
 assert.deepEqual(f.balance,balance);assert.deepEqual(state.stored,balance);assert.equal(state.ads,1);assert.equal(state.writes.length,0);
});
for(const status of ['canceled','failed','unsupported','requested'])await test(`视频${status}不奖励不扣费`,async()=>{
 const s=lose(level),before=s.getSnapshot(),{f,state}=flow({stars:0,energy:1},status);await f.init();
 assert.equal(await f.attempt(target(s)),status==='requested'?'failed':status);assert.deepEqual(s.getSnapshot(),before);assert.equal(state.writes.length,0);
});
await test('擂台视频完整观看才扣1星星和1体力，同一次失败只结算一次', async () => {
    let completeVideo;
    let commits = 0;
    const { f, state } = flow({ stars: 2, energy: 3 }, 'completed', {
        showAd: () => new Promise(resolve => { completeVideo = resolve; }),
    });
    await f.init();
    const t = { isCurrent: () => commits === 0, commit: () => { commits++; return true; } };
    const pending = f.attempt(t, 'ad-and-resources');
    assert.equal(await f.attempt(t, 'ad-and-resources'), 'busy');
    assert.equal(commits, 0);
    assert.deepEqual(state.writes, []);
    completeVideo({ status: 'completed' });
    assert.equal(await pending, 'revived-paid-ad');
    assert.deepEqual(state.writes, [{ stars: 1, energy: 2 }]);
    assert.equal(await f.attempt(t, 'ad-and-resources'), 'stale');
    assert.equal(commits, 1);
});
await test('擂台余额不足、视频取消、旧局回执不扣费；提交被拒整笔退回', async () => {
    const balance = { stars: 2, energy: 3 };
    const noCommit = { isCurrent: () => true, commit: () => assert.fail('不应复活') };
    for (const short of [{ stars: 0, energy: 1 }, { stars: 1, energy: 0 }]) {
        const { f, state } = flow(short);
        await f.init();
        assert.equal(await f.attempt(noCommit, 'ad-and-resources'), 'insufficient-resources');
        assert.equal(state.ads, 0);
        assert.deepEqual(state.writes, []);
    }
    const canceled = flow(balance, 'canceled');
    await canceled.f.init();
    assert.equal(await canceled.f.attempt(noCommit, 'ad-and-resources'), 'canceled');
    assert.deepEqual(canceled.state.writes, []);
    let current = true;
    const stale = flow(balance, 'completed', { showAd: async () => { current = false; return { status: 'completed' }; } });
    await stale.f.init();
    assert.equal(await stale.f.attempt({ ...noCommit, isCurrent: () => current }, 'ad-and-resources'), 'stale');
    assert.deepEqual(stale.state.writes, []);
    const rejected = flow(balance);
    await rejected.f.init();
    assert.equal(await rejected.f.attempt({ ...noCommit, commit: () => false }, 'ad-and-resources'), 'rejected');
    assert.deepEqual(rejected.state.writes, [{ stars: 1, energy: 2 }, balance]);
});
await test('广告迟到或销毁不复活新一局',async()=>{
 for(const dispose of [false,true]){
  let finish;const s=lose(level),{f,state}=flow({stars:0,energy:0},undefined,{showAd:()=>new Promise(r=>finish=r)});await f.init();
  const pending=f.attempt(target(s));if(dispose)f.dispose();else command(s,'restart');
  const snap=s.getSnapshot();finish({status:'completed'});assert.equal(await pending,'stale');assert.deepEqual(s.getSnapshot(),snap);assert.equal(state.writes.length,0);
 }
});
await test('扣费保存中换局：整笔退款',async()=>{
 let finish;const s=lose(level),writes=[];
 const {f}=flow({stars:2,energy:3},undefined,{save:async b=>{writes.push({...b});if(writes.length===1)await new Promise(r=>finish=r);}});
 await f.init();const pending=f.attempt(target(s));command(s,'restart');finish();assert.equal(await pending,'stale');
 assert.deepEqual(writes,[{stars:1,energy:2},{stars:2,energy:3}]);assert.deepEqual(f.balance,{stars:2,energy:3});
});
await test('保存失败不复活；事务拒绝退费；退款失败锁定资源',async()=>{
 const s=lose(level),before=s.getSnapshot();
 const failed=flow({stars:1,energy:1},undefined,{save:async()=>{throw Error('disk');}});await failed.f.init();
 assert.equal(await failed.f.attempt(target(s)),'save-failed');assert.deepEqual(s.getSnapshot(),before);
 const rejected=flow({stars:1,energy:1});await rejected.f.init();
 assert.equal(await rejected.f.attempt({isCurrent:()=>true,commit:()=>false}),'rejected');assert.deepEqual(rejected.state.stored,{stars:1,energy:1});
 let writes=0;const refund=flow({stars:1,energy:1},undefined,{save:async()=>{if(++writes===2)throw Error('disk');}});await refund.f.init();
 assert.equal(await refund.f.attempt({isCurrent:()=>true,commit:()=>false}),'refund-failed');assert.equal(refund.f.balance,null);
});
await test('超时未获补时规则：不开放复活命令；非失败及旧版本不能复活',()=>{
 const s=create(level),initial=s.getSnapshot();assert.equal(command(s,'revive',{failureRevision:0}).accepted,false);
 assert.equal(command(s,'advance-time',{elapsedMs:initial.roundSeconds*1000}).accepted,true);const before=s.getSnapshot();assert.equal(before.terminal.reason,'time-expired');
 assert.equal(command(s,'revive',{failureRevision:before.revision}).accepted,false);assert.deepEqual(s.getSnapshot(),before);
 const lost=lose(level);assert.equal(command(lost,'revive',{failureRevision:lost.getSnapshot().revision-1}).accepted,false);
 assert.equal(lost.dispatch({kind:'revive',sessionId:initial.sessionId,failureRevision:0}).accepted,false);
});
await test('普通移出与复活共用整槽退回',()=>{
 const s=create(generateLevel(1,1).level);command(s,'select',{blockId:'B01'});command(s,'select',{blockId:'B03'});
 const before=s.getSnapshot();assert.equal(before.buffer.length,2);assert.equal(command(s,'use-tool',{tool:'remove'}).accepted,true);
 assert.equal(s.getSnapshot().buffer.length,0);assert.equal(s.getSnapshot().board.length,before.board.length+2);
});
await test('48/72/108/132/190张五档复活保持所有牌面和实体数',()=>{
 for(const profile of DIFFICULTY_PROFILES){
  const s=lose(generateLevel(12,8181,profile).level),before=s.getSnapshot();
  assert.equal(command(s,'revive',{failureRevision:before.revision}).accepted,true);
  const after=s.getSnapshot();assert.equal(after.audit.totalTileCount,profile.tiles);assert.equal(after.occupiedSlots,0);
  for(const block of before.board)assert.deepEqual(after.board.find(b=>b.definition.id===block.definition.id).placement,block.placement);
  for(const block of before.buffer)assert.deepEqual(after.board.find(b=>b.definition.id===block.blockId).definition.cards,block.cards);
 }
});
await test('钱包初始值、异常余额与重新载入',async()=>{
 const empty=flow(null);await empty.f.init();assert.deepEqual(empty.f.balance,{stars:0,energy:6});
 for(const balance of [{stars:-1,energy:1},{stars:1.5,energy:1},{stars:1,energy:7}]){
  const {f}=flow(balance);await assert.rejects(()=>f.init(),/Invalid revival wallet/);assert.equal(f.balance,null);
 }
 const loaded=flow({stars:3,energy:2});await loaded.f.init();
 assert.equal(await loaded.f.attempt({isCurrent:()=>true,commit:()=>true}),'revived-resources');
 const reloaded=flow(loaded.state.stored);await reloaded.f.init();assert.deepEqual(reloaded.f.balance,{stars:2,energy:1});
});
// 真实框架传输层+微信回调替身：重复/乱序回调最终只奖励一次。
const originalLoad=Module._load;
Module._load=function(id,...args){if(id==='cc')return{sys:{platform:'wechat',Platform:{WECHAT_GAME:'wechat'}}};return originalLoad.call(this,id,...args);};
const {PlatformManager}=require('../assets/Framework/Core/Platform/PlatformManager.ts');
await test('微信广告传输：只认可isEnded=true，重复回调仅结算一次并回收',async()=>{
 for(const result of [{isEnded:true},{isEnded:false},undefined]){
  let close,fail,destroyed=0;
  globalThis.wx={createRewardedVideoAd:()=>({onClose:cb=>close=cb,offClose:()=>{},onError:cb=>fail=cb,offError:()=>{},
   show:async()=>{},load:async()=>{},destroy:()=>destroyed++})};
  const ad=PlatformManager.Instance.adapter.showRewardAd('adunit-test');
  close(result);close({isEnded:true});fail(Error('late'));const outcome=await ad;
  assert.equal(outcome.status,result?.isEnded===true?'completed':'canceled');assert.equal(destroyed,0);PlatformManager.Instance.adapter.disposeRewardAds();assert.equal(destroyed,1);
 }
 delete globalThis.wx;
});
console.log(JSON.stringify({revivalChecks:count,enginePhysics:'not exercised by Node',wechatRealAds:'requires configured adUnitId and device'}));
