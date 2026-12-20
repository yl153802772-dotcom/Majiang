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
const {rewardedAdUnitFor,showPlacementAd}=require('../assets/Game/Presentation/UI/RewardedAdUnits.ts');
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
const {PlatformManager}=require('../assets/Framework/Core/Platform/PlatformManager.ts');
const adapter=PlatformManager.Instance.adapter;
const modes=['completed','failed','canceled','missingReceipt','retry','onErrorFirst','onErrorLate','loadError','retryError','closeDuringLoad','playingPullError','eventOnly','showOnly'];
const placements=['tool-magnet','tool-remove','tool-shuffle','tool-flip','arena-retry','revival','daily-entry','expand-buffer'];
const sdkError={errCode:1000,errMsg:'广告加载失败'};
const realSetTimeout=globalThis.setTimeout;
let cases=0;
try {
 globalThis.setTimeout=(callback,ms,...args)=>realSetTimeout(callback,ms===120000?40:ms===1500?8:ms,...args);
 for(const placement of placements)for(const mode of modes){
  const calls=[],errors=[],id=rewardedAdUnitFor(placement);
  let close,fail,shows=0;
  globalThis.wx.createRewardedVideoAd=options=>{
   assert.deepEqual(options,{adUnitId:id,multiton:false,disableFallbackSharePage:true});
   calls.push(id);
   return {
    onClose:cb=>close=cb,onError:cb=>fail=cb,
    offClose:cb=>assert.equal(cb,close),offError:cb=>assert.equal(cb,fail),
    destroy:()=>calls.push('destroy'),
    show:async()=>{
     calls.push('show');shows++;
     if(mode==='eventOnly'){fail(sdkError);return new Promise(()=>{});}
     if(mode==='showOnly')return;
     if(mode==='playingPullError'){
      setTimeout(()=>{fail(sdkError);close({isEnded:true});},0);
      return;
     }
     if(shows===1&&!['completed','canceled','missingReceipt'].includes(mode)){
      if(mode==='onErrorFirst'){fail(sdkError);fail(sdkError);}
      throw Error('not ready');
     }
     if(mode==='retryError'){fail(sdkError);close({isEnded:true});throw sdkError;}
     queueMicrotask(()=>{
      if(mode==='missingReceipt')close(undefined);
      else close({isEnded:!['canceled','closeDuringLoad'].includes(mode)});
      close({isEnded:true});
     });
    },
    load:async()=>{
     calls.push('load');
     if(mode==='onErrorLate'){fail(sdkError);await Promise.resolve();}
     if(mode==='loadError'){fail(sdkError);throw sdkError;}
     if(mode==='failed')throw Error('no fill');
     if(mode==='closeDuringLoad')close({isEnded:true});
    },
   };
  };
  const task=showPlacementAd(placement,unit=>adapter.showRewardAd(unit),(...args)=>errors.push(args));
  assert.equal((await adapter.showRewardAd(id)).status,'failed');
  const result=await task;
  adapter.disposeRewardAds();
  const failed=['failed','loadError','retryError','eventOnly','showOnly'].includes(mode);
  const canceled=['canceled','missingReceipt','closeDuringLoad'].includes(mode);
  const steps=['failed','loadError'].includes(mode)?['load']:
      ['retry','onErrorFirst','onErrorLate','retryError','closeDuringLoad'].includes(mode)?['load','show']:[];
  assert.equal(result.status,failed?'failed':canceled?'canceled':'completed',placement+' '+mode);
  assert.deepEqual(calls,[id,'show',...steps],placement+' '+mode);
  assert.equal(errors.length,failed?1:0);
  if(failed)assert.deepEqual(errors[0].slice(0,2),[placement,id]);
  if(mode==='showOnly')assert.equal(result.shown,true);
  cases++;
 }
} finally { globalThis.setTimeout=realSetTimeout; }

// 单例模式（multiton: false）：每个 adUnitId 复用各自原生单例，不调用 destroy()，仅在 dispose 时解绑监听。
const ads=new Map();
let creates=0,cancel=false;
globalThis.wx.createRewardedVideoAd=({adUnitId,multiton,disableFallbackSharePage})=>{
 assert.equal(multiton,false);assert.equal(disableFallbackSharePage,true);
 if(ads.has(adUnitId))return ads.get(adUnitId);
 creates++;
 const a={closes:[],errors:[],loads:0,shows:0,destroys:0,ready:true,failLoad:false,
  onClose(cb){this.closes.push(cb);},onError(cb){this.errors.push(cb);},
  offClose(cb){assert.equal(this.closes[0],cb);this.closes=[];},offError(cb){assert.equal(this.errors[0],cb);this.errors=[];},
  async load(){this.loads++;if(this.failLoad){this.failLoad=false;throw Error('no fill');}this.ready=true;},
  async show(){this.shows++;if(!this.ready)throw Error('consumed');this.ready=false;
   queueMicrotask(()=>{this.ready=true;this.closes.forEach(cb=>cb({isEnded:!cancel}));});},
  destroy(){this.destroys++;},
 };ads.set(adUnitId,a);return a;
};
const all=[...ids,rewardedAdUnitFor('daily-entry')];
assert.equal(creates,0);
for(const id of all){
 for(let round=0;round<3;round++){
  cancel=round===1;
  assert.equal((await adapter.showRewardAd(id)).status,cancel?'canceled':'completed');
  const a=ads.get(id);
  assert.equal(a.loads,0);assert.equal(a.closes.length,1);assert.equal(a.errors.length,1);assert.equal(a.destroys,0);
 }
}
assert.equal(creates,5);
const last=all[all.length-1],a=ads.get(last);cancel=false;a.ready=false;a.failLoad=true;
assert.equal((await adapter.showRewardAd(last)).status,'failed');
assert.equal((await adapter.showRewardAd(last)).status,'completed');
assert.equal((await adapter.showRewardAd(all[0])).status,'completed');
assert.equal(creates,5);
assert.equal((await adapter.showRewardAd(all[0])).status,'completed');
assert.equal(creates,5);
adapter.disposeRewardAds();
for(const a of ads.values()){assert.equal(a.destroys,0);assert.equal(a.closes.length,0);assert.equal(a.errors.length,0);}
Module._load=originalLoad;delete globalThis.wx;
console.log(`PASS ${cases} 个广告回调场景、5 广告位单例复用、失败重试与监听回收`);
