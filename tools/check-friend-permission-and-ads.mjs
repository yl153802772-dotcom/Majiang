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
const modes=['completed','failed','canceled','retry','onErrorFirst','onErrorLate','loadError','retryError','closeDuringLoad','playingError','eventOnly'];
const placements=['tool-magnet','tool-remove','tool-shuffle','tool-flip','arena-retry','revival','daily-entry','expand-buffer'];
for(const placement of placements){
 for(const mode of modes){
  if(mode==='eventOnly'&&placement!=='tool-magnet')continue;
  const calls=[],errors=[],id=rewardedAdUnitFor(placement);
  let close,fail,shows=0;
  const error={errCode:1000,errMsg:'广告加载失败'};
  globalThis.wx.createRewardedVideoAd=({adUnitId,multiton})=>{
   assert.equal(multiton,true);calls.push(adUnitId);
   return {
    onClose:cb=>close=cb,onError:cb=>fail=cb,
    offClose:cb=>assert.equal(cb,close),offError:cb=>assert.equal(cb,fail),
    destroy:()=>calls.push('destroy'),
    show:async()=>{
     calls.push('show');shows++;
     if(mode==='eventOnly'){fail(error);return new Promise(()=>{});}
     if(mode==='playingError'){setTimeout(()=>fail(error),0);return;}
     if(shows===1&&!['completed','canceled'].includes(mode)){
      if(mode==='onErrorFirst'){fail(error);fail(error);}
      throw Error('not ready');
     }
     if(mode==='retryError'){fail(error);throw error;}
     queueMicrotask(()=>{close({isEnded:mode!=='canceled'});close({isEnded:true});fail(error);});
    },
    load:async()=>{
     calls.push('load');
     if(mode==='onErrorLate'){fail(error);await Promise.resolve();}
     if(mode==='loadError'){fail(error);throw error;}
     if(mode==='failed')throw Error('no fill');
     if(mode==='closeDuringLoad')close({isEnded:false});
    },
   };
  };
  const task=showPlacementAd(placement,unit=>adapter.showRewardAd(unit),(...args)=>errors.push(args));
  assert.equal((await adapter.showRewardAd(id)).status,'failed');
  const result=await task;
  await new Promise(resolve=>setTimeout(resolve,0));
  adapter.disposeRewardAds();
  const failed=['failed','loadError','retryError','playingError','eventOnly'].includes(mode);
  const canceled=['canceled','closeDuringLoad'].includes(mode);
  const steps=['failed','loadError','closeDuringLoad'].includes(mode)?['load']:
      ['retry','onErrorFirst','onErrorLate','retryError'].includes(mode)?['load','show']:[];
  assert.equal(result.status,failed?'failed':canceled?'canceled':'completed',placement+' '+mode);
  assert.deepEqual(calls,[id,'show',...steps,...((canceled||result.status==='completed')&&mode!=='closeDuringLoad'?['load']:[]),'destroy'],placement+' '+mode);
  assert.equal(errors.length,failed?1:0);
  if(failed)assert.deepEqual(errors[0].slice(0,2),[placement,id]);
  if(mode==='playingError')assert.equal(result.shown,true);
 }
}
// 连续播放、切换5个道具、预加载失败、重复关闭与统一销毁。
const ads=new Map();let creates=0;
globalThis.wx.createRewardedVideoAd=({adUnitId,multiton})=>{
 assert.equal(multiton,true);creates++;
 const a={closes:[],errors:[],loads:0,shows:0,destroys:0,ready:false,cancel:false,failLoad:false,
  onClose(cb){this.closes.push(cb);},onError(cb){this.errors.push(cb);},
  offClose(cb){assert.equal(this.closes[0],cb);this.closes=[];},offError(cb){assert.equal(this.errors[0],cb);this.errors=[];},
  async load(){this.loads++;if(this.failLoad){this.failLoad=false;this.errors.forEach(cb=>cb({errCode:1000}));throw Error('no fill');}this.ready=true;},
  async show(){this.shows++;if(!this.ready)throw Error('consumed');this.ready=false;
   queueMicrotask(()=>{this.closes.forEach(cb=>cb({isEnded:!this.cancel}));this.closes.forEach(cb=>cb({isEnded:true}));});},
  destroy(){this.destroys++;},
 };ads.set(adUnitId,a);return a;
};
const all=[...ids,rewardedAdUnitFor('daily-entry')];adapter.prepareRewardAds(all);
await new Promise(resolve=>setTimeout(resolve,0));assert.equal(creates,1);
for(const id of all){
 adapter.prepareRewardAds([id]);await new Promise(resolve=>setTimeout(resolve,0));
 for(let round=0;round<3;round++){
 const a=ads.get(id);a.cancel=round===1;
 assert.equal((await adapter.showRewardAd(id)).status,round===1?'canceled':'completed');
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(a.closes.length,1);assert.equal(a.errors.length,1);assert.equal(a.destroys,0);assert.equal(Array.from(ads.values()).filter(v=>v.destroys===0).length,1);
}}
assert.equal(creates,5);
const last=all[all.length-1],a=ads.get(last);a.cancel=false;a.ready=false;a.failLoad=true;
assert.equal((await adapter.showRewardAd(last)).status,'failed');
assert.equal((await adapter.showRewardAd(last)).status,'completed');
await new Promise(resolve=>setTimeout(resolve,0));
adapter.disposeRewardAds();
for(const a of ads.values()){assert.equal(a.destroys,1);assert.equal(a.closes.length,0);assert.equal(a.errors.length,0);}
Module._load=originalLoad;delete globalThis.wx;
console.log('PASS 81个回调场景、5广告位按需切换、连续15次播放及取消、仅1存活实例、预加载失败恢复、监听与统一销毁');
