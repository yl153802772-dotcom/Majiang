/** 不同牌局的结构审计；不将结构分值当玩家可达上限或公平性证明。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{createHash}from'node:crypto';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const{generateArenaLevel,ARENA_PROFILE}=require('../assets/Game/Config/ArenaConfig.ts');
const rows=[];
for(let seed=1;seed<=24;seed++){
 const {level}=generateArenaLevel(seed,'variation-audit'),byId=new Map(level.blocks.map(b=>[b.id,b]));
 const recipe={chi:0,peng:0,kong:0};for(const group of level.groups){const cards=group.blockIds.flatMap(id=>byId.get(id).cards);assert.ok(cards.length===3||cards.length===4);const kind=cards.length===4?'kong':cards.every(c=>c.suit===cards[0].suit&&c.rank===cards[0].rank)?'peng':'chi';recipe[kind]++;}
 assert.equal(level.blocks.reduce((n,b)=>n+b.cards.length,0),180);assert.deepEqual(level.generation.profile,ARENA_PROFILE);
 const hash=createHash('sha256').update(JSON.stringify({blocks:level.blocks,placements:level.placements})).digest('hex');
 const faceHash=createHash('sha256').update(JSON.stringify(level.blocks.map(b=>({kind:b.kind,cards:b.cards})))).digest('hex');
 rows.push({seed,hash,faceHash,...recipe,singleBlocks:level.blocks.filter(b=>b.kind==='single').length,doubleBlocks:level.blocks.filter(b=>b.cards.length===2).length,recipeBaseSum:recipe.chi*7+recipe.peng*6+recipe.kong*7});
}
assert.equal(new Set(rows.map(r=>r.hash)).size,rows.length);
assert.equal(new Set(rows.map(r=>r.faceHash)).size,rows.length);
const range=key=>({min:Math.min(...rows.map(r=>r[key])),max:Math.max(...rows.map(r=>r[key]))});
const report={sampleCount:rows.length,tiles:180,profile:ARENA_PROFILE,uniqueInitialStates:rows.length,uniqueFaceAssignments:rows.length,ranges:Object.fromEntries(['chi','peng','kong','singleBlocks','doubleBlocks','recipeBaseSum'].map(k=>[k,range(k)])),rows,limits:'生成结构样本；未执行真人、物理、最优分或两账号公平性实验。recipeBaseSum忽略胡牌自动清除和连击，不是可达分数上限。'};
if(process.argv[2]){const p=process.argv[2];fs.mkdirSync(new URL('.',new URL(p,'file://'+process.cwd()+'/')),{recursive:true});fs.writeFileSync(p,JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({sampleCount:report.sampleCount,uniqueInitialStates:report.uniqueInitialStates,ranges:report.ranges}));
