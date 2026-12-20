import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import Module from 'node:module';
import {loadTypeScript} from './typescript.mjs';

const require=createRequire(import.meta.url),{ts}=loadTypeScript();
const originalLoad=Module._load;
const pending=[];
let frames=0,texturesDestroyed=0,imagesDestroyed=0;
class ImageAsset{
    valid=true;refs=0;noNative=false;
    get data(){return this.valid&&!this.noNative?{}:null;}
    addRef(){this.refs++;return this;}
    decRef(){this.refs--;if(this.refs===0){this.valid=false;imagesDestroyed++;}return this;}
}
const cc={ImageAsset,Sprite:class{},SpriteFrame:class{
    static createWithImage(image){assert.equal(image.valid,true);frames++;return{valid:true,texture:{valid:true,destroy(){this.valid=false;texturesDestroyed++;}},destroy(){this.valid=false;}};}
},assetManager:{loadRemote:(url,options,callback)=>pending.push(callback),releaseAsset:()=>assert.fail('共享头像不能强制释放')},
isValid:value=>!!value?.valid,sys:{platform:'WECHAT_GAME',Platform:{WECHAT_GAME:'WECHAT_GAME'}}};
Module._load=function(name,...rest){return name==='cc'?cc:originalLoad.call(this,name,...rest);};
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,file);
const {LifecycleScope}=require('../assets/Framework/Kernel/LifecycleScope.ts');
const {bindWorldAvatar}=require('../assets/Framework/Core/Platform/WorldLeaderboard.ts');
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const url='https://thirdwx.qlogo.cn/mmopen/test/132';
const first=new LifecycleScope(),second=new LifecycleScope();
const spriteA={valid:true,spriteFrame:null},spriteB={valid:true,spriteFrame:null};
bindWorldAvatar(spriteA,url,first);bindWorldAvatar(spriteB,url,second);
assert.equal(pending.length,1,'同一头像应只下载一次');
const image=new ImageAsset();pending.shift()(null,image);await wait();
assert.equal(frames,2);assert.equal(image.refs,1);
first.dispose();assert.equal(image.valid,true,'另一个榜单仍使用时图片必须保留');
assert.ok(spriteB.spriteFrame);assert.equal(texturesDestroyed,1);
second.dispose();assert.equal(image.refs,1);assert.equal(imagesDestroyed,0);assert.equal(texturesDestroyed,2);

const third=new LifecycleScope(),spriteC={valid:true,spriteFrame:null};
bindWorldAvatar(spriteC,url,third);await wait();
assert.equal(pending.length,0,'重新打开榜单应命中缓存');
assert.ok(spriteC.spriteFrame);
const idle=[];
for(let i=0;i<24;i++){
    const scope=new LifecycleScope(),asset=new ImageAsset();
    bindWorldAvatar({valid:true,spriteFrame:null},url+'?id='+i,scope);
    pending.shift()(null,asset);await wait();scope.dispose();idle.push(asset);
}
assert.equal(image.valid,true,'在用头像不能被淘汰');
assert.equal(idle[0].valid,false,'第 25 条进入后应淘汰最早空闲的头像');
assert.ok(idle.slice(1).every(asset=>asset.refs===1));
assert.equal(imagesDestroyed,1);
third.dispose();
const late=new LifecycleScope(),closed={valid:true,spriteFrame:null};
bindWorldAvatar(closed,url+'?late',late);
late.dispose();pending.shift()(null,new ImageAsset());await wait();
assert.equal(closed.spriteFrame,null,'页面已关闭时不得创建头像纹理');
assert.equal(imagesDestroyed,2);
const fourth=new LifecycleScope(),spriteD={valid:true,spriteFrame:null};
bindWorldAvatar(spriteD,url+'?invalid',fourth);
const invalid=new ImageAsset();invalid.noNative=true;
const warning=console.warn;console.warn=()=>{};
pending.shift()(null,invalid);await wait();console.warn=warning;
assert.equal(spriteD.spriteFrame,null,'原生图片数据为空时不能送入 Cocos 纹理');
fourth.dispose();
Module._load=originalLoad;
console.log('PASS 头像共享下载、关榜释放纹理、24 条 LRU 缓存、在用保护和关闭时迟到回调');
