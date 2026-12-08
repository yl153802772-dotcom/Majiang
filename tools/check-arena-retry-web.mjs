/** 擂台真实鼠标回归；9339专用Chrome、8880本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/arena-retry06');fs.mkdirSync(dir,{recursive:true});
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
const text=(values,name)=>values.find(v=>v.name===name)?.text;
async function wallet(stars,energy){const state=await account();state.balance={stars,energy};state.energyRecoveryAt=energy<6?(await get('Date.now()'))+360000:null;state.activeArena=null;await get(`localStorage.setItem('majing.wallet.test-arena.v2',${JSON.stringify(JSON.stringify(state))})`);}
async function enter(){await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await playable();}
async function timeoutWin(){await command('advance-time',{elapsedMs:600000});await wait(exists('Btn_revive_video'));await button('Btn_home');await wait(exists('Hit_retry_button'));}
async function expectCosts(){const t=await labels();assert.equal(text(t,'RevivalStarsValue'),'-1');assert.equal(text(t,'RevivalEnergyValue'),'-1');}
try{
 await send('Runtime.discardConsoleEntries');await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});await send('Page.bringToFront');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8880',storageTypes:'local_storage'});await open();await wallet(8,5);await open();await enter();const route=await prepareRoute();await hold();
 for(const id of route){assert.equal((await command('select',{blockId:id})).accepted,true);if((await snap()).arenaScore.comboCount>=10)break;}
 const earned=(await snap()).arenaScore;assert.ok(earned.comboPoints>0);await command('advance-time',{elapsedMs:8000});assert.equal((await snap()).arenaScore.comboCount,0);assert.equal((await snap()).arenaScore.comboPoints,earned.comboPoints);await release();
 const full=await forceFull();await expectCosts();await image('continue-consumption');await button('Btn_home');await wait(exists('Hit_retry_button'));await sleep(700);
 const final=(await snap()).arenaScore;assert.equal(text(await labels(),'eliminate_value'),final.basePoints+'分');assert.equal(text(await labels(),'combo_value'),final.comboPoints+'分');assert.equal(text(await labels(),'total_value'),String(final.basePoints+final.comboPoints));assert.ok(final.comboPoints>0);await image('separate-base-combo');report.push({case:'chain-expiry-preserves-bonus-separate-settlement-and-cost-icons',score:final});
 const prior=await account(),round=(await snap()).roundId;await button('Hit_retry_button');await wait(exists('Btn_revive_video'));assert.equal(text(await labels(),'Title'),'再战一局？');assert.deepEqual((await account()).balance,prior.balance);await expectCosts();await image('retry-cost-confirm');
 await button('Btn_home');await wait(exists('Hit_retry_button'));assert.equal((await snap()).roundId,round);assert.deepEqual((await account()).balance,prior.balance);report.push({case:'retry-opens-confirm-cancel-no-charge-no-new-round'});
 await button('Hit_retry_button');await wait(exists('Btn_revive_video'));await button('Btn_revive_video');await wait(`__R0__.getSnapshot().roundId!==${JSON.stringify(round)}`);await playable();
 assert.deepEqual((await account()).balance,{stars:prior.balance.stars-1,energy:prior.balance.energy-1});assert.equal((await account()).arenaStarts,prior.arenaStarts+1);assert.equal((await snap()).arenaScore.totalPoints,0);report.push({case:'resource-retry-one-plus-one-no-double-entry-energy'});
 await timeoutWin();const view=bootstrap+'.functionalPages.arena.view';await button('Hit_create_button');await wait(exists('Hit_cancel'));await sleep(300);const names={magnet:'磁铁',remove:'移出',shuffle:'洗牌',flip:'翻面'};
 const chosen=await get(bootstrap+'.functionalPages.arenaResult.rewardTool');assert.equal(text(await labels(),'RewardToolName'),names[chosen]+'×1');
 assert.equal(await get(`${view}.node.getChildByPath('Content/magnet').activeInHierarchy`),true);assert.equal(await get(`${view}.node.getChildByPath('Content/RewardPool')?.activeInHierarchy??false`),false);await image('single-random-tool');
 const icon=await get(`${view}.node.getChildByPath('Content/magnet').getComponents(cc.Component).find(c=>c.spriteFrame).spriteFrame._uuid`);assert.equal(icon,await get(`${bootstrap}.functionalPages.arena.host.rewardIcon(${JSON.stringify(chosen)})._uuid`));
 await button('Hit_cancel');await wait(exists('Hit_retry_button'));await button('Hit_create_button');await wait(exists('Hit_cancel'));assert.equal(text(await labels(),'RewardToolName'),names[chosen]+'×1');report.push({case:'single-random-result-icon-name-stable-reopen',tool:chosen});
 // 分别缺星、缺体力：模拟完整视频免两项费用，新局不再收一次入场体力。
 for(const initial of [{stars:0,energy:2},{stars:2,energy:1}]){
  await wallet(initial.stars,initial.energy);await open();await enter();await timeoutWin();const balance=(await account()).balance,old=(await snap()).roundId;await button('Hit_retry_button');await wait(exists('Btn_revive_video'));await expectCosts();await button('Btn_revive_video');await wait(bootstrap+'.pauses.isPaused');await sleep(400);assert.equal((await snap()).roundId,old);assert.deepEqual((await account()).balance,balance);
  await wait(`__R0__.getSnapshot().roundId!==${JSON.stringify(old)}`);await playable();assert.deepEqual((await account()).balance,balance);assert.equal((await account()).activeArena.payment,'retry-ad');report.push({case:initial.stars===0?'missing-star-video-retry-free':'missing-energy-video-retry-free',balance});
 }
 for(const mode of ['ad-canceled','ad-failed','']){
  await wallet(0,2);await open(mode);await enter();await timeoutWin();const balance=(await account()).balance,old=(await snap()).roundId;await button('Hit_retry_button');await wait(exists('Btn_revive_video'));await button('Btn_revive_video');await sleep(mode?2400:250);assert.equal((await snap()).roundId,old);assert.deepEqual((await account()).balance,balance);assert.equal((await account()).activeArena,null);assert.equal(text(await labels(),'Title'),'再战一局？');await button('Btn_home');await wait(exists('Hit_retry_button'));report.push({case:'retry-'+(mode||'placeholder')+'-no-charge-stays-result'});
 }
 assert.deepEqual(errors,[]);assert.ok(warnings.every(w=>JSON.stringify(w).includes('Unexpected screen orientation: 13')));fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({cases:report.length,errors:errors.length,warnings:warnings.length}));
}finally{fs.writeFileSync(path.join(dir,'web-last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();clearInterval(keepAlive);}
