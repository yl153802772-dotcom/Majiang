import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';

// 中文注释：用内存微信云端和本地存储，验证断线落盘、重启重试及最高成绩收敛。
const require=createRequire(import.meta.url),Module=require('node:module'),{ts}=loadTypeScript();
require.extensions['.ts']=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,file);
const originalLoad=Module._load;
Module._load=function(id,...args){if(id==='cc')return{sys:{platform:1,Platform:{WECHAT_GAME:1}}};return originalLoad.call(this,id,...args);};
const {WorldScoreSync}=require('../assets/Framework/Core/Platform/WorldLeaderboard.ts');
Module._load=originalLoad;
const state=new Map(),calls=[];
const storage={read:async key=>state.get(key)??null,write:async(key,value)=>{state.set(key,value);}};
let online=false;
const oldWx=globalThis.wx;
globalThis.wx={cloud:{init(){},callFunction({data,success,fail}){calls.push(data);online?success({result:{ok:true}}):fail(Error('offline'));}}};
try{
    const queue=new WorldScoreSync(storage);
    await assert.rejects(()=>queue.record(2,90));
    assert.deepEqual(JSON.parse(state.get('majing.world.pending.v1')),{level:2,seconds:90});
    await assert.rejects(()=>queue.record(1,1));
    assert.equal(JSON.parse(state.get('majing.world.pending.v1')).level,2);
    online=true;
    await new WorldScoreSync(storage).flush();
    assert.equal(state.get('majing.world.pending.v1'),'');
    assert.deepEqual(calls.at(-1),{action:'submit',level:2,seconds:90});
    await new WorldScoreSync(storage).flush();
    assert.equal(calls.length,3,'已确认成绩不得重复提交');
    await assert.rejects(()=>queue.record(0,2));
    console.log('PASS offline score persists, lower score cannot replace it, restart submits once');
}finally{globalThis.wx=oldWx;}
