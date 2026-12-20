import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {generateDailyLevel}=require('../assets/Game/Config/DailyConfig.ts'),{GameSession}=require('../assets/Game/Application/GameSession.ts'),{validateLevel}=require('../assets/Game/Domain/LevelValidator.ts'),{remainingClosedUnits}=require('../assets/Game/Domain/ClosedClearing.ts');
let wins=0,hus=0;for(const seed of[1,2,3,17,88,1234,20261212,9988]){
 const g=generateDailyLevel(seed);assert.deepEqual(validateLevel(g.level),[]);assert.equal(g.level.blocks.reduce((n,b)=>n+b.cards.length,0),190);
 const s=new GameSession({level:g.level,mode:'daily',roundId:'daily-round-1',nextSessionId:()=> 'daily-'+seed});assert.equal(s.getSnapshot().roundSeconds,600);assert.equal(s.getSnapshot().arenaScore,null);
 assert.equal(s.dispatch({kind:'restart',sessionId:s.getSnapshot().sessionId}).accepted,false);
 for(const id of g.route){if(s.getSnapshot().phase==='Won')break;const r=s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:id});assert.ok(r.accepted);assert.notEqual(remainingClosedUnits(s.position),null);hus+=r.events.filter(e=>e.kind==='ultimate-resolved').length;}
 assert.equal(s.getSnapshot().phase,'Won');assert.equal(s.getSnapshot().board.length,0);assert.equal(s.getSnapshot().occupiedSlots,0);assert.equal(s.dispatch({kind:'next-level',sessionId:s.getSnapshot().sessionId}).accepted,false);wins++;s.dispose();
}

const dailyLevel = generateDailyLevel(7).level;
let toolSessionId = 0;
const toolSession = new GameSession({ level: dailyLevel, mode: 'daily', roundId: 'tools-first', nextSessionId: () => `tools-${++toolSessionId}` });
const fullToolCounts = { magnet: 2, remove: 2, shuffle: 2, flip: 2 };
const expectedToolCounts = { ...fullToolCounts };
const toolCommand = command => toolSession.dispatch({ sessionId: toolSession.getSnapshot().sessionId, ...command });
let toolUpdates = 0;
toolSession.subscribe(result => {
    if (!result.events.some(event => event.kind === 'tool-used')) return;
    assert.deepEqual(result.snapshot.dailyToolRemaining, expectedToolCounts);
    assert.equal(result.snapshot, toolSession.getSnapshot());
    toolUpdates++;
});
function useDailyTool(tool, rejection) {
    const before = toolSession.getSnapshot();
    if (!rejection) expectedToolCounts[tool]--;
    const result = toolCommand({ kind: 'use-tool', tool });
    assert.equal(result.reason, rejection, tool);
    assert.equal(result.accepted, !rejection, tool);
    if (rejection) assert.equal(toolSession.getSnapshot(), before);
    else assert.equal(before.dailyToolRemaining[tool], expectedToolCounts[tool] + 1);
    assert.deepEqual(toolSession.getSnapshot().dailyToolRemaining, expectedToolCounts);
    assert.ok(Object.isFrozen(toolSession.getSnapshot().dailyToolRemaining));
}
function selectTopBlock() {
    const block = toolSession.getSnapshot().board.find(entry => entry.selectable);
    assert.ok(block);
    assert.ok(toolCommand({ kind: 'select', blockId: block.definition.id }).accepted);
    assert.deepEqual(toolSession.getSnapshot().dailyToolRemaining, expectedToolCounts);
}
assert.deepEqual(toolSession.getSnapshot().dailyToolRemaining, fullToolCounts);
useDailyTool('magnet', 'empty-magnet-buffer');
useDailyTool('remove', 'empty-buffer');
useDailyTool('flip');
useDailyTool('flip', 'no-back-tile');
useDailyTool('shuffle');
useDailyTool('flip');
useDailyTool('flip', 'daily-tool-exhausted');
useDailyTool('shuffle');
useDailyTool('shuffle', 'daily-tool-exhausted');
for (const tool of ['magnet', 'remove']) {
    selectTopBlock();
    useDailyTool(tool);
    selectTopBlock();
    useDailyTool(tool);
    useDailyTool(tool, 'daily-tool-exhausted');
}
assert.equal(toolUpdates, 8);
assert.ok(toolCommand({ kind: 'advance-time', elapsedMs: 1000 }).accepted);
assert.deepEqual(toolSession.getSnapshot().dailyToolRemaining, expectedToolCounts);
const oldToolSessionId = toolSession.getSnapshot().sessionId;
assert.ok(toolCommand({ kind: 'start-round', mode: 'daily', level: dailyLevel, roundId: 'tools-second' }).accepted);
assert.deepEqual(toolSession.getSnapshot().dailyToolRemaining, fullToolCounts);
assert.equal(toolCommand({ kind: 'use-tool', tool: 'shuffle', sessionId: oldToolSessionId }).reason, 'stale-session');
assert.deepEqual(toolSession.getSnapshot().dailyToolRemaining, fullToolCounts);
toolSession.dispose();

const {runDaily}=require('../cloudfunctions/worldLeaderboard/daily-core.js');let row={normalCompleted:3,level:0,score:0},now=Date.UTC(2026,11,12,12),calls=0;
const transact=e=>{const r=runDaily(e,row,now,12345+calls++);row.daily=r.state;return structuredClone(r.state);};
assert.throws(()=>runDaily({action:'daily-load'},{normalCompleted:2},now,1));transact({action:'daily-select',region:'sichuan'});assert.throws(()=>transact({action:'daily-select',region:'hunan'}));
let s=transact({action:'daily-prepare',requestId:'daily-testloading'});assert.equal(s.used,0);const id=s.active.id;assert.equal(transact({action:'daily-prepare',requestId:'daily-testloading'}).active.id,id);transact({action:'daily-cancel',roundId:id});assert.equal(row.daily.used,0);
for(let i=0;i<3;i++){s=transact({action:'daily-prepare',requestId:'daily-testfree-'+i});const round=s.active.id;s=transact({action:'daily-enter',roundId:round});assert.equal(s.used,i+1);assert.equal(transact({action:'daily-enter',roundId:round}).used,i+1);
 const outcome=i===0?'won':'quit',e={action:'daily-settle',roundId:round,outcome,seconds:60,moves:70,remaining:0};s=transact(e);assert.equal(s.wins,1);assert.equal(transact(e).wins,1);}
assert.throws(()=>transact({action:'daily-prepare',requestId:'daily-no-ad-123'}));s=transact({action:'daily-prepare',requestId:'daily-ad-123456',adCompleted:true});assert.equal(s.active.payment,'ad');transact({action:'daily-enter',roundId:s.active.id});assert.equal(row.daily.used,3);transact({action:'daily-settle',roundId:s.active.id,outcome:'lost'});
now+=86400000;s=transact({action:'daily-load'});assert.equal(s.used,0);assert.equal(s.wins,1);assert.equal(s.region,'sichuan');
const {DailyChallengeService}=require('../assets/Game/Presentation/DailyChallengeService.ts');let online=true,responseLost=false;const memory=new Map(),storage={read:async k=>memory.get(k)??null,write:async(k,v)=>memory.set(k,v)};
const transport=async data=>{if(!online)throw Error('offline');const state=transact(data);if(responseLost){responseLost=false;throw Error('response lost');}return{ok:true,owner:'isolated',state};};
let service=new DailyChallengeService(storage,transport);await service.init();await service.select('sichuan');const ticket=await service.prepare(false);assert.equal(row.daily.used,0);responseLost=true;await assert.rejects(()=>service.enter(ticket.id));await service.enter(ticket.id);assert.equal(row.daily.used,1);
assert.equal(service.pendingTicket.id,ticket.id,'回执丢失后保留同一请求入场凭据');
online=false;await assert.rejects(()=>service.settle(ticket.id,'won',60,80,0));assert.ok(JSON.parse(memory.get('majing.daily.pending.v1')).pending);online=true;service=new DailyChallengeService(storage,transport);await service.init();assert.equal(row.daily.wins,2);assert.equal(row.daily.used,1);await service.init();assert.equal(row.daily.wins,2);
const t=await service.prepare(false);await service.enter(t.id);const used=row.daily.used;service=new DailyChallengeService(storage,transport);await service.init();assert.equal(row.daily.used,used);assert.equal(row.daily.active,null,'退出重进结束旧局，次数不退也不重扣');
console.log(JSON.stringify({dailyCleared:wins,hu:hus,tiles:190,seconds:600,toolUpdates,toolLimitsPerRound:true,loadingNoCharge:true,enterIdempotent:true,threeFreeThenAd:true,midnightReset:true,regionCloudSaved:true,settlementRetry:true,relaunchNoDoubleCharge:true}));
