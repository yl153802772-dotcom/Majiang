/** 独立穷举传统吃牌预期，不用被测排序器给自己作预期。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {ALL_CARDS,cardKey}=require('../assets/Game/Domain/CardTypes.ts'),{matchSingleWithPair,enumerateCandidates}=require('../assets/Game/Domain/CombinationResolver.ts'),{meldCardsMatch}=require('../assets/Game/Domain/GameState.ts'),{closedUnitMatches}=require('../assets/Game/Domain/ClosedClearing.ts');
const numbered=new Set(['wan','tong','tiao']),sequences=new Set(['123','234','345','456','567','678','789']);
const chi=cards=>cards.length===3&&numbered.has(cards[0].suit)&&cards.every(c=>c.suit===cards[0].suit)&&sequences.has(cards.map(c=>c.rank).sort((a,b)=>a-b).join(''));
const same=cards=>cards.every(c=>cardKey(c)===cardKey(cards[0]));
let combinations=0,chis=0,pengs=0;
for(const single of ALL_CARDS)for(const a of ALL_CARDS)for(const b of ALL_CARDS){
 const cards=[single,a,b],expected=same(cards)?'peng':chi(cards)?'chi':null,matched=matchSingleWithPair(single,[a,b]);assert.equal(matched?.kind??null,expected,JSON.stringify(cards));
 assert.equal(meldCardsMatch('chi',cards),chi(cards));
 const one={id:'B01',groupId:'G01',kind:'single',cards:[single]},pair={id:'B02',groupId:'G01',kind:cardKey(a)===cardKey(b)?'identicalPair':a.suit===b.suit&&Math.abs(a.rank-b.rank)===1?'sequencePair':'gapPair',cards:[a,b]};
 assert.equal(closedUnitMatches(one,pair),expected!==null);
 const position={phase:'Collecting',closedUnits:true,bufferIds:['B01','B02'],blocks:[{definition:one,location:'buffer',enterOrder:1},{definition:pair,location:'buffer',enterOrder:2}]};
 const candidates=enumerateCandidates(position);assert.equal(candidates.length,expected?1:0);if(expected)assert.equal(candidates[0].kind,expected);
 if(expected==='chi')chis++;if(expected==='peng')pengs++;combinations++;
}
for(const suit of numbered){const c=n=>({suit,rank:n});for(const bad of[[5,7,9],[1,6,7],[1,8,9],[1,1,2],[7,9,9]])assert.equal(matchSingleWithPair(c(bad[0]),bad.slice(1).map(c)),null);assert.equal(matchSingleWithPair(c(6),[c(5),c(7)])?.kind,'chi');}
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts'),{generateDailyLevel}=require('../assets/Game/Config/DailyConfig.ts'),{DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts');let generated=0,groups=0;
for(const tiles of[48,72,108,180,190,216,324])for(const seed of[1,7,31,97]){
 const g=tiles===190?generateDailyLevel(seed):generateLevel(2,seed,{...DIFFICULTY_PROFILES[2],tiles}),byId=new Map(g.level.blocks.map(b=>[b.id,b]));
 for(const group of g.level.groups){const cards=group.blockIds.flatMap(id=>byId.get(id).cards);assert.ok(cards.length===3?(same(cards)||chi(cards)):cards.length===4&&same(cards),JSON.stringify({tiles,seed,cards}));groups++;}generated++;
}
console.log(JSON.stringify({triples:combinations,legalChiPermutations:chis,pengFaces:pengs,invalid579Rejected:true,generated,groups}));
