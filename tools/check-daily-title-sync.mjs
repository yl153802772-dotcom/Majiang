/** 云端旧存档迁移、地区/等级唯一来源、只读展示与并发入场隔离。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {runDaily}=require('../cloudfunctions/worldLeaderboard/daily-core.js'),{DailyChallengeService}=require('../assets/Game/Presentation/DailyChallengeService.ts');
const now=Date.UTC(2026,11,12,12),day=Math.floor((now+8*3600000)/86400000),active={id:'daily-round-9',status:'playing',region:'gansu',requestId:'daily-title-playing',payment:'free'};
const old={version:1,region:'gansu',sequence:9,day,used:3,wins:2,active,last:{id:'daily-round-8',outcome:'quit'}},row={normalCompleted:3,daily:structuredClone(old)};
let result=runDaily({action:'daily-load'},row,now,1).state;assert.equal(result.titleLevel,2);for(const key of ['titleLevel','progressVersion','regionProgress','completedRegions','earnedTitles'])delete result[key];assert.deepEqual(result,old);assert.deepEqual(row.daily,old,'纯迁移不可修改输入对象');
result=runDaily({action:'daily-load'},{...row,daily:{...old,titleLevel:4}},now,1).state;assert.equal(result.titleLevel,4);assert.equal(result.region,'gansu');assert.equal(result.used,3);assert.deepEqual(result.active,active);
assert.throws(()=>runDaily({action:'daily-select',region:'chongqing'},row,now,1));
const empty=runDaily({action:'daily-load'},{normalCompleted:3},now,1).state;assert.equal(empty.region,null);assert.equal(empty.titleLevel,null);const selected=runDaily({action:'daily-select',region:'gansu'},{normalCompleted:3,daily:empty},now,1).state;assert.equal(selected.titleLevel,1);
const storage={read:async()=>{throw Error('展示称号不得读取/结算入场重试缓存');},write:async()=>{throw Error('展示称号不得写入本地库存');}};
let sent=[],replyState={...old,titleLevel:4},owner='isolated-title';const service=new DailyChallengeService(storage,async data=>{sent.push(data);return{ok:true,owner,state:structuredClone(replyState)};});
assert.deepEqual(await service.readTitle(),{region:'gansu',titleLevel:4});assert.equal(service.state,undefined,'只读展示不能接管入场状态');assert.deepEqual(sent.map(x=>x.action),['daily-load']);
await service.request({action:'daily-load'});const before=JSON.stringify(service.state);replyState={...empty};assert.equal(await service.readTitle(),null);assert.equal(JSON.stringify(service.state),before);owner='changed-account';await assert.rejects(()=>service.readTitle(),/账号已变化/);
let resolveTitle,transportCount=0;const delayed=new DailyChallengeService(storage,async data=>{transportCount++;if(transportCount===1)return new Promise(r=>resolveTitle=r);return{ok:true,owner:'same',state:{...old,titleLevel:4,active:{...active,status:'playing'}}};});
const pending=delayed.readTitle();await delayed.request({action:'daily-enter',roundId:active.id});const current=JSON.stringify(delayed.state);resolveTitle({ok:true,owner:'same',state:{...empty}});assert.equal(await pending,null);assert.equal(JSON.stringify(delayed.state),current,'迟到称号读取不可覆盖最新入场凭据');
console.log('PASS 每日称号：旧存档原地区/次数/活动局保留，地区+等级共用云端，未选区不发默认称号，只读查询不结束牌局，迟到响应不覆盖入场，账号隔离');
