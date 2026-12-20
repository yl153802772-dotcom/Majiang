/** CARD-02：独立断言38种牌，真实GameSession清桌与道具；不冒充微信/真机验收。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const T=require('../assets/Game/Domain/CardTypes.ts'),C=require('../assets/Game/Domain/CombinationResolver.ts'),{meldCardsMatch,assertPositionInvariants}=require('../assets/Game/Domain/GameState.ts'),{calculateFan,isUltimateUnit}=require('../assets/Game/Domain/UltimateResolver.ts'),{GameSession}=require('../assets/Game/Application/GameSession.ts'),{generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts'),{DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts'),{generateArenaLevel}=require('../assets/Game/Config/ArenaConfig.ts'),{validateLevel}=require('../assets/Game/Domain/LevelValidator.ts');
assert.equal(T.ALL_CARDS.length,38);assert.equal(new Set(T.ALL_CARDS.map(T.cardKey)).size,38);assert.ok(T.ALL_CARDS.every(T.isCard));assert.equal(T.SPECIAL_CARDS.map(T.specialCardName).join(''),'东南西北梅兰竹菊中发白');
for(const suit of ['feng','hua','jian'])for(const rank of [0,5,8,9,10])assert.equal(T.isCard({suit,rank}),false);
for(const a of T.SPECIAL_CARDS){
 assert.ok(C.matchSingleWithPair(a,[a,a])?.kind==='peng');assert.ok(meldCardsMatch('peng',[a,a,a]));assert.ok(meldCardsMatch('kong',[a,a,a,a]));
 const block=(id,cards)=>({id,groupId:'G01',kind:cards.length===1?'single':'identicalPair',cards});
 assert.ok(isUltimateUnit(block('B01',[a]),block('B02',[a,a])));assert.ok(isUltimateUnit(block('B01',[a,a]),block('B02',[a,a])));
 for(const b of T.SPECIAL_CARDS)if(T.cardKey(a)!==T.cardKey(b))assert.equal(C.matchSingleWithPair(a,[b,b]),null);
 const p={phase:'Tenpai',blocks:[{definition:block('B01',[a,a]),location:'buffer',enterOrder:1}],bufferIds:['B01']};assert.equal(C.enumerateCandidates(p)[0].kind,'pair');
 const two={...p,blocks:[{definition:block('B01',[a]),location:'buffer',enterOrder:1},{definition:block('B02',[a]),location:'buffer',enterOrder:2}],bufferIds:['B01','B02']};assert.equal(C.enumerateCandidates(two)[0].kind,'pair');
}
for(const suit of ['feng','hua','jian']){const three=[1,2,3].map(rank=>({suit,rank}));assert.equal(C.matchSingleWithPair(three[0],three.slice(1)),null);assert.equal(meldCardsMatch('chi',three),false);}
const hand=(cards,kind='peng')=>({melds:cards.map((c,i)=>({meldId:'M'+i,kind,blockIds:['B'+(i*2),'B'+(i*2+1)],cards:[c,c,c]})),pair:{pairKind:'doubleBlock',blockIds:['eye'],cards:[T.SPECIAL_CARDS[0],T.SPECIAL_CARDS[0]]}});
assert.equal(calculateFan(hand(T.SPECIAL_CARDS.slice(0,4))).fan,'pengpenghu','风牌不算数牌清一色');
const bad=hand(T.SPECIAL_CARDS.slice(0,4));bad.melds[0]={...bad.melds[0],kind:'chi',cards:[1,2,3].map(rank=>({suit:'feng',rank}))};assert.throws(()=>calculateFan(bad));
const visibility=new Set(),matrix=[];let totalHus=0,extras=0;const seeds=process.env.MAJING_CARD_SEEDS?process.env.MAJING_CARD_SEEDS.split(',').map(Number):[1,2,3,7,19];
for(const tiles of [48,72,108,180,216,324])for(const seed of seeds){
 const started=performance.now(),g=tiles===180?generateArenaLevel(seed,'card-'+seed):generateLevel(12,seed,{...DIFFICULTY_PROFILES[2],tiles});
 assert.deepEqual(validateLevel(g.level),[]);assert.equal(g.level.blocks.reduce((n,b)=>n+b.cards.length,0),tiles);assert.ok(g.level.contentVersion.includes('38'));
 const counts=new Map();for(const b of g.level.blocks)for(const c of b.cards){assert.ok(T.isCard(c));counts.set(T.cardKey(c),(counts.get(T.cardKey(c))??0)+1);if(T.specialCardName(c)){visibility.add(T.cardKey(c));assert.ok(b.kind==='single'||b.kind==='identicalPair');}}
 assert.ok(Array.from(counts.values()).every(n=>n<=g.level.generation.deckCount*4));assert.ok(g.level.blocks.some(b=>T.specialCardName(b.cards[0])));
 const route=g.route??require('../assets/Game/Domain/EndgamePlanner.ts').completeCommittedClearingRoute(new GameSession({level:g.level,nextSessionId:()=> 'route'}).position,g.level.groups.flatMap(g=>g.blockIds));assert.ok(route);
 const session=new GameSession({level:g.level,mode:tiles===180?'arena':'normal',roundId:'test',nextSessionId:()=> 'card-'+tiles+'-'+seed,nowMs:()=>performance.now()});const original=session.position.blocks.map(b=>b.definition);let maxSelectMs=0,hus=0;
 for(const id of route){if(session.getSnapshot().phase==='Won')break;const start=performance.now(),r=session.dispatch({kind:'select',sessionId:session.getSnapshot().sessionId,blockId:id});maxSelectMs=Math.max(maxSelectMs,performance.now()-start);assert.ok(r.accepted,id+':'+r.reason);assert.deepEqual(session.position.blocks.map(b=>b.definition),original,'正式证书不得换牌');for(const e of r.events)if(e.kind==='ultimate-resolved'){hus++;for(const t of e.payload.targets){assert.ok(isUltimateUnit(t.blocks[0].definition,t.blocks[1].definition));extras++;}}}
 assert.equal(session.getSnapshot().phase,'Won');assert.equal(session.getSnapshot().occupiedSlots,0);assert.equal(session.getSnapshot().board.length,0);assertPositionInvariants(session.position);session.dispose();totalHus+=hus;matrix.push({tiles,seed,hus,maxSelectMs:Math.round(maxSelectMs),ms:Math.round(performance.now()-started)});console.log('PASS '+tiles+'/'+seed+' '+hus+'胡 '+Math.round(maxSelectMs)+'ms');
}
assert.equal(visibility.size,11,'跨样本覆盖全部新字牌');
const dir='temp/card-02-20261211';fs.mkdirSync(dir,{recursive:true});const report={faces:38,specialFaces:11,sessions:matrix.length,totalHus,extras,matrix};fs.writeFileSync(dir+'/rules-result.json',JSON.stringify(report,null,2));console.log(JSON.stringify({...report,matrix:undefined}));
