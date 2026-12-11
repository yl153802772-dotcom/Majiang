import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import Module from 'node:module';
import {loadTypeScript} from './typescript.mjs';

const require=createRequire(import.meta.url),{ts}=loadTypeScript();
const originalLoad=Module._load;
Module._load=function(name,...rest){return name==='cc'?{
    ImageAsset:class{},Sprite:class{},SpriteFrame:class{},assetManager:{},isValid:()=>true,
    sys:{platform:'WECHAT_GAME',Platform:{WECHAT_GAME:'WECHAT_GAME'}},
}:originalLoad.call(this,name,...rest);};
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,file);
const {createWorldProfileButton,syncAuthorizedWorldProfile}=require('../assets/Framework/Core/Platform/WorldLeaderboard.ts');
let tap,created,uploads=0,destroyed=0;
globalThis.wx={cloud:{init:()=>{},callFunction:options=>{uploads++;assert.equal(options.data.action,'profile');options.success({result:{ok:true}});}},
    createUserInfoButton:options=>{created=options;return{onTap:callback=>{tap=callback;},destroy:()=>{destroyed++;},show:()=>{}};}};

const wait=()=>new Promise(resolve=>setImmediate(resolve));
let outcome;
const dispose=createWorldProfileButton({left:11,top:22,width:33,height:44},value=>{outcome=value;});
assert.equal(created.style.left,11);assert.equal(created.style.top,22);
tap({userInfo:{nickName:'测试玩家',avatarUrl:'https://thirdwx.qlogo.cn/a.png'}});
await wait();
assert.equal(outcome.status,'accepted');assert.equal(uploads,1);assert.equal(destroyed,1);
dispose();assert.equal(destroyed,1,'重复清理必须安全');

outcome=undefined;
createWorldProfileButton({left:0,top:0,width:1,height:1},value=>{outcome=value;});
tap({errMsg:'getUserInfo:fail cancel'});
assert.equal(outcome.status,'denied');assert.equal(uploads,1);

outcome=undefined;
createWorldProfileButton({left:0,top:0,width:1,height:1},value=>{outcome=value;});
tap({userInfo:{nickName:'微信用户',avatarUrl:'https://thirdwx.qlogo.cn/a.png'}});
await wait();
assert.equal(outcome.status,'failed');assert.equal(uploads,1,'匿名资料不得写入世界榜');
globalThis.wx.getSetting=({success})=>success({authSetting:{'scope.userInfo':true}});
globalThis.wx.getUserInfo=({success})=>success({userInfo:{nickName:'已授权玩家',avatarUrl:'https://thirdwx.qlogo.cn/b.png'}});
assert.equal(await syncAuthorizedWorldProfile(),true);
assert.equal(uploads,2,'已授权资料应自动补齐云端');
globalThis.wx.getSetting=({success})=>success({authSetting:{}});
assert.equal(await syncAuthorizedWorldProfile(),false);
assert.equal(uploads,2,'未授权时不可自动读取资料');
Module._load=originalLoad;delete globalThis.wx;
console.log('PASS 世界榜已授权资料自动同步、首次授权按钮、拒绝、匿名保护与清理');
