/** 云函数真实入口与多文档原子提交，时钟/两个地区/并发重试/跨周/失败回滚。 */
import assert from'node:assert/strict';import fs from'node:fs';import{createRequire}from'node:module';import{runInNewContext}from'node:vm';
const require=createRequire(import.meta.url),weekly=require('../cloudfunctions/worldLeaderboard/daily-weekly.js'),core=require('../cloudfunctions/worldLeaderboard/daily-core.js');
let clock=Date.UTC(2026,11,13,15,59,59,999),owner='A',rows=new Map(),failRegion=false,queue=Promise.resolve();
class SetValue{constructor(v){this.value=structuredClone(v);}}
const adapter=(getStore)=>({command:{set:v=>new SetValue(v)},collection:name=>({
 doc:id=>({get:async()=>{const v=getStore().get(name+'/'+id);if(!v)throw Object.assign(Error('Document not found'),{errCode:-501001});return{data:structuredClone(v)};},set:async({data})=>{if(name==='daily_region_weeks'&&failRegion)throw Error('injected outage');getStore().set(name+'/'+id,structuredClone(data));},update:async({data})=>{const row=getStore().get(name+'/'+id);if(!row)throw Error('Document not found');for(const[k,v]of Object.entries(data))row[k]=structuredClone(v instanceof SetValue?v.value:v);}}),
 where:where=>({limit:limit=>({get:async()=>({data:Array.from(getStore()).filter(([key,v])=>key.startsWith(name+'/')&&Object.entries(where).every(([k,x])=>v[k]===x)).map(([,v])=>structuredClone(v)).slice(0,limit)})})})
})});
const db=adapter(()=>rows);db.runTransaction=work=>{const p=queue.then(async()=>{const next=structuredClone(rows),r=await work(adapter(()=>next));rows=next;return r;});queue=p.catch(()=>{});return p;};
class ClockDate extends Date{static now(){return clock;}}
const exports={};runInNewContext(fs.readFileSync('cloudfunctions/worldLeaderboard/index.js','utf8'),{exports,require:id=>id==='wx-server-sdk'?{init(){},database:()=>db,getWXContext:()=>({OPENID:owner})}:id==='./daily-core'?core:id==='./daily-weekly'?weekly:require(id),Date:ClockDate,Math,console:{error(){}}});
const call=async(action,extra={})=>{const r=await exports.main({action,owner,...extra});assert.equal(r.ok,true,r.error);return r;};
for(const who of['A','B','C'])rows.set('world_scores/'+who,{normalCompleted:6,level:5,score:8000,nickname:'玩家'+who});
async function prepare(who,region,nonce){owner=who;await call('daily-select',{region});const r=await call('daily-prepare',{requestId:'daily-weekly-'+who+'-'+nonce,adCompleted:true});await call('daily-enter',{roundId:r.state.active.id});return r.state.active.id;}
async function win(who,region,nonce){const id=await prepare(who,region,nonce);return call('daily-settle',{roundId:id,outcome:'won',seconds:60,moves:75,remaining:0,points:99999});}
const id=await prepare('A','gansu','1');await Promise.all(Array.from({length:4},()=>call('daily-settle',{roundId:id,outcome:'won',seconds:60,moves:75,remaining:0})));
let board=(await call('daily-board')).board;assert.equal(board.mine.points,1);assert.equal(board.mine.contribution,1);assert.equal(rows.get('world_scores/A').daily.wins,1);
await win('B','gansu','1');board=(await call('daily-board')).board;assert.equal(board.mine.points,2);assert.equal(board.mine.leader.tied,true);assert.equal(board.mine.leader.name,'玩家A');
await win('B','gansu','2');board=(await call('daily-board')).board;assert.equal(board.mine.points,3);assert.equal(board.mine.leader.name,'玩家B');assert.equal(board.mine.leader.points,2);assert.equal(board.mine.leader.tied,false);
for(let i=1;i<=3;i++)await win('C','sichuan',String(i));board=(await call('daily-board')).board;assert.equal(board.mine.points,3);assert.equal(board.entries.find(r=>r.region==='gansu').rank,1);assert.equal(board.entries.find(r=>r.region==='sichuan').rank,1);assert.equal(board.entries.find(r=>r.region==='hunan').rank,null);assert.equal(board.entries.length,34);assert.ok(!JSON.stringify(board).includes('"owner"'));
const oldWeek=board.week,oldRows=structuredClone(rows),last=rows.get('world_scores/C').daily.last;clock++;
board=(await call('daily-board')).board;assert.notEqual(board.week,oldWeek);assert.equal(board.mine.points,0);assert.equal(board.mine.contribution,0);assert.equal(board.weekStart,clock);assert.equal(board.weekEnd-clock,7*86400000);
await call('daily-settle',{roundId:last.id,outcome:'won'});assert.equal((await call('daily-board')).board.mine.points,0,'跨周重试不能重计');
assert.equal(rows.get('world_scores/C').daily.wins,3);assert.equal(rows.get('world_scores/C').daily.region,'sichuan');
const next=await prepare('A','gansu','newweek');const before=structuredClone(rows);failRegion=true;const failure=await exports.main({action:'daily-settle',owner,roundId:next,outcome:'won',seconds:60,moves:75,remaining:0});assert.equal(failure.ok,false);assert.deepEqual(rows,before,'多文档必须整笔回滚');failRegion=false;
await call('daily-settle',{roundId:next,outcome:'won',seconds:60,moves:75,remaining:0});board=(await call('daily-board')).board;assert.equal(board.mine.points,1);assert.equal(board.mine.contribution,1);
for(const[k,v]of oldRows)if(k.startsWith('daily_region_weeks/'))assert.deepEqual(rows.get(k),v,'历史周不能被重置');
const quit=await prepare('B','gansu','quit');await call('daily-settle',{roundId:quit,outcome:'quit'});assert.equal((await call('daily-board')).board.mine.points,1);
rows.set('world_scores/locked',{normalCompleted:2});owner='locked';assert.equal((await exports.main({action:'daily-board'})).ok,false);
assert.equal(rows.get('world_scores/A').score,8000);assert.equal(rows.get('world_scores/A').normalCompleted,6);
console.log('PASS 全国周榜：成功+1、同局并发去重、地区总分/个人贡献、最高贡献者/并列、34地区、周一北京时间00:00、跨周重试/历史保留、失败原子回滚、退出不计分、解锁校验/私有身份不外泄');
