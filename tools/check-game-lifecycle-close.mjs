import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadTypeScript} from './typescript.mjs';

const {ts}=loadTypeScript();
const source=readFileSync(new URL('../assets/Game/Bootstrap/GameAppLifecycle.ts',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={};
new Function('module','exports',code)({exports},exports);
const {GameAppLifecycle}=exports;

let finish;
const token=GameAppLifecycle.tryClaim();
assert.ok(token);
let component={isValid:true};
const closing=GameAppLifecycle.release(token,async()=>{
    assert.equal(component.isValid,true,'scene owners must be cleaned before editor invalidates components');
    assert.equal(GameAppLifecycle.tryClaim(),null,'reentrant scene claim must be blocked during synchronous teardown');
    component.isValid=false;
    await new Promise(resolve=>{finish=resolve;});
});
assert.equal(component.isValid,false,'release must start teardown synchronously');
assert.equal(GameAppLifecycle.tryClaim(),null,'new scene must wait for asynchronous module cleanup');
finish();
await closing;
assert.ok(GameAppLifecycle.tryClaim(),'owner can be claimed after cleanup finishes');
console.log('PASS editor scene close starts synchronously and blocks new owner until complete');
