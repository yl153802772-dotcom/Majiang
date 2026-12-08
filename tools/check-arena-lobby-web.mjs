/** 擂台真实鼠标回归；9339专用Chrome、8880本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/arena-lobby04');fs.mkdirSync(dir,{recursive:true});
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
const lobby=bootstrap+'.functionalPages.arena.view';
async function stateFixture(wins,points=1250,energy=6){
 const state=await account();state.arenaStarts=Math.max(wins,state.arenaStarts);state.arenaWins=wins;state.arenaPoints=points;state.balance.energy=energy;state.energyRecoveryAt=energy<6?(await get('Date.now()'))+360000:null;state.activeArena=null;
 await get(`localStorage.setItem('majing.wallet.test-arena.v2',${JSON.stringify(JSON.stringify(state))})`);await open();
}
const progress=()=>get(`(()=>{const p=${lobby};const fill=p.node.getChildByPath('Content/progress_fill').getComponents(cc.Component).find(c=>'fillRange'in c);return{text:p.node.getChildByPath('Content/progress_text').getComponents(cc.Component).find(c=>'string'in c).string,fill:fill.fillRange};})()`);
async function inkCenters(){return get(`(()=>{const p=${lobby},result=[];for(const [label,box]of p.textBoxes){if(!label.font)continue;const data=label.renderData?.data;if(!data?.length)continue;const xs=data.map(v=>v.x),ys=data.map(v=>v.y),x=(Math.min(...xs)+Math.max(...xs))/2+label.node.position.x,y=(Math.min(...ys)+Math.max(...ys))/2+label.node.position.y;result.push({name:label.node.name,text:label.string,dx:x-box.position.x,dy:y-box.position.y});}return result;})()`);}
try{
 await send('Runtime.discardConsoleEntries');await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});await send('Page.bringToFront');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8880',storageTypes:'local_storage'});await open();await sleep(300);
 assert.deepEqual(await progress(),{text:'0/10',fill:0});const avatarIds=await get(`(()=>{const p=${lobby};return[1,2,3].map(i=>{const n=p.node.getChildByPath('Content/avatar_'+i+'/AvatarImage');return{active:n.activeInHierarchy,uuid:n.getComponents(cc.Component).find(c=>c.spriteFrame).spriteFrame._uuid};});})()`);assert.ok(avatarIds.every(a=>a.active));assert.equal(new Set(avatarIds.map(a=>a.uuid)).size,3);
 const initialInk=await inkCenters();await image('lobby-zero');report.push({case:'zero-wins-empty-track-three-design-avatars',avatarIds,ink:initialInk});
 await stateFixture(3,1250);await sleep(300);assert.deepEqual(await progress(),{text:'3/10',fill:.3});await image('lobby-three');const center=await inkCenters();fs.writeFileSync(path.join(dir,'ink-centers.json'),JSON.stringify(center,null,2));
 assert.ok(center.length>=10);assert.ok(center.every(c=>Math.abs(c.dx)<1.5&&Math.abs(c.dy)<1.5),JSON.stringify(center));report.push({case:'three-wins-real-ratio-bitmap-ink-centered',ink:center});
 // 完整流：真实开始→虚拟超时→不用了→首摆结算→首页，胜场从夹具3只增至4。
 await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await playable();await command('advance-time',{elapsedMs:600000});await wait(exists('Btn_home'));await button('Btn_home');await wait(exists('Hit_retry_button'));await wait(bootstrap+'.functionalPages.account.snapshot.arenaWins===4');
 await button('Hit_home_button');await wait(exists('Hit_start_button'));assert.deepEqual(await progress(),{text:'4/10',fill:.4});await image('lobby-earned-four');
 await get(bootstrap+'.functionalPages.recordArenaWin('+JSON.stringify(await snap())+')');await sleep(100);assert.equal((await account()).arenaWins,4);await open();assert.deepEqual(await progress(),{text:'4/10',fill:.4});report.push({case:'actual-settlement-increments-once-progress-persists-reload'});
 await stateFixture(10,99999);assert.deepEqual(await progress(),{text:'10/10',fill:1});assert.equal((await labels()).find(l=>l.name==='unlock_target').text,'称号功能待开放');await image('lobby-ten');await stateFixture(12,99999);assert.deepEqual(await progress(),{text:'10/10',fill:1});report.push({case:'ten-wins-full-twelve-clamped-title-not-granted'});
 await stateFixture(0,0,3);await sleep(1100);const energy=await labels();assert.match(energy.find(l=>l.name==='energy_value').text,/^\d\d:\d\d$/);assert.equal(energy.find(l=>l.name==='energy_heart_value').text,'3');await image('lobby-energy-countdown');assert.ok((await inkCenters()).every(c=>Math.abs(c.dx)<1.5&&Math.abs(c.dy)<1.5));
 await get(`${lobby}.setPodium([{rank:1,name:'测试玩家',score:123,avatar:${lobby}.node.getChildByPath('Content/avatar_2/AvatarImage').getComponents(cc.Component).find(c=>c.spriteFrame).spriteFrame}]);${lobby}.setPodium([])`);
 const restored=await get(`(()=>{const p=${lobby};return[1,2,3].map(i=>p.node.getChildByPath('Content/avatar_'+i+'/AvatarImage').getComponents(cc.Component).find(c=>c.spriteFrame).spriteFrame._uuid);})()`);assert.deepEqual(restored,avatarIds.map(a=>a.uuid));report.push({case:'energy-countdown-heart-cost-centered-default-avatars-restore'});
 assert.deepEqual(errors,[]);assert.ok(warnings.every(w=>JSON.stringify(w).includes('Unexpected screen orientation: 13')));fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({cases:report.length,errors:errors.length,warnings:warnings.length}));
}finally{fs.writeFileSync(path.join(dir,'web-last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();clearInterval(keepAlive);}
