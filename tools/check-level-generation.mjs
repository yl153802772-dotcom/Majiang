/** 中文注释：教学/生成关回归；复用已安装的Creator TypeScript，仅内存转译，不安装依赖。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,file);
const {GENERATION_DECK_TILES,isCard,SPECIAL_CARDS}=require('../assets/Game/Domain/CardTypes.ts');
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {chooseDifficulty,DIFFICULTY_PROFILES,LEVEL_POLICY}=require('../assets/Game/Config/DifficultyProfiles.ts');
const {validateLevel}=require('../assets/Game/Domain/LevelValidator.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const {PerimeterMahjongDeal}=require('../assets/Game/Presentation/Table3D/MahjongEntrance.ts');
let sessions=0;
const session=level=>new GameSession({level,nextSessionId:()=>`test-${++sessions}`});
function play(s,route){const events=[];for(const id of route){const before=s.getSnapshot();if(before.phase==='Won')break;
 const r=s.dispatch({kind:'select',sessionId:before.sessionId,blockId:id});assert.equal(r.accepted,true,`${id}: ${r.reason}`);
 assert.ok(r.snapshot.occupiedSlots<=7);assert.equal(r.snapshot.audit.totalTileCount,before.audit.totalTileCount);
 events.push(...r.events);
}assert.equal(s.getSnapshot().phase,'Won');return events;}
function permutations(a){return a.length?a.flatMap((v,i)=>permutations(a.filter((_,j)=>j!==i)).map(rest=>[v,...rest])):[[]];}
const tutorial=generateLevel(1,888,DIFFICULTY_PROFILES[4]);
assert.equal(tutorial.profile.tiles,16);assert.equal(tutorial.level.blocks.length,10);
assert.equal(tutorial.level.blocks.filter(b=>b.kind==='single').length,4);
assert.equal(tutorial.level.blocks.filter(b=>b.cards.length===2).length,6);
assert.deepEqual(validateLevel(tutorial.level),[]);assert.deepEqual(tutorial.level.concealedBlocks,{});
const first=session(tutorial.level);
const settle=first.dispatch({kind:'settle-layout',sessionId:first.getSnapshot().sessionId,baseRevision:0,
 tiles:tutorial.level.placements.map(p=>({id:p.blockId,pose:p.pile}))});
assert.equal(settle.accepted,true);assert.ok(settle.snapshot.board.every(b=>!b.concealed));
const events=play(first,['B01','B02','B03','B04','B05','B06','B07','B08','B09','B10']);
assert.equal(events.filter(e=>e.kind==='ultimate-resolved').length,1);
assert.equal(first.getSnapshot().board.length,0);
const restart=first.dispatch({kind:'restart',sessionId:first.getSnapshot().sessionId});assert.equal(restart.accepted,true);
assert.equal(restart.snapshot.audit.totalTileCount,16);
for(const groups of permutations(tutorial.level.groups)){
 const s=session(tutorial.level),events=play(s,groups.flatMap(g=>g.blockIds));
 const last=groups.at(-1),lastBlocks=last.blockIds.map(id=>tutorial.level.blocks.find(b=>b.id===id));
 assert.equal(events.filter(e=>e.kind==='ultimate-resolved').length,lastBlocks.some(b=>b.kind==='identicalPair')?1:0);
}
assert.equal(chooseDifficulty(1,[{level:1,tier:0,seconds:10,moves:10}]).tiles,16);
assert.equal(chooseDifficulty(2).tiles,48);assert.equal(chooseDifficulty(3).tiles,72);
assert.ok(chooseDifficulty(3).scatter>chooseDifficulty(2).scatter);
for(const cap of [108,216,324])for(const level of [2,3,7,21,42,99,10000,Number.MAX_SAFE_INTEGER])assert.ok(chooseDifficulty(level,[],cap).tiles<=cap);
assert.ok(validateLevel({...tutorial.level,generation:{...tutorial.level.generation,tutorial:false}}).length>0);
assert.ok(validateLevel({...tutorial.level,id:'level-2',generation:{...tutorial.level.generation,levelNumber:2}}).length>0);
const report=[];
for(const profile of DIFFICULTY_PROFILES){let maxMs=0,sumNear=0,sumSame=0;
 for(let seed=1;seed<=24;seed++){
  const t=performance.now(),g=generateLevel(12,seed,profile);maxMs=Math.max(maxMs,performance.now()-t);
  assert.deepEqual(validateLevel(g.level),[]);assert.ok(g.route.length);
  assert.equal(g.level.blocks.reduce((n,b)=>n+b.cards.length,0),profile.tiles);
  assert.equal(g.level.blocks.filter(b=>b.cards.length===1).length+2*g.level.blocks.filter(b=>b.cards.length===2).length,profile.tiles);
  const counts=new Map();for(const b of g.level.blocks)for(const c of b.cards){const key=c.suit+c.rank;counts.set(key,(counts.get(key)??0)+1);}
  assert.ok(Array.from(counts.values()).every(n=>n<=Math.ceil(profile.tiles/GENERATION_DECK_TILES)*4));
  assert.ok(g.level.blocks.flatMap(b=>b.cards).every(isCard));
  assert.ok(g.level.blocks.some(b=>SPECIAL_CARDS.some(c=>c.suit===b.cards[0].suit&&c.rank===b.cards[0].rank)));
  // 独立统计邻域同面率；联牌内部的两面不计作两个空间邻居。
  for(let a=0;a<g.level.blocks.length;a++)for(let b=a+1;b<g.level.blocks.length;b++){
   const x=g.level.placements[a].pile,y=g.level.placements[b].pile;
   if(Math.hypot(x.x-y.x,x.y-y.y)>210)continue;sumNear++;
   if(g.level.blocks[a].cards.some(c=>g.level.blocks[b].cards.some(d=>c.suit===d.suit&&c.rank===d.rank)))sumSame++;
  }
  if(seed===1){assert.deepEqual(generateLevel(12,seed,profile),g);play(session(g.level),g.route);}
 }
 assert.ok(sumSame/sumNear<.08,'同面区域过于集中');
 const a=generateLevel(12,901,profile),b=generateLevel(12,902,profile);assert.notDeepEqual(a.level.placements,b.level.placements);
 report.push({tiles:profile.tiles,seeds:24,maxGenerationMs:+maxMs.toFixed(1),nearSameRate:+(sumSame/sumNear).toFixed(4),fullSession:'Won'});
}
for(const count of [10,30,48,72,144,216]){
 const cues=new PerimeterMahjongDeal().plan(Array.from({length:count},(_,i)=>({id:'B'+i,x:80+i%4*140,y:200+Math.floor(i/4)*90})));
 assert.equal(new Set(cues.map(c=>c.id)).size,count);assert.equal(cues[0].delay,0);
 for(let i=1;i<cues.length;i++)assert.ok(cues[i].delay-cues[i-1].delay>=.0359);
 if(count===10)assert.ok(cues.at(-1).delay>=1.0&&cues.at(-1).delay<=1.2);
}
console.log(JSON.stringify({version:LEVEL_POLICY.version,tutorial:{tiles:16,groupOrders:120,defaultRouteHu:1,otherOrdersMayClearWithoutHu:true,noHidden:true},profiles:report,dealSchedule:'passed'},null,2));
