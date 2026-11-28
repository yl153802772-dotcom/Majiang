/** 赛制审计：核对当前行为与量化样本；不把风险观察当作产品规则批准。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const{generateArenaLevel}=require('../assets/Game/Config/ArenaConfig.ts');
const{GameSession}=require('../assets/Game/Application/GameSession.ts');
const{PlayerAccount}=require('../assets/Game/Application/PlayerAccount.ts');
const{initialArenaScore,awardArenaMeld,advanceArenaCombo}=require('../assets/Game/Domain/ArenaScoring.ts');
const report={kind:'current-behavior-audit',seeds:[],curves:[],findings:{}};let serial=0;
const make=g=>new GameSession({level:g.level,mode:'arena',roundId:'design-audit',nextSessionId:()=>`audit-${++serial}`});
const command=(s,kind,more={})=>s.dispatch({kind,sessionId:s.getSnapshot().sessionId,...more});
for(let seed=1;seed<=12;seed++){
 const g=generateArenaLevel(seed,'design-audit'),same=generateArenaLevel(seed,'other-round');
 assert.deepEqual(same.level.blocks,g.level.blocks);assert.deepEqual(same.level.placements,g.level.placements);
 const s=make(g);let hu=0,autoClear=0;for(const id of g.route){const r=command(s,'select',{blockId:id});assert.equal(r.accepted,true);for(const e of r.events)if(e.kind==='ultimate-resolved'){hu++;autoClear+=e.payload.targets.reduce((n,t)=>n+t.blocks.reduce((n,b)=>n+b.definition.cards.length,0),0)+e.payload.pairCleanup.reduce((n,b)=>n+b.cards.length,0);}}
 const end=s.getSnapshot();assert.equal(end.phase,'Won');assert.equal(end.arenaScore.totalPoints,end.arenaScore.basePoints+end.arenaScore.comboPoints);
 report.seeds.push({seed,score:end.arenaScore.totalPoints,base:end.arenaScore.basePoints,combo:end.arenaScore.comboPoints,melds:end.arenaScore.combinations,hu,autoClearedTiles:autoClear});
}
console.log('PASS 12 deterministic initial decks and formal clearing routes; zero-elapsed score samples');
for(const [kind,n]of[['chi',60],['peng',60],['kong',45]]){
 let chain=initialArenaScore(),separate=initialArenaScore();for(let i=0;i<n;i++){chain=awardArenaMeld(chain,kind);separate=awardArenaMeld(advanceArenaCombo(separate,8000),kind);}
 const bonus=Array.from({length:n},(_,i)=>i+1).reduce((sum,count)=>sum+(count>=30?5:count>=20?3:count>=10?1:0),0);
 assert.equal(chain.comboPoints,bonus);assert.equal(separate.comboPoints,0);report.curves.push({kind,events:n,continuous:chain.totalPoints,withoutCombo:separate.totalPoints,bonus});
}
console.log('PASS fixed 10/20/30 additive thresholds; analytical curves only, not reachable-hand claims');
const zero=make(generateArenaLevel(17,'zero-audit'));assert.equal(command(zero,'advance-time',{elapsedMs:600000}).accepted,true);assert.equal(command(zero,'finish-arena',{reason:'time-expired'}).accepted,true);
assert.equal(zero.getSnapshot().arenaOutcome.outcome,'won');assert.equal(zero.getSnapshot().arenaScore.totalPoints,0);
let db=null;const a=new PlayerAccount({load:async()=>db,save:async s=>{db=structuredClone(s);}});await a.init(1000);const ticket=await a.reserveArena(17,1000);await a.confirmArena(ticket.id);await a.finishArena(ticket.id,true,0);
report.findings.zeroPointFirstHost={outcome:zero.getSnapshot().arenaOutcome,wins:a.snapshot.arenaWins,points:a.snapshot.arenaPoints};assert.equal(a.snapshot.arenaWins,1);
console.log('OBSERVED zero-point first host currently counts one win; eligibility policy pending');
const timed=make(generateArenaLevel(19,'timeout-audit'));command(timed,'advance-time',{elapsedMs:600000});
for(let n=0;n<3;n++){const failed=timed.getSnapshot();assert.equal(command(timed,'revive',{failureRevision:failed.revision}).accepted,true);assert.equal(timed.getSnapshot().remainingSeconds,120);assert.equal(command(timed,'advance-time',{elapsedMs:120000}).accepted,true);}
report.findings.repeatedTimeout={revives:3,elapsedSeconds:timed.getSnapshot().elapsedSeconds,remainingSeconds:timed.getSnapshot().remainingSeconds};assert.equal(timed.getSnapshot().elapsedSeconds,960);
console.log('OBSERVED three timeout revivals allow 960 seconds; ranked-time policy pending');
report.range={min:Math.min(...report.seeds.map(s=>s.score)),max:Math.max(...report.seeds.map(s=>s.score))};
const out=process.argv[2];if(out){fs.mkdirSync(new URL('.',new URL(out,'file://'+process.cwd()+'/')),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({routes:12,curves:3,range:report.range,findings:report.findings}));
