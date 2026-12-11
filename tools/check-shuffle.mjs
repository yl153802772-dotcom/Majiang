/** 不使用规划器的成功布尔作预期：把证明逐步交给正式GameSession，核对真实Won及库存。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts');
const {GameSession,SHUFFLE_PLANNING_BUDGET_MS}=require('../assets/Game/Application/GameSession.ts');
const {SHUFFLE_PRESENTATION}=require('../assets/Game/Config/PresentationConfig.ts');
const {redealBoard}=require('../assets/Game/Domain/BoardTools.ts');
const {canVirtualInsert}=require('../assets/Game/Domain/TerminalRules.ts');
const {assertPositionInvariants,deriveGroupState}=require('../assets/Game/Domain/GameState.ts');
let serial=0,checked=0,declined=0,maxMs=0;const report=[];
const cmd=(s,kind,extra={})=>s.dispatch({kind,sessionId:s.getSnapshot().sessionId,...extra});
function exercise(tiles,seed,prefix,randomPicks=false){
 const g=generateLevel(2,seed,{...DIFFICULTY_PROFILES[2],tiles});
 const s=new GameSession({level:g.level,nextSessionId:()=>`shuffle-${++serial}`,nowMs:()=>performance.now()});
 let random=seed;const next=()=>((random=(Math.imul(random,1664525)+1013904223)>>>0)/4294967296);
 for(let i=0;i<prefix;i++){
  const moves=s.getSnapshot().board.filter(b=>canVirtualInsert(s.position,b.definition.id).legal);
  if(!moves.length||s.getSnapshot().terminal)break;
  const id=randomPicks?moves[Math.floor(next()*moves.length)].definition.id:g.route[i];
  if(!id)break;const r=cmd(s,'select',{blockId:id});assert.equal(r.accepted,true,JSON.stringify({tiles,seed,prefix,id,r}));
 }
 if(s.getSnapshot().terminal||!s.getSnapshot().board.length)return;
 const before=s.getSnapshot(),outside=s.position.blocks.filter(b=>b.location!=='board'),stateBefore=JSON.stringify(s.position);
 const t=performance.now(),r=cmd(s,'use-tool',{tool:'shuffle'}),ms=performance.now()-t;maxMs=Math.max(maxMs,ms);
 assert.ok(ms+SHUFFLE_PRESENTATION.maxSeconds*1000<3000,`洗牌计算＋铺桌预算超3秒: ${tiles}/${seed}/${prefix}: ${ms}`);
 if(!r.accepted){assert.equal(r.reason,'shuffle-unavailable');assert.deepEqual(s.getSnapshot(),before);assert.equal(JSON.stringify(s.position),stateBefore);declined++;report.push({tiles,seed,prefix,randomPicks,declined:true,ms:Math.round(ms)});return;}
 const proof=r.events.find(e=>e.kind==='tool-used').payload.clearingRoute;assert.ok(Array.isArray(proof)&&proof.length);
 assert.deepEqual(r.snapshot.buffer,before.buffer);assert.deepEqual(r.snapshot.melds,before.melds);assert.equal(r.snapshot.remainingSeconds,before.remainingSeconds);
 assert.equal(r.snapshot.audit.totalTileCount,before.audit.totalTileCount);assert.deepEqual(r.snapshot.board.map(b=>[b.definition.id,b.definition.cards.length]).sort(),before.board.map(b=>[b.definition.id,b.definition.cards.length]).sort());
 for(const b of outside)assert.deepEqual(s.position.blocks.find(a=>a.definition.id===b.definition.id),b);
 assertSafePosition(s.position);
 for(const id of proof){if(s.getSnapshot().phase==='Won')break;const step=cmd(s,'select',{blockId:id});assert.equal(step.accepted,true,JSON.stringify({tiles,seed,prefix,id,step}));assertSafePosition(s.position);}
 assert.equal(s.getSnapshot().phase,'Won',JSON.stringify({tiles,seed,prefix,randomPicks,buffer:s.getSnapshot().buffer,board:s.getSnapshot().board.map(b=>b.definition)}));
 assert.equal(s.getSnapshot().board.length,0);assert.equal(s.getSnapshot().buffer.length,0);checked++;report.push({tiles,seed,prefix,randomPicks,steps:proof.length,ms:Math.round(ms)});
}
for(const tiles of [48,72,108,180,216,324])for(const seed of [7,31,97])for(const prefix of [0,5,11])exercise(tiles,seed,prefix);
for(const tiles of [48,180,324])for(let seed=1;seed<=12;seed++)exercise(tiles,seed,3,true);
// 数学上无解的结构（Collecting只剩一个单块）不能冒充成功洗牌，也不能修改输入。
const g=generateLevel(1,1),s=new GameSession({level:g.level,nextSessionId:()=>`impossible-${++serial}`});
const single=s.position.blocks.find(b=>b.definition.kind==='single');
const blocks=s.position.blocks.map(b=>({...b,location:b===single?'board':'removed'})),byId=new Map(blocks.map(b=>[b.definition.id,b]));
const p={...s.position,blocks,groups:s.position.groups.map(g=>deriveGroupState(g,byId)),bufferIds:[],melds:[]};assertSafePosition(p);
const original=JSON.stringify(p);assert.equal(redealBoard(p,123),null);assert.equal(JSON.stringify(p),original);
// 有效规则夹具复现旧保护误拦：Collecting尾盘只剩一个单块时仍须允许合法入槽。
s.position=p;s.snapshot=s.buildSnapshot(p,s.getSnapshot().sessionId,0);
const freePick=cmd(s,'select',{blockId:single.definition.id});assert.equal(freePick.accepted,true);assert.equal(freePick.snapshot.occupiedSlots,1);assert.equal(freePick.snapshot.terminal?.reason,'no-legal-moves');
assertSafePosition(s.position);
// 平台时钟在搜索深处到期：保留整个原局、revision、时间和牌面，不交付未验证候选。
let time=0;const timed=new GameSession({level:generateLevel(2,31,{...DIFFICULTY_PROFILES[2],tiles:324}).level,nextSessionId:()=>`timeout-${++serial}`,nowMs:()=>time+=25});
const timedBefore=JSON.stringify(timed.position),timedSnapshot=timed.getSnapshot();
assert.equal(cmd(timed,'use-tool',{tool:'shuffle'}).reason,'shuffle-unavailable');
assert.equal(JSON.stringify(timed.position),timedBefore);assert.deepEqual(timed.getSnapshot(),timedSnapshot);
assert.ok(time>=SHUFFLE_PLANNING_BUDGET_MS);
const unexpected=new Error('unexpected failure');assert.throws(()=>redealBoard(p,123,undefined,()=>{throw unexpected;}),e=>e===unexpected);
assert.ok(checked>=54);fs.mkdirSync('docs/reports/shuffle-solvability',{recursive:true});
const result={checked,declined,maxMs:Math.round(maxMs),animationMs:SHUFFLE_PRESENTATION.maxSeconds*1000,maxCombinedBudgetMs:Math.round(maxMs+SHUFFLE_PRESENTATION.maxSeconds*1000),deadlineRollback:'passed',impossibleOutput:'none',legalPicks:'never solver-rejected'};
fs.writeFileSync('docs/reports/shuffle-solvability/node-matrix.json',JSON.stringify({...result,report},null,2));
console.log(JSON.stringify(result));

function assertSafePosition(position) {
    return assertPositionInvariants(position, position.inventory ? require('../assets/Game/Domain/EndgamePlanner.ts').isSafeWinningPair : undefined);
}
