/** 只在隔离数据中推进真实纯业务；不向正式云表写23胜/称号样例。 */
import assert from 'node:assert/strict';import{createRequire}from'node:module';import fs from'node:fs';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {runDaily}=require('../cloudfunctions/worldLeaderboard/daily-core.js'),{REGION_TARGET,TITLE_THRESHOLDS}=require('../cloudfunctions/worldLeaderboard/daily-progress.js'),{DAILY_POLICY}=require('../assets/Game/Config/DailyConfig.ts');
assert.equal(REGION_TARGET,23);assert.equal(DAILY_POLICY.regionTarget,23);assert.deepEqual([...DAILY_POLICY.titleThresholds],TITLE_THRESHOLDS);
let now=Date.UTC(2026,11,13,12),row={normalCompleted:3},nonce=0;
const call=e=>{const r=runDaily(e,row,now++,++nonce);row.daily=r.state;return structuredClone(r.state);};
const select=region=>call({action:'daily-select',region});
const enter=()=>{const s=call({action:'daily-prepare',requestId:'daily-region-test-'+nonce,adCompleted:true});call({action:'daily-enter',roundId:s.active.id});return s.active.id;};
const win=()=>{const id=enter();const e={action:'daily-settle',roundId:id,outcome:'won',seconds:100,moves:80,remaining:0};call(e);const before=structuredClone(row.daily);call(e);assert.deepEqual(row.daily,before,'同局不得重复推进进度/称号/通关地区');};
select('gansu');for(let n=1;n<=22;n++){win();assert.throws(()=>select('sichuan'),/23/);assert.equal(row.daily.regionProgress.gansu.wins,n);}
assert.deepEqual(row.daily.completedRegions,[]);win();assert.equal(row.daily.wins,23);assert.deepEqual(row.daily.completedRegions,['gansu']);assert.ok(row.daily.regionProgress.gansu.completedAt);
const pending=enter();assert.throws(()=>select('sichuan'),/结束当前牌局/);call({action:'daily-settle',roundId:pending,outcome:'quit'});assert.equal(row.daily.regionProgress.gansu.wins,23);
const earned=structuredClone(row.daily.earnedTitles),level=row.daily.titleLevel;select('sichuan');assert.equal(row.daily.titleLevel,level);assert.equal(row.daily.regionProgress.sichuan.wins,0);for(const t of earned)assert.ok(row.daily.earnedTitles.some(x=>JSON.stringify(x)===JSON.stringify(t)));
assert.throws(()=>select('hunan'),/23/);for(let i=0;i<23;i++)win();assert.equal(row.daily.titleLevel,10);assert.deepEqual(row.daily.completedRegions,['gansu','sichuan']);
select('gansu');assert.equal(row.daily.regionProgress.gansu.wins,23);select('hunan');assert.equal(row.daily.regionProgress.hunan.wins,0);assert.equal(row.daily.titleLevel,10);assert.equal(row.daily.wins,46);
const saved=structuredClone(row.daily);now+=8*86400000;call({action:'daily-load'});for(const key of['region','regionProgress','completedRegions','earnedTitles','titleLevel','wins'])assert.deepEqual(row.daily[key],saved[key],'日/周重置不能清长期进度');
// 所有门槛独立按成功次数核对，失败/退出/准备/取消均不推进。
for(let count=0;count<=46;count++){
 const old={version:1,region:'gansu',titleLevel:1,sequence:70,day:0,used:2,wins:count,active:null,last:null};
 const migrated=runDaily({action:'daily-load'},{normalCompleted:3,daily:old},now,1).state;
 const expected=1+[1,3,6,10,15,21,28,36,45].filter(n=>count>=n).length;assert.equal(migrated.titleLevel,expected);assert.equal(migrated.regionProgress.gansu.wins,count);assert.equal(migrated.completedRegions.includes('gansu'),count>=23);assert.equal(migrated.earnedTitles.length,expected);assert.ok(migrated.earnedTitles.every(t=>t.unlockedAt===null));assert.equal(old.titleLevel,1,'迁移不可修改输入');
}
const active={id:'daily-round-10',requestId:'daily-old-playing',status:'playing',region:'gansu',payment:'free',seed:1};
const old={version:1,region:'gansu',titleLevel:4,sequence:10,day:0,used:3,wins:22,active,last:null};
const migrated=runDaily({action:'daily-load'},{normalCompleted:3,daily:old},now,1).state;assert.deepEqual(migrated.active,active);
const upgraded=runDaily({action:'daily-settle',roundId:active.id,outcome:'won',seconds:99,moves:80,remaining:0},{normalCompleted:3,daily:migrated},now,1).state;assert.equal(upgraded.regionProgress.gansu.wins,23);assert.equal(upgraded.titleLevel,7);
const corrupt=structuredClone(row.daily);corrupt.regionProgress.gansu.wins++;assert.throws(()=>runDaily({action:'daily-load'},{normalCompleted:3,daily:corrupt},now,1));
for(const outcome of['lost','quit']){const id=enter(),before=structuredClone(row.daily);call({action:'daily-settle',roundId:id,outcome});for(const key of['regionProgress','completedRegions','earnedTitles','wins','titleLevel'])assert.deepEqual(row.daily[key],before[key]);}
console.log('PASS 每地区23胜解锁、22胜锁区、活动局禁换、两地区46胜/十级、跨区保留称号收藏与通关地区、同局重试、旧存档0～46胜迁移/活动局保留、退出失败不推进、跨日跨周长期保留、损坏数据拒绝');
