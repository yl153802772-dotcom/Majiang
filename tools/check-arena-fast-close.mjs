import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadTypeScript} from './typescript.mjs';

const {ts}=loadTypeScript();
const source=readFileSync(new URL('../assets/ArenaUI/ArenaButton.ts',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
const events={TOUCH_START:'start',TOUCH_END:'end',TOUCH_CANCEL:'cancel'};
class FakeNode {
    static EventType=events;
    listeners=new Set();
    on(event){this.listeners.add(event);}
    off(event){this.listeners.delete(event);}
    getComponent(){return {interactable:true};}
    getChildByName(){return null;}
}
const modules={cc:{_decorator:{ccclass:()=>target=>target,property:()=>{}},Button:class {},Component:class {},Label:class {},Node:FakeNode}};
const exports={};
new Function('require','module','exports',code)(name=>modules[name],{exports},exports);
const button=new exports.ArenaButton();
const first=new FakeNode();button.node=first;button.onEnable();
assert.equal(first.listeners.size,3);
button.node=null;button.onDisable();
assert.equal(first.listeners.size,0,'button must unbind the captured node after editor clears Component.node');
button.onDisable();
const second=new FakeNode();button.node=second;button.onEnable();button.onDisable();
assert.equal(second.listeners.size,0,'reopened button must not retain touch listeners');
console.log('PASS arena button fast close after Component.node becomes null');
