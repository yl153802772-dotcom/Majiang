import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import Module from 'node:module';
import {loadTypeScript} from './typescript.mjs';

const require=createRequire(import.meta.url),{ts}=loadTypeScript();
const originalLoad=Module._load;
class Node{constructor(name){this.name=name;this.layer=1;this.isValid=true;}addComponent(Type){return new Type();}setPosition(){}removeFromParent(){this.parent=null;}destroy(){this.isValid=false;}}
class UITransform{setContentSize(){}}
class SubContextView{}
Module._load=function(name,...rest){return name==='cc'?{Node,UITransform,SubContextView,isValid:n=>n.isValid,sys:{platform:'WECHAT_GAME',Platform:{WECHAT_GAME:'WECHAT_GAME'}}}:originalLoad.call(this,name,...rest);};
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,f);
const {FriendLeaderboard}=require('../assets/Framework/Core/Platform/FriendLeaderboard.ts');
const {rewardedAdUnitFor,showRewardedWithFallback}=require('../assets/Game/Presentation/UI/RewardedAdUnits.ts');
const sent=[];
let state,authorizes=0,settings=0;
globalThis.wx={getOpenDataContext:()=>({postMessage:message=>sent.push(message)}),
    getSetting:({success})=>success({authSetting:state===undefined?{}:{'scope.WxFriendInteraction':state}}),
    requirePrivacyAuthorize:({success})=>success(),
    authorize:({success})=>{authorizes++;state=true;success();},
    openSetting:({success})=>{settings++;state=true;success({authSetting:{'scope.WxFriendInteraction':true}});},
};
const board=FriendLeaderboard.Instance,parent=new Node('ranking');
assert.equal(await board.show(parent),'shown');assert.equal(authorizes,1);
assert.equal(sent.at(-1).action,'show');board.hide();
state=false;assert.equal(await board.show(parent),'denied');assert.equal(sent.at(-1).action,'hide');
assert.equal(await board.openSettings(),true);assert.equal(settings,1);
assert.equal(await board.show(parent),'shown');assert.equal(authorizes,1);board.hide();
const getSetting=globalThis.wx.getSetting;
const authorize=globalThis.wx.authorize;
state=undefined;
globalThis.wx.authorize=({fail})=>fail({errno:1026,errMsg:'authorize:fail please go to mp open official popup or use wx.onNeedPrivacyAuthorization'});
assert.equal(await board.show(parent),'privacy-required');
globalThis.wx.authorize=authorize;
globalThis.wx.getSetting=({fail})=>fail(new Error('setting unavailable'));
assert.equal(await board.show(parent),'failed');
globalThis.wx.getSetting=getSetting;
const ids=['adunit-bd8c090c7f6639d0','adunit-cb39081f83919323','adunit-49ed6f77b58fcd31','adunit-661b0a4cb38d5ead'];
for(const [i,tool] of ['magnet','remove','shuffle','flip'].entries())assert.equal(rewardedAdUnitFor('tool-'+tool),ids[i]);
assert.equal(rewardedAdUnitFor('revival'),'adunit-9bb438d4f854cf31');
assert.equal(rewardedAdUnitFor('expand-buffer'),'adunit-9bb438d4f854cf31');
assert.equal(rewardedAdUnitFor('arena-retry'),'adunit-9bb438d4f854cf31');
const played=[],errors=[];
const play=async id=>{played.push(id);return played.length===1?{status:'failed',error:'no fill'}:{status:'completed'};};
assert.equal((await showRewardedWithFallback('arena-retry',play,(...args)=>errors.push(args))).status,'completed');
assert.deepEqual(played,[rewardedAdUnitFor('arena-retry'),rewardedAdUnitFor('tool-magnet')]);
assert.equal(errors.length,1);
played.length=0;
assert.equal((await showRewardedWithFallback('tool-remove',play,()=>{})).status,'failed');
assert.deepEqual(played,[rewardedAdUnitFor('tool-remove')]);
played.length=0;
assert.equal((await showRewardedWithFallback('arena-retry',async id=>{played.push(id);return {status:'canceled'};},()=>{})).status,'canceled');
assert.equal(played.length,1,'玩家主动关闭时不可自动弹出第二个广告');
played.length=0;
assert.equal((await showRewardedWithFallback('arena-retry',async id=>{played.push(id);return {status:'failed',shown:true};},()=>{})).status,'failed');
assert.equal(played.length,1,'广告已播放后报错不得弹出第二个广告');
Module._load=originalLoad;delete globalThis.wx;
console.log('PASS 好友权限首次申请、拒绝后设置、开放域消息；5个正式广告位映射');
