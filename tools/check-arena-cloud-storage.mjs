/** 微信文件双缓冲契约；只替换平台端口，不连接真实微信或云端。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),Module=require('node:module'),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const load=Module._load;Module._load=function(id,...args){if(id==='cc')return{sys:{platform:1,Platform:{WECHAT_GAME:1}}};return load.call(this,id,...args);};
const {createArenaCloud}=require('../assets/Framework/Core/Platform/ArenaLeaderboard.ts');Module._load=load;
const old=globalThis.wx,files=new Map(),keys=new Map();let failPointer=false,denyRead=false,submitted=0;
globalThis.wx={env:{USER_DATA_PATH:'/test'},getFileSystemManager:()=>({readFile:o=>denyRead?o.fail(Error('permission denied')):files.has(o.filePath)?o.success({data:files.get(o.filePath)}):o.fail({errMsg:'readFile:fail '+o.filePath+' not found'}),writeFile:o=>{files.set(o.filePath,o.data);o.success();}}),cloud:{init(){},callFunction:o=>{
 const d=o.data;let result={ok:true};if(d.action==='start')result.attempt={id:'cloud-'+d.nonce,seed:17,rulesVersion:'fixture',createdAt:1};
 if(d.action==='submit'){submitted++;result.receipt={attemptId:d.attemptId,periodId:'2026-11-23',settledAt:1,points:27};}o.success({result});
}}};
const storage={read:async k=>keys.get(k)??null,write:async(k,v)=>{assert.ok(v.length<1024,'Storage only holds a small manifest');if(failPointer)throw Error('pointer write failed');keys.set(k,v);}};
try{
 const q=createArenaCloud(storage);await q.begin('large');const large=Array.from({length:6000},()=>({kind:'select',blockId:'B01',fixturePadding:'x'.repeat(170)}));await q.capture('large',large);
 assert.ok(Math.max(...files.values().map(s=>s.length))>1024*1024);const reload=createArenaCloud(storage);await reload.flush();assert.equal(submitted,1);assert.equal(files.size,2);console.log('PASS >1MB audit persists in bounded double files; small Storage pointer, restart flush');
 const q2=createArenaCloud(storage);await q2.begin('pointer-failure');const before=keys.get('majing.arena-cloud.pending.v1');failPointer=true;await assert.rejects(()=>q2.capture('pointer-failure',[{kind:'select',blockId:'B01'}]));assert.equal(keys.get('majing.arena-cloud.pending.v1'),before);
 failPointer=false;await q2.flush();assert.equal(submitted,2);assert.equal(files.size,2);console.log('PASS failed pointer leaves old file readable, volatile capture retries and clears after receipt');
 const pointer='majing.arena-cloud.pending.v1';
 keys.set(pointer,JSON.stringify({bank:'b'}));files.delete('/test/arena-pending-b.json');
 files.set('/test/arena-pending-a.json',JSON.stringify([{roundId:'recover',nonce:'recover',attempt:{id:'recovered-attempt',seed:17,rulesVersion:'fixture',createdAt:1},score:{basePoints:27,comboPoints:0,totalPoints:27,moveCount:1,elapsedMs:1}}]));
 const recovered=createArenaCloud(storage);await recovered.flush();assert.equal(submitted,3);assert.ok(files.has('/test/arena-pending-b.json'));console.log('PASS missing active bank recovers alternate before next write');
 files.clear();keys.set(pointer,JSON.stringify({bank:'b'}));
 const fresh=createArenaCloud(storage);await fresh.begin('fresh');assert.ok(files.has('/test/arena-pending-a.json'));console.log('PASS stale pointer with both files missing starts a new queue');
 const beforeDenied=keys.get(pointer),filesBeforeDenied=new Map(files);
 denyRead=true;const unavailable=createArenaCloud(storage);await assert.rejects(()=>unavailable.begin('denied'),/permission denied/);denyRead=false;
 assert.equal(keys.get(pointer),beforeDenied);assert.deepEqual(files,filesBeforeDenied);console.log('PASS permission failure does not reset or overwrite the queue');
}finally{globalThis.wx=old;}
console.log(JSON.stringify({checks:5,realWechat:false}));
