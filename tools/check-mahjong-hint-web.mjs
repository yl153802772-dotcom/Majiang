/** 擂台真实鼠标回归；9339专用Chrome、8880本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/mahjong-hint01');fs.mkdirSync(dir,{recursive:true});
const pages=await(await fetch('http://127.0.0.1:9339/json/list')).json(),ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let id=0;const requests=new Map(),errors=[],warnings=[],report=[];
// Node内置WebSocket在长时间等待渲染线程时可能不保活；显式保活并记录每个完成项。
const keepAlive=setInterval(()=>{},1000);
report.push=function(...items){const n=Array.prototype.push.apply(this,items);fs.writeFileSync(path.join(dir,'web-progress.json'),JSON.stringify({report:this,errors,warnings},null,2));for(const item of items)console.log('PASS',item.case);return n;};
ws.onclose=()=>{for(const p of requests.values())p.reject(Error('CDP socket closed'));requests.clear();};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=requests.get(m.id);requests.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}
 if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);
 if(m.method==='Runtime.consoleAPICalled'&&['error','warning'].includes(m.params.type))(m.params.type==='error'?errors:warnings).push(m.params.args.map(a=>a.value??a.description));};
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;requests.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
const get=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(e){for(let n=0;n<1000;n++){if(await get(e))return;await sleep(200);}throw Error('timeout '+e);}
async function click(x,y){for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});}
const exists=n=>`cc.director.getScene().getComponentsInChildren(cc.Button).some(b=>b.node.name===${JSON.stringify(n)}&&b.node.activeInHierarchy)`;
async function button(n){const p=await get(`(()=>{const n=cc.director.getScene().getComponentsInChildren(cc.Button).find(b=>b.node.name===${JSON.stringify(n)}&&b.node.activeInHierarchy).node;const p=n.worldPosition;return{x:innerWidth/2+p.x*cc.view.getScaleX(),y:innerHeight/2-p.y*cc.view.getScaleY()};})()`);
 // 显式诊断工具条覆盖底部控件中线；点同一按钮的下半部，保持真实鼠标输入。
 if(p.y>730&&p.y<760)p.y+=28;await click(p.x,p.y);}
const bootstrap="cc.director.getScene().getComponentsInChildren(cc.Component).find(c=>c.session&&c.functionalPages)";
const account=()=>get(bootstrap+'.functionalPages.account.snapshot');const snap=()=>get('__R0__.getSnapshot()');
const labels=()=>get('cc.director.getScene().getComponentsInChildren(cc.Label).filter(l=>l.node.activeInHierarchy).map(l=>({name:l.node.name,text:l.string}))');
async function image(name){const r=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(dir,name+'.png'),Buffer.from(r.data,'base64'));}
async function open(mode='ad-completed'){
 await send('Page.navigate',{url:'http://127.0.0.1:8880/?r01diag=1&arenaTest=1'+(mode?'&reviveTest='+mode:'')});await sleep(300);
 await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_arena')}`);
 // 仅隐藏测试包诊断工具栏，避免覆盖正式按钮；不修改游戏状态。
 await get("cc.director.getScene().getComponentsInChildren(cc.Component).find(c=>c.node.name==='R03DebugControls').node.active=false");
 await button('Btn_arena');await wait(exists('Hit_start_button'));await sleep(250);
}
async function pauseHome(){await button('PauseHit');await wait(exists('Btn_home'));await button('Btn_home');await wait(exists('Hit_start_button'));await sleep(250);}
async function fixture(energy,recoveryAt){
 const state=await account();state.balance.energy=energy;state.energyRecoveryAt=recoveryAt;state.activeArena=null;
 await get(`localStorage.setItem('majing.wallet.test-arena.v2',${JSON.stringify(JSON.stringify(state))})`);
}

import {createRequire} from 'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {simulateEndgameMove}=require('../assets/Game/Domain/EndgamePlanner.ts');
const {canVirtualInsert}=require('../assets/Game/Domain/TerminalRules.ts');
const stable=()=>wait(bootstrap+'.gameRoot?.boardView?.rigid?.running===false');
// 局部回桌后的邻牌仍可运动；验收继续操作应使用真实输入就绪状态，不能要求整桌刚体全休眠。
async function playable(){await wait(bootstrap+'.gameRoot?.readyForInput===true');return get(bootstrap+'.gameRoot.boardView.rigid.stats');}
async function command(kind,more={}){return get(`(()=>{const s=${bootstrap}.session;const r=s.dispatch({kind:${JSON.stringify(kind)},sessionId:s.getSnapshot().sessionId,...${JSON.stringify(more)}});return{accepted:r.accepted,reason:r.reason,snapshot:r.snapshot};})()`);}
async function hold(){await get(`globalThis.__scoreRelease=${bootstrap}.pauses.hold('score-web-test')`);}
async function release(){await get('globalThis.__scoreRelease?.();globalThis.__scoreRelease=null');}
async function prepareRoute(){
 await wait(bootstrap+".gameRoot.canUseTool('shuffle')");await get(`(()=>{globalThis.__scoreRoute=null;${bootstrap}.session.subscribe(r=>{const e=r.events.find(e=>e.kind==='tool-used'&&e.payload.tool==='shuffle');if(e)globalThis.__scoreRoute=e.payload.clearingRoute;});})()`);
 await button('shuffle');await wait('Array.isArray(globalThis.__scoreRoute)');await stable();return get('globalThis.__scoreRoute');
}
async function forceFull(){
 await hold();
 for(let step=0;step<15&&!(await snap()).terminal;step++){
  const p=await get(bootstrap+'.session.position');const before=p.blocks.filter(b=>b.location==='board'||b.location==='buffer').length;
  const options=p.blocks.filter(b=>b.location==='board'&&canVirtualInsert(p,b.definition.id).legal).map(b=>({b,next:simulateEndgameMove(p,b.definition.id)}));
  const candidate=options.find(({next})=>next?.phase==='Lost')??options.find(({next})=>next&&next.blocks.filter(b=>b.location==='board'||b.location==='buffer').length===before);
  assert.ok(candidate,'need an actual legal wrong choice');assert.equal((await command('select',{blockId:candidate.b.definition.id})).accepted,true);
 }
 await release();await wait(exists('Btn_revive_video'));const s=await snap();assert.equal(s.terminal.reason,'full-buffer-stable');return s;
}

try {
 await send('Runtime.discardConsoleEntries');await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:508,height:900,deviceScaleFactor:1,mobile:false});await send('Page.bringToFront');
 console.log('Loading arena lobby');await open();console.log('Entering arena');await button('Hit_start_button');await wait('typeof __R0__!=="undefined"&&__R0__.getSnapshot().mode==="arena"');await playable();
 console.log('Preparing formal clearing route');const route=await prepareRoute();console.log('Selecting formal moves to Tenpai');await hold();
 for(const id of route){const r=await command('select',{blockId:id});assert.equal(r.accepted,true);if(r.snapshot.phase==='Tenpai')break;}
 assert.equal((await snap()).phase,'Tenpai');await release();
 await wait(bootstrap+'.gameRoot.boardView.lastSnapshot.phase==="Tenpai"');await wait(bootstrap+'.gameRoot.settlements.length===0');await playable();
 const inspect=()=>get(`(()=>{const b=${bootstrap}.gameRoot.boardView,m=b.resources.artwork,s=${bootstrap}.session.getSnapshot();return{hint:b.hintIds,age:b.hintAge,alpha:m.hintMaterial.getProperty('mainColor').a,available:s.board.filter(e=>e.selectable&&!e.concealed&&e.highlight==='winning-pair').map(e=>e.definition.id),visible:Array.from(b.views).filter(([id,v])=>v.cards?.some(c=>c.edgeNode.activeInHierarchy)).map(([id])=>id),passes:m.hintMaterial.passes.map(p=>({depth:p.depthStencilState.depthTest,write:p.depthStencilState.depthWrite,blend:p.blendState.targets[0].blend}))};})()`);
 let visual=await inspect();assert.ok(visual.available.length>1,'formal Tenpai must expose several pairs');assert.ok(visual.hint.length>=1&&visual.hint.length<=2);assert.deepEqual(visual.visible,visual.hint);
 assert.equal(visual.passes[0].depth,true);assert.equal(visual.passes[0].write,false);assert.equal(visual.passes[0].blend,true);
 const meshes=await get(`(()=>{const b=${bootstrap}.gameRoot.boardView;return b.hintIds.flatMap(id=>b.views.get(id).cards.map(c=>{const p=c.edge.mesh.readAttribute(0,'a_position'),ix=c.edge.mesh.readIndices(0);return{triangles:ix.length/3,frontOnly:Array.from(ix).every(i=>p[i*3+1]>.01199),scale:{x:c.edgeNode.scale.x,y:c.edgeNode.scale.y,z:c.edgeNode.scale.z},offset:c.edgeNode.position.y};}));})()`);
 assert.ok(meshes.every(m=>m.frontOnly));assert.ok(meshes.every(m=>m.scale.x===1&&m.scale.y===1&&m.scale.z===1));
 report.push({case:'formal-180-tenpai-only-one-pair-depth-tested-transparent-front-surface',visual,meshes});
 const samples=[];for(let i=0;i<65;i++){samples.push(await inspect());if(samples.some(s=>s.alpha>=65)&&samples.some(s=>s.age%2.6>1.9&&s.alpha===0))break;await sleep(90);}
 assert.ok(samples.some(s=>s.alpha>=65));assert.ok(samples.some(s=>s.age%2.6>1.9&&s.alpha===0));assert.ok(samples.every(s=>s.alpha<=71));assert.ok(samples.every(s=>s.hint.join()===visual.hint.join()));
 report.push({case:'live-breathes-to-28-percent-then-dark-interval-stable-pair',samples:samples.map(s=>({age:s.age,alpha:s.alpha}))});
 // 真实暂停冻结，截图分别固定在峰值/间隔；采样调用只推进表现，不写局状态。
 await hold();const paused=await inspect();await sleep(350);assert.equal((await inspect()).age,paused.age);
 await get(`(()=>{const b=${bootstrap}.gameRoot.boardView;b.hintAge=.85;b.updateHint(.05);})()`);await sleep(200);await image('hint-peak');
 await get(`(()=>{const b=${bootstrap}.gameRoot.boardView;b.hintAge=2;b.updateHint(0);})()`);await sleep(200);await image('hint-rest');
 report.push({case:'pause-freezes-pulse-and-peak-rest-captured'});
 const other=visual.available.find(id=>!visual.hint.includes(id));assert.ok(other);
 const r=await command('select',{blockId:other});assert.equal(r.accepted,true,'unhinted legal winning pair stays selectable');await release();
 await wait(bootstrap+'.gameRoot.boardView.hintIds.length===0');await image('after-unhinted-pair');
 report.push({case:'unhinted-pair-accepted-and-hints-clear-after-hu',accepted:other,phase:(await snap()).phase});
 fs.writeFileSync(path.join(dir,'web-result.json'),JSON.stringify({report,errors,warnings},null,2));assert.equal(errors.length,0);console.log(JSON.stringify({passed:report.length,errors:errors.length,warnings:warnings.length}));
} finally {fs.writeFileSync(path.join(dir,'web-last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();clearInterval(keepAlive);}
