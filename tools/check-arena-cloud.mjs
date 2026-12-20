import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import{createRequire}from'node:module';import{createHash}from'node:crypto';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),cloudRequire=createRequire(new URL('../cloudfunctions/arenaWeekly/index.js',import.meta.url)),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
// chunks 只承接旧版本待同步操作，按该版本冻结的牌局生成回放。现版走下方 compact 成绩通道。
const {GameSession,generateArenaLevel}=cloudRequire('./rules');
const {ArenaCloudQueue}=require('../assets/Framework/Core/ArenaCloudQueue.ts');
let state={},owner='player-a',now=Date.parse('2026-11-29T23:59:00+08:00'),seed=17,tail=Promise.resolve();
function database(data){return{collection:name=>{
 const values=()=>Object.entries(data[name]??{}).map(([id,r])=>({_id:id,...structuredClone(r)}));
 return{doc:id=>({get:async()=>{if(!data[name]?.[id])throw{errCode:-501001};return{data:{_id:id,...structuredClone(data[name][id])}};},set:async({data:r})=>{(data[name]??={})[id]=structuredClone(r);},update:async({data:r})=>{Object.assign(data[name][id],r);}}),where:filter=>{
  const rows=()=>values().filter(r=>Object.entries(filter).every(([k,v])=>v&&typeof v==='object'&&'gt'in v?r[k]>v.gt:v&&typeof v==='object'&&'in'in v?v.in.includes(r[k]):r[k]===v));
  return{get:async()=>({data:rows()}),limit:n=>({get:async()=>({data:rows().slice(0,n)})}),orderBy:field=>({limit:n=>({get:async()=>({data:rows().sort((a,b)=>(b[field]??0)-(a[field]??0)).slice(0,n)})})}),count:async()=>({total:rows().length})};
 }}; }}; }
const db={collection:name=>database(state).collection(name),command:{gt:n=>({gt:n}),in:n=>({in:n})},runTransaction:work=>{const task=tail.then(async()=>{const next=structuredClone(state),r=await work(database(next));state=next;return r;});tail=task.catch(()=>{});return task;}};
const exports={};vm.runInNewContext(fs.readFileSync(new URL('../cloudfunctions/arenaWeekly/index.js',import.meta.url),'utf8'),{exports,Buffer,Date:{now:()=>now},console:{error(){},warn(){}},require:n=>n==='wx-server-sdk'?{init(){},database:()=>db,getWXContext:()=>({OPENID:owner})}:n==='crypto'?{createHash,randomInt:()=>seed++}:cloudRequire(n)});
const api=async event=>{const r=await exports.main(event);if(!r.ok)throw Error(r.error);return r;};
function routeTrace(attempt){const g=generateArenaLevel(attempt.seed,attempt.id),s=new GameSession({level:g.level,mode:'arena',roundId:attempt.id,recordArenaTrace:true,nextSessionId:()=> 'local-test'});for(const blockId of g.route)assert.equal(s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId}).accepted,true);assert.equal(s.getSnapshot().phase,'Won');return{trace:s.getArenaTrace(),points:s.getSnapshot().arenaScore.totalPoints};}
let storage=null,nonce=0,drop=false,dropPublication=false;const calls=[];const ports={read:async()=>storage,write:async value=>{storage=value;},nonce:()=> 'nonce-'+(++nonce),call:async event=>{calls.push(event.action);const r=await api(event);if(drop&&event.action==='submit'){drop=false;throw Error('lost response');}if(dropPublication&&event.action==='publish'){dropPublication=false;throw Error('lost publish response');}return r;}};
const q=new ArenaCloudQueue(ports),a=await q.begin('arena-1');assert.deepEqual(await q.begin('arena-1'),a);const played=routeTrace(a);await q.capture('arena-1',played.trace);
drop=true;now=Date.parse('2026-11-30T00:01:00+08:00');await assert.rejects(()=>q.flush());assert.ok(JSON.parse(storage)[0].trace.length>0);const q2=new ArenaCloudQueue(ports),receipts=await q2.flush();assert.equal(receipts[0].points,played.points);assert.equal(receipts[0].periodId,'2026-11-30');assert.equal(JSON.parse(storage)[0].receipt.attemptId,a.id);assert.equal(JSON.parse(storage)[0].trace,undefined);
dropPublication=true;await assert.rejects(()=>q2.publish('arena-1'));assert.equal(JSON.parse(storage)[0].publication,undefined);
const q3=new ArenaCloudQueue(ports),published=await q3.publish('arena-1');assert.equal(published.status,'published');assert.equal(published.score,played.points);assert.deepEqual(await q3.publish('arena-1'),published);
let board=await q2.board();assert.equal(board.self.score,played.points);assert.equal(board.entries.length,1);assert.equal(board.self.rank,1);assert.equal(board.entries[0].target.score,played.points);console.log('PASS server seed -> actual GameSession trace -> recomputed points -> weekly board; lost response reload/retry deduplicates');
const other=await api({action:'start',nonce:'invalid-replay'});const bad=await exports.main({action:'chunk',attemptId:other.attempt.id,index:0,payload:JSON.stringify([{kind:'start-round',level:{},mode:'arena'}])});assert.equal(bad.ok,true);assert.equal((await exports.main({action:'submit',attemptId:other.attempt.id,chunks:1,score:9999999})).ok,false);
board=await q2.board();assert.equal(board.self.score,played.points);console.log('PASS forged score and replacement level cannot enter leaderboard');
owner='player-b';assert.equal((await exports.main({action:'submit',attemptId:a.id,chunks:1})).ok,false);const b=(await api({action:'start',nonce:'b'})).attempt,second=routeTrace(b);await api({action:'chunk',attemptId:b.id,index:0,payload:JSON.stringify(second.trace)});const result=await api({action:'submit',attemptId:b.id,chunks:1});assert.equal(result.receipt.points,second.points);const list=await api({action:'list'});assert.equal(list.entries.length,2);assert.equal(list.self.score,second.points);assert.ok(list.entries[0].score>=list.entries[1].score);console.log('PASS two authenticated fixture identities get distinct decks, isolated attempts and one weekly board');
assert.equal((await api({action:'publish',attemptId:b.id})).publication.status,'published');assert.equal(Object.keys(state.arena_weekly_thrones).length,4);assert.equal((await exports.main({action:'publish',attemptId:a.id})).ok,false);
board=await q2.board();assert.deepEqual(new Set(board.entries.map(row=>row.target.attemptId)),new Set([a.id,b.id]));console.log('PASS both verified players publish independent targets; foreign attempt rejected');
owner='player-a';assert.equal((await exports.main({action:'start',nonce:'self-challenge',targetAttemptId:a.id})).ok,false);
const challenger=await q2.begin('challenge-round',b.id);
assert.equal(challenger.challenge.targetAttemptId,b.id);assert.equal(challenger.challenge.targetScore,second.points);
await assert.rejects(()=>q2.begin('challenge-round',a.id));
const challengePlay=routeTrace(challenger);
await q2.capture('challenge-round',challengePlay.trace);await q2.flush();
const challengeReceipt=await q2.receipt('challenge-round');
assert.equal(challengeReceipt.challenge.outcome,challengePlay.points>second.points?'won':'lost');
assert.equal(challengeReceipt.challenge.targetScore,second.points);
assert.equal((await api({action:'list'})).self.score,played.points+challengePlay.points);
assert.equal((await api({action:'settle',attemptId:challenger.id})).receipt.challenge.outcome,challengeReceipt.challenge.outcome);
assert.equal((await exports.main({action:'publish',attemptId:challenger.id})).ok,false);
console.log('PASS frozen target, strict greater-than winner, idempotent challenge receipt and weekly points even after a loss');
const timeoutAttempt=await q2.begin('challenge-timeout',b.id);
const timeoutLevel=generateArenaLevel(timeoutAttempt.seed,timeoutAttempt.id);
const timeoutSession=new GameSession({level:timeoutLevel.level,mode:'arena',roundId:timeoutAttempt.id,recordArenaTrace:true,nextSessionId:()=> 'timeout-test'});
for(const blockId of timeoutLevel.route){
 assert.equal(timeoutSession.dispatch({kind:'select',sessionId:timeoutSession.getSnapshot().sessionId,blockId}).accepted,true);
 if(timeoutSession.getSnapshot().arenaScore.totalPoints>0)break;
}
const partialPoints=timeoutSession.getSnapshot().arenaScore.totalPoints;
assert.ok(partialPoints>0&&partialPoints<second.points);
assert.equal(timeoutSession.dispatch({kind:'advance-time',sessionId:timeoutSession.getSnapshot().sessionId,elapsedMs:600000}).accepted,true);
assert.equal(timeoutSession.getSnapshot().terminal?.reason,'time-expired');
assert.equal(timeoutSession.dispatch({kind:'finish-arena',sessionId:timeoutSession.getSnapshot().sessionId,reason:'time-expired'}).accepted,true);
await q2.capture('challenge-timeout',timeoutSession.getArenaTrace());now+=11*60000;
await q2.flush();
const timeoutReceipt=await q2.receipt('challenge-timeout');
assert.equal(timeoutReceipt.points,partialPoints);assert.equal(timeoutReceipt.challenge.outcome,'lost');
assert.equal((await q2.board()).self.score,played.points+challengePlay.points+partialPoints);
assert.ok((await q2.challengeReceipts()).some(record=>record.roundId==='challenge-timeout'));
await q2.acknowledgeChallenge('challenge-timeout');
assert.equal(await new ArenaCloudQueue(ports).receipt('challenge-timeout'),null);
console.log('PASS real timed-out challenge trace settles partial points as loss and adds them to weekly score');
owner='player-b';
const b2=(await api({action:'start',nonce:'b-second'})).attempt,third=routeTrace(b2);await api({action:'chunk',attemptId:b2.id,index:0,payload:JSON.stringify(third.trace)});await api({action:'submit',attemptId:b2.id,chunks:1});now+=1000;
const newer=(await api({action:'publish',attemptId:b2.id})).publication;board=await q2.board();assert.equal(board.entries.find(row=>row.self).target.attemptId,b2.id);assert.equal(board.entries.find(row=>row.self).target.score,third.points);
await api({action:'publish',attemptId:b.id});board=await q2.board();assert.equal(board.entries.find(row=>row.self).target.attemptId,b2.id);assert.ok(Object.values(state.arena_weekly_thrones).some(row=>row.attemptId===b.id&&row.kind!=='active'));
console.log('PASS latest published target appears on weekly board; retrying an older publish cannot replace it');
const legacyPointer=Object.entries(state.arena_weekly_thrones).find(([,record])=>record.kind==='active'&&record.playerId==='player-a')[0];delete state.arena_weekly_thrones[legacyPointer];
board=await q2.board();assert.equal(board.entries.find(row=>row.target?.attemptId===a.id).target.score,played.points);
console.log('PASS pre-upgrade published target remains visible without an active pointer');
now+=7*86400000;const next=await api({action:'list'});assert.equal(next.entries.length,0);assert.equal(next.lifetimePoints,second.points+third.points);owner='player-a';assert.equal((await api({action:'list'})).lifetimePoints,played.points+challengePlay.points+partialPoints);console.log('PASS new week empty, both players retain verified lifetime points; actual server SDK not exercised');
owner='player-b';assert.equal((await exports.main({action:'start',nonce:'closed-target',targetAttemptId:a.id})).ok,false);
owner='player-a';assert.equal((await api({action:'publish',attemptId:a.id})).publication.status,'published');assert.equal((await api({action:'publish',attemptId:a.id})).publication.publishedAt,published.publishedAt);
owner='player-b';assert.equal((await api({action:'publish',attemptId:b.id})).publication.status,'published');console.log('PASS previous-week publication replay retains original result');
const c=(await api({action:'start',nonce:'late'})).attempt;state.arena_settlements??={};state.arena_settlements[createHash('sha256').update(JSON.stringify([c.id])).digest('hex')]={attemptId:c.id,playerId:owner,periodId:'2026-11-23',points:1};
assert.equal((await exports.main({action:'publish',attemptId:c.id})).ok,false);console.log('PASS unpublished closed-week settlement cannot open a throne');
owner='player-c';const beforeCalls=calls.length,compact=new ArenaCloudQueue(ports);
const compactAttempt=await compact.begin('compact-round');
const score={basePoints:14,comboPoints:3,totalPoints:17,moveCount:12,elapsedMs:60000};
const current=require('../assets/Game/Application/GameSession.ts'),config=require('../assets/Game/Config/ArenaConfig.ts');
const localLevel=config.generateArenaLevel(compactAttempt.seed,compactAttempt.id),localRound=new current.GameSession({level:localLevel.level,mode:'arena',roundId:compactAttempt.id,nextSessionId:()=> 'compact-session'});
assert.equal(localRound.dispatch({kind:'select',sessionId:'compact-session',blockId:localLevel.route[0]}).accepted,true);
assert.equal(localRound.getArenaTrace().length,0);localRound.dispose();
now+=score.elapsedMs; // 服务端模拟时钟也经过本局的 60 秒。
await compact.capture('compact-round',score);assert.equal(await compact.hasPending(),true);
assert.ok(JSON.stringify(JSON.parse(storage).find(r=>r.roundId==='compact-round').score).length<130);
drop=true;await assert.rejects(()=>compact.flush(),/lost response/);
const recovered=new ArenaCloudQueue(ports),first=(await recovered.flush())[0];
assert.equal(first.attemptId,compactAttempt.id);assert.equal(first.points,17);
assert.equal(JSON.parse(storage).find(r=>r.roundId==='compact-round').score,undefined);
assert.deepEqual(calls.slice(beforeCalls),['start','submit','submit']);
assert.equal((await api({action:'list'})).self.score,17);
assert.equal((await exports.main({action:'submit',attemptId:compactAttempt.id,score:{...score,totalPoints:-1}})).receipt.points,17);
const badStart=(await api({action:'start',nonce:'invalid-compact'})).attempt;
assert.equal((await exports.main({action:'submit',attemptId:badStart.id,score:{...score,totalPoints:-1}})).ok,false);
console.log('PASS compact local score, no chunk upload, lost response retry is idempotent, invalid score rejected');
const live=await compact.begin('current-round');
const generated=config.generateArenaLevel(live.seed,live.id);
const session=new current.GameSession({level:generated.level,mode:'arena',roundId:live.id,nextSessionId:()=> 'current'});
try{
 assert.equal(session.getSnapshot().audit.totalTileCount,180);
 for(const blockId of generated.route){
  if(session.getSnapshot().phase==='Won')break;
  assert.ok(session.dispatch({kind:'advance-time',sessionId:'current',elapsedMs:1000}).accepted);
  now+=1000;
  assert.ok(session.dispatch({kind:'select',sessionId:'current',blockId}).accepted);
 }
 const snapshot=session.getSnapshot(),{basePoints,comboPoints,totalPoints}=snapshot.arenaScore;
 assert.equal(snapshot.phase,'Won');assert.ok(totalPoints>0);
 await compact.capture('current-round',{basePoints,comboPoints,totalPoints,moveCount:snapshot.moveCount,elapsedMs:snapshot.elapsedSeconds*1000});
 const receipt=(await compact.flush()).find(r=>r.attemptId===live.id);
 assert.equal(receipt.points,totalPoints);
 assert.equal((await compact.board()).self.score,17+totalPoints);
 console.log('PASS 现版 180 张擂台整局生成、计时、操作、成绩上传与周榜累加',totalPoints);
}finally{session.dispose();}
console.log(JSON.stringify({checks:13,firstPoints:played.points,secondPoints:second.points,realCloud:false}));
