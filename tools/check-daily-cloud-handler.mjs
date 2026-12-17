/** 覆盖真实云函数入口与文档更新语义，不能用纯runDaily测试代替存储边界测试。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
const require=createRequire(import.meta.url),core=require('../cloudfunctions/worldLeaderboard/daily-core.js');
const source=fs.readFileSync('cloudfunctions/worldLeaderboard/index.js','utf8');
class SetValue{constructor(value){this.value=structuredClone(value);}}
function fixture(code){
 let row={normalCompleted:3,level:2,score:2325,nickname:'保留资料',daily:{version:1,region:'gansu',sequence:0,day:Math.floor((Date.now()+8*3600000)/86400000),used:0,wins:0,active:null,last:null}},replacements=0;
 const merge=(target,patch)=>{for(const [key,value]of Object.entries(patch)){
  if(value instanceof SetValue){target[key]=structuredClone(value.value);replacements++;}
  else if(value&&typeof value==='object'&&!Array.isArray(value)){
   if(target[key]===null)throw Error('Cannot create nested field under null');
   target[key]??={};merge(target[key],value);
  }else target[key]=value;
 }};
 const doc={get:async()=>({data:structuredClone(row)}),update:async({data})=>{const next=structuredClone(row);merge(next,data);row=next;}};
 let queue=Promise.resolve();const db={command:{set:value=>new SetValue(value)},collection:()=>({doc:()=>doc}),runTransaction:work=>{const p=queue.then(()=>work(db));queue=p.catch(()=>{});return p;}};
 const exports={};runInNewContext(code,{exports,require:id=>id==='wx-server-sdk'?{init(){},database:()=>db,getWXContext:()=>({OPENID:'test-owner'})}:id==='./daily-core'?core:id==='./daily-weekly'?{awardDailyWin:async()=>{}}:(()=>{throw Error('unexpected module');})(),Date,Math,console:{error(){}}});
 return{call:event=>exports.main({owner:'test-owner',...event}),row:()=>row,replacements:()=>replacements};
}
const old=fixture(source.replace('daily:db.command.set(result.state)','daily:result.state'));
assert.equal((await old.call({action:'daily-prepare',requestId:'daily-old-null-repro'})).ok,false,'旧入口在null→对象的写入失败');assert.equal(old.row().daily.used,0);
const f=fixture(source),call=async event=>{const r=await f.call(event);assert.equal(r.ok,true,r.error);return r;};
let r=await call({action:'daily-prepare',requestId:'daily-real-handler-1'});const first=r.state.active.id;assert.equal(r.state.used,0);assert.ok(f.replacements()>0);
await call({action:'daily-cancel',roundId:first});assert.equal(f.row().daily.active,null);
r=await call({action:'daily-prepare',requestId:'daily-real-handler-2'});const id=r.state.active.id;
await Promise.all([call({action:'daily-enter',roundId:id}),call({action:'daily-enter',roundId:id})]);assert.equal(f.row().daily.used,1);
const result={action:'daily-settle',roundId:id,outcome:'won',seconds:70,moves:60,remaining:0};await call(result);await call(result);assert.equal(f.row().daily.wins,1);assert.equal(f.row().daily.active,null);
r=await call({action:'daily-prepare',requestId:'daily-real-handler-3'});await call({action:'daily-enter',roundId:r.state.active.id});await call({action:'daily-settle',roundId:r.state.active.id,outcome:'quit'});assert.equal(f.row().daily.used,2);assert.equal(f.row().daily.wins,1);
assert.equal(f.row().nickname,'保留资料');assert.equal(f.row().score,2325);assert.equal(f.row().normalCompleted,3);assert.equal(f.row().daily.region,'gansu');
assert.equal((await f.call({action:'daily-enter',owner:'wrong',roundId:'none'})).ok,false);
console.log('PASS 云函数入口/嵌套写入：复现旧null→对象失败，整字段替换修复；准备取消、重复入场、结算、再次开局、身份与原成绩保留');
