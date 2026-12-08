import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';

const {ts}=loadTypeScript(),require=createRequire(import.meta.url);
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,file);
const {PlayerAccount,MAX_STARS}=require('../assets/Game/Application/PlayerAccount.ts');
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const copy=value=>value==null?null:structuredClone(value);
function fixture(initial=null){const db={value:copy(initial),fail:false};const account=new PlayerAccount({load:async()=>copy(db.value),save:async state=>{if(db.fail)throw Error('save failed');db.value=copy(state);}});return{account,db};}
let checks=0,serial=0;
async function test(name,fn){await fn();checks++;console.log('PASS '+name);}
const day=Date.UTC(2026,11,4,15,59,59);

await test('每日第一副只发一次；北京时间00:00换日',async()=>{
 const {account:a,db}=fixture();await a.init(day);
 assert.equal(await a.grantNormalDailyMeld(day),'awarded');
 assert.equal(await a.grantNormalDailyMeld(day+500),'duplicate');
 const reload=fixture(db.value).account;await reload.init(day+500);
 assert.equal(await reload.grantNormalDailyMeld(day+500),'duplicate');
 assert.equal(await reload.grantNormalDailyMeld(day+1000),'awarded');
 assert.equal(await reload.grantNormalDailyMeld(day),'duplicate');
 assert.equal(reload.balance.stars,2);
});

await test('新关首次通关各奖一星；重复通关和低关不重复发',async()=>{
 const {account:a}=fixture();await a.init(day);
 assert.equal(await a.grantNormalClear(1),'awarded');
 assert.equal(await a.grantNormalClear(1),'duplicate');
 assert.equal(await a.grantNormalClear(2),'awarded');
 assert.equal(await a.grantNormalClear(1),'duplicate');
 assert.equal(a.balance.stars,2);
});

await test('每日凑副与关卡通关并发各只发一次，上限五颗',async()=>{
 const {account:a}=fixture();await a.init(day);
 const result=await Promise.all([a.grantNormalDailyMeld(day),a.grantNormalDailyMeld(day),a.grantNormalClear(1),a.grantNormalClear(1)]);
 assert.deepEqual(result.sort(),['awarded','awarded','duplicate','duplicate']);
 assert.equal(a.balance.stars,2);
 for(const level of [2,3,4])assert.equal(await a.grantNormalClear(level),'awarded');
 assert.equal(a.balance.stars,MAX_STARS);
 assert.equal(await a.grantNormalClear(5),'capped');
 assert.equal(a.snapshot.rewardedNormalLevel,5);
 const ticket=await a.reserveArena(7,day,'retry-resources');assert.ok(ticket);
 assert.equal(a.balance.stars,4);await a.confirmArena(ticket.id);await a.finishArena(ticket.id,false);
 assert.equal(await a.grantNormalClear(5),'duplicate');
 assert.equal(await a.grantNormalClear(6),'awarded');assert.equal(a.balance.stars,MAX_STARS);
});

await test('满星当天领奖记录仍去重；次日消费后可再领',async()=>{
 const {account:a}=fixture({version:1,balance:{stars:5,energy:6}});await a.init(day);
 assert.equal(await a.grantNormalDailyMeld(day),'capped');
 const ticket=await a.reserveArena(1,day,'retry-resources');await a.confirmArena(ticket.id);await a.finishArena(ticket.id,false);
 assert.equal(await a.grantNormalDailyMeld(day),'duplicate');
 assert.equal(await a.grantNormalDailyMeld(day+1000),'awarded');
 assert.equal(a.balance.stars,5);
});

await test('旧高余额迁移截到五；退款和外部写入不能超过上限',async()=>{
 const {account:a,db}=fixture({version:1,balance:{stars:8,energy:6}});await a.init(day);
 assert.equal(a.balance.stars,5);assert.equal(db.value.balance.stars,5);
 await assert.rejects(()=>a.setBalance({stars:6,energy:6},undefined,day),/Invalid balance/);
 const ticket=await a.reserveArena(1,day,'retry-resources');
 assert.equal(a.balance.stars,4);
 assert.equal(await a.grantNormalClear(1),'awarded');assert.equal(a.balance.stars,5);
 assert.equal(await a.cancelLoading(ticket.id,day),true);assert.equal(a.balance.stars,5);
});

await test('复活扣费后获得星星，退款只补体力且不突破五颗',async()=>{
 const {account:a}=fixture({version:1,balance:{stars:5,energy:6}});await a.init(day);
 const before={stars:5,energy:6},charged={stars:4,energy:5};
 await a.setBalance(charged,before,day);
 assert.equal(await a.grantNormalDailyMeld(day),'awarded');
 await a.setBalance(before,charged,day);
 assert.deepEqual(a.balance,before);
});

await test('旧普通关进度不补发，下一新关才发；异常参数不写盘',async()=>{
 const {account:a,db}=fixture({version:1,balance:{stars:0,energy:6}});await a.init(day,12);
 assert.equal(a.balance.stars,0);
 assert.equal(await a.grantNormalClear(12),'duplicate');
 assert.equal(await a.grantNormalClear(13),'awarded');
 const saved=copy(db.value);
 await assert.rejects(()=>a.grantNormalClear(0),/Invalid normal level/);
 assert.throws(()=>a.grantNormalDailyMeld(NaN),/clock/);
 assert.deepEqual(db.value,saved);
});

await test('新版钱包进度先保存后奖励失败，重启补发一次并封顶',async()=>{
 const {account:a,db}=fixture();await a.init(day);
 const reload=fixture(db.value).account;await reload.init(day,1);
 assert.equal(reload.balance.stars,1);assert.equal(reload.snapshot.rewardedNormalLevel,1);
 const again=fixture(reload.snapshot).account;await again.init(day,1);
 assert.equal(again.balance.stars,1);
 const capped=fixture({...db.value,balance:{stars:4,energy:6}}).account;
 await capped.init(day,4);assert.equal(capped.balance.stars,5);
 assert.equal(capped.snapshot.rewardedNormalLevel,4);
});

await test('写盘失败不发奖、不登记已领；恢复后可重试',async()=>{
 const {account:a,db}=fixture();await a.init(day);
 db.fail=true;
 await assert.rejects(()=>a.grantNormalDailyMeld(day),/save failed/);
 await assert.rejects(()=>a.grantNormalClear(1),/save failed/);
 assert.equal(a.balance.stars,0);assert.equal(a.snapshot.dailyNormalMeldDay,null);
 db.fail=false;
 assert.equal(await a.grantNormalDailyMeld(day),'awarded');
 assert.equal(await a.grantNormalClear(1),'awarded');
});

await test('真实教学关路线产生计入副牌事件并最终通关',()=>{
 const generated=generateLevel(1,314159),session=new GameSession({level:generated.level,nextSessionId:()=>`star-${++serial}`});
 let melds=0;
 for(const blockId of generated.route){
  if(session.getSnapshot().phase==='Won')break;
  const result=session.dispatch({kind:'select',sessionId:session.getSnapshot().sessionId,blockId});
  assert.equal(result.accepted,true);
  melds+=result.events.filter(event=>event.kind==='combination-resolved'&&event.payload.counted).length;
 }
 assert.ok(melds>=1);assert.equal(session.getSnapshot().phase,'Won');
});

console.log(JSON.stringify({checks,starCap:MAX_STARS}));
