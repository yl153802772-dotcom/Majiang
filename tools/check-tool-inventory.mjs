import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';

const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,f);
const {PlayerAccount}=require('../assets/Game/Application/PlayerAccount.ts');
const {arenaRewardTool}=require('../assets/Game/Domain/ArenaRewards.ts');
const {RewardedActionFlow}=require('../assets/Game/Application/RewardedActionFlow.ts');
const day=24*60*60*1000;
function fixture(raw=null){
    const db={value:raw,fail:false};
    const account=new PlayerAccount({load:async()=>db.value,save:async state=>{
        if(db.fail)throw Error('storage failure');db.value=structuredClone(state);
    }});
    return{account,db};
}
async function check(name,fn){await fn();console.log('PASS',name);}

await check('旧存档保留守擂库存，新增通用库存从零开始',async()=>{
    const {account:a,db}=fixture();await a.init(1000);
    await a.grantArenaDefenseReward({settlementId:'defense-a',role:'defender',outcome:'won',rewardSeed:7});
    delete db.value.globalToolInventory;delete db.value.dailyGlobalToolDay;delete db.value.dailyGlobalToolClaims;
    delete db.value.pendingToolUse;
    const b=fixture(db.value).account;await b.init(1000);
    assert.equal(b.snapshot.toolInventory[arenaRewardTool(7)],1);
    assert.deepEqual(b.snapshot.globalToolInventory,{magnet:0,remove:0,shuffle:0,flip:0});
});

await check('通用道具每天三次，跨北京时间零点重置且写盘失败不扣次数',async()=>{
    const {account:a,db}=fixture();await a.init(0);
    assert.equal(await a.claimDailyGlobalTool('magnet',0),1);
    assert.equal(await a.claimDailyGlobalTool('flip',0),2);
    assert.equal(await a.claimDailyGlobalTool('shuffle',0),3);
    assert.equal(await a.claimDailyGlobalTool('remove',0),null);
    assert.equal(a.snapshot.globalToolInventory.remove,0);
    db.fail=true;await assert.rejects(()=>a.claimDailyGlobalTool('remove',day));
    assert.equal(a.snapshot.dailyGlobalToolClaims,3);
    db.fail=false;assert.equal(await a.claimDailyGlobalTool('remove',day),1);
    assert.equal(a.snapshot.globalToolInventory.remove,1);
    assert.equal(await a.claimDailyGlobalTool('remove',0),null);
});

await check('普通局不能使用擂台库存；擂台先用专属再用通用',async()=>{
    const {account:a}=fixture();await a.init(0);
    const reward=await a.grantArenaDefenseReward({settlementId:'defense-b',role:'defender',outcome:'won',rewardSeed:11});
    const tool=reward.tool;
    assert.equal(await a.consumeTool(tool,false),null);
    assert.equal(await a.claimDailyGlobalTool(tool,0),1);
    assert.equal(await a.consumeTool(tool,true),'arena');
    assert.equal(await a.confirmToolUse(tool,'arena'),true);
    assert.equal(await a.consumeTool(tool,false),'global');
    assert.equal(await a.confirmToolUse(tool,'global'),true);
    assert.equal(await a.consumeTool(tool,true),null);
});

await check('失败退回与中途关闭后恢复预扣，已确认使用不恢复',async()=>{
    const {account:a,db}=fixture();await a.init(0);
    await a.claimDailyGlobalTool('flip',0);
    assert.equal(await a.consumeTool('flip',false),'global');
    await a.restoreTool('flip','global');
    assert.equal(a.snapshot.globalToolInventory.flip,1);
    assert.equal(await a.consumeTool('flip',false),'global');
    const reopened=fixture(db.value).account;await reopened.init(0);
    assert.equal(reopened.snapshot.globalToolInventory.flip,1);
    assert.equal(reopened.snapshot.pendingToolUse,null);
    assert.equal(await reopened.consumeTool('flip',false),'global');
    assert.equal(await reopened.confirmToolUse('flip','global'),true);
    const final=fixture(reopened.snapshot).account;await final.init(0);
    assert.equal(final.snapshot.globalToolInventory.flip,0);
});

await check('未存盘不扣库存，错误来源不能退到另一库存',async()=>{
    const {account:a,db}=fixture();await a.init(0);await a.claimDailyGlobalTool('remove',0);
    db.fail=true;await assert.rejects(()=>a.consumeTool('remove',false));
    assert.equal(a.snapshot.globalToolInventory.remove,1);
    db.fail=false;assert.equal(await a.consumeTool('remove',false),'global');
    await assert.rejects(()=>a.restoreTool('remove','arena'));
    assert.equal(a.snapshot.toolInventory.remove,0);
    await a.restoreTool('remove','global');
});

await check('无库存时视频完成才执行道具，取消和旧牌局不会执行',async()=>{
    let status='canceled',uses=0,current=true;
    const flow=new RewardedActionFlow(async()=>({status}));
    const target={isCurrent:()=>current,commit:()=>{uses++;return true;}};
    assert.equal(await flow.attempt('tool-magnet',target),'canceled');assert.equal(uses,0);
    status='completed';current=false;
    assert.equal(await flow.attempt('tool-magnet',target),'stale');assert.equal(uses,0);
    current=true;
    assert.equal(await flow.attempt('tool-magnet',target),'applied');assert.equal(uses,1);
    flow.dispose();
});
