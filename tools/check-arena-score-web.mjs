/** 擂台真实鼠标回归；9338专用Chrome、8879本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/arena-score');fs.mkdirSync(dir,{recursive:true});
const pages=await(await fetch('http://127.0.0.1:9338/json/list')).json(),ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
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
 await send('Page.navigate',{url:'http://127.0.0.1:8879/?r01diag=1&arenaTest=1'+(mode?'&reviveTest='+mode:'')});await sleep(300);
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
try{
 await send('Runtime.discardConsoleEntries');await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});await send('Page.bringToFront');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8879',storageTypes:'local_storage'});await open();assert.equal((await labels()).find(l=>l.name==='total_points').text,'0');await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await stable();
 assert.equal((await snap()).arenaScore.totalPoints,0);assert.equal((await labels()).find(l=>l.name==='Star_Value').text,'0');report.push({case:'initial-zero-score'});
 const route=await prepareRoute();await hold();
 for(const id of route){assert.equal((await command('select',{blockId:id})).accepted,true);if((await snap()).arenaScore.comboCount>=10)break;}
 let s=await snap();assert.ok(s.arenaScore.comboCount>=10);assert.ok(s.arenaScore.comboPoints>=1);assert.equal((await labels()).find(l=>l.name==='ArenaComboLabel').text,s.arenaScore.comboCount+' 连击');
 assert.equal((await labels()).find(l=>l.name==='ArenaScoreValue').text,String(s.arenaScore.totalPoints));await image('combo-full');
 await command('advance-time',{elapsedMs:4000});assert.equal((await snap()).arenaScore.comboRemainingMs,4000);await image('combo-half');await release();report.push({case:'ten-chain-score-and-half-bar',score:s.arenaScore});
 await button('PauseHit');await wait(exists('Btn_resume'));const paused=(await snap()).arenaScore.comboRemainingMs;await sleep(600);assert.equal((await snap()).arenaScore.comboRemainingMs,paused);await button('Btn_resume');
 await button('Btn_unlock_slot7');await wait(bootstrap+'.pauses.isPaused');const ad=(await snap()).arenaScore.comboRemainingMs;await sleep(600);assert.equal((await snap()).arenaScore.comboRemainingMs,ad);await wait('__R0__.getSnapshot().bufferCapacity===7');report.push({case:'pause-and-ad-freeze-combo'});
 const first=await forceFull();assert.equal(first.arenaScore.comboCount,0);await image('full-revive-prompt');
 await button('Btn_revive_video');await wait('__R0__.getSnapshot().terminal===null');const returnPhysics=await playable();assert.equal((await snap()).arenaScore.totalPoints,first.arenaScore.totalPoints);assert.equal((await snap()).arenaScore.comboCount,0);report.push({case:'full-ad-revive-keeps-points-resets-chain',returnPhysics});
 const ended=await forceFull();await button('Btn_home');await wait(exists('Hit_retry_button'));await wait(bootstrap+'.functionalPages.account.snapshot.arenaWins===1');await sleep(4500);
 s=await snap();assert.equal(s.phase,'Lost');assert.equal(s.arenaOutcome.outcome,'won');assert.ok(s.board.length>0);assert.equal((await account()).arenaPoints,s.arenaScore.totalPoints);assert.equal((await labels()).find(l=>l.name==='eliminate_value').text,s.arenaScore.basePoints+'分');assert.equal((await labels()).find(l=>l.name==='combo_value').text,s.arenaScore.comboPoints+'分');
 await wait(`cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>c.node.name==='LiveGold_0'&&c.node.activeInHierarchy)`);await image('host-victory-score');report.push({case:'decline-first-host-victory-score-once',score:s.arenaScore,boardTiles:s.board.reduce((n,b)=>n+b.definition.cards.length,0)});
 const points=(await account()).arenaPoints,energy=(await account()).balance.energy,round=s.roundId;
 await button('Hit_home_button');await wait(exists('Hit_start_button'));assert.equal((await labels()).find(l=>l.name==='total_points').text,String(points));assert.equal((await labels()).find(l=>l.name==='progress_text').text,'1/10');
 await button('Hit_start_button');await wait(`__R0__.getSnapshot().roundId!==${JSON.stringify(round)}`);await stable();assert.equal((await snap()).arenaScore.totalPoints,0);assert.equal((await account()).balance.energy,energy-1);assert.equal((await account()).arenaPoints,points);report.push({case:'lobby-total-retry-reset-score-and-one-energy'});

 const timeRoute=await prepareRoute();await hold();for(const id of timeRoute.slice(0,2))assert.equal((await command('select',{blockId:id})).accepted,true);
 await command('advance-time',{elapsedMs:600000});await release();await wait(exists('Btn_revive_video'));let expired=await snap();assert.equal(expired.arenaOutcome,null);assert.match((await labels()).find(l=>l.name==='Encouragement').text,/时间已到/);await image('timeout-revive-prompt');
 const timePoints=expired.arenaScore.totalPoints;await button('Btn_revive_video');await wait('__R0__.getSnapshot().terminal===null');await playable();
 assert.ok((await snap()).remainingSeconds<=120&&(await snap()).remainingSeconds>=119);assert.equal((await snap()).elapsedSeconds,600);assert.equal((await snap()).arenaScore.totalPoints,timePoints);report.push({case:'timeout-ad-revive-candidate-120-keeps-points'});
 await command('advance-time',{elapsedMs:120000});await wait(exists('Btn_revive_video'));assert.equal((await snap()).elapsedSeconds,720);await button('Btn_home');await wait(exists('Hit_retry_button'));await wait(bootstrap+'.functionalPages.account.snapshot.arenaWins===2');
 assert.equal((await snap()).phase,'Lost');assert.equal((await snap()).arenaOutcome.reason,'time-expired');assert.equal((await account()).arenaPoints,points+timePoints);report.push({case:'timeout-decline-after-revive-host-victory-once'});
 // 隔离测试钱包夹具：验证1星+1体力资源路径，不伪造对局积分。
 const wallet=await account();wallet.balance={stars:1,energy:2};wallet.energyRecoveryAt=(await get('Date.now()'))+900000;wallet.activeArena=null;
 await get(`localStorage.setItem('majing.wallet.test-arena.v2',${JSON.stringify(JSON.stringify(wallet))})`);await open();await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await stable();await command('advance-time',{elapsedMs:600000});await wait(exists('Btn_revive_video'));
 assert.equal((await account()).balance.stars,1);assert.equal((await account()).balance.energy,1);await button('Btn_revive_video');await wait('__R0__.getSnapshot().terminal===null');assert.deepEqual((await account()).balance,{stars:0,energy:0});assert.ok((await snap()).remainingSeconds>=119);await image('timeout-resource-revived');
 await command('advance-time',{elapsedMs:120000});await wait(exists('Btn_revive_video'));await button('Btn_home');await wait(exists('Hit_retry_button'));await wait(bootstrap+'.functionalPages.account.snapshot.arenaWins===3');report.push({case:'timeout-resource-revive-cost-one-plus-one'});
 for(const mode of ['ad-canceled','ad-failed','']){
  await fixture(2,(await get('Date.now()'))+900000);await open(mode);await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await stable();await command('advance-time',{elapsedMs:600000});await wait(exists('Btn_revive_video'));
  const initial=await snap(),saved=(await account()).balance;await button('Btn_revive_video');await sleep(mode?2600:300);assert.deepEqual(await snap(),initial);assert.deepEqual((await account()).balance,saved);assert.equal((await snap()).arenaOutcome,null);await button('Btn_home');await wait(exists('Hit_retry_button'));report.push({case:'timeout-'+(mode||'placeholder')+'-no-revive-no-charge'});
 }
 await fixture(2,(await get('Date.now()'))+900000);await open();await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await stable();
 const clearRoute=await prepareRoute(),beforeClear=await account();await hold();
 for(const id of clearRoute){if((await snap()).phase==='Won')break;assert.equal((await command('select',{blockId:id})).accepted,true);}
 assert.equal((await snap()).phase,'Won');await release();
 await wait(exists('Hit_retry_button'));await wait(bootstrap+'.session.getSnapshot().arenaOutcome?.reason==="cleared"');
 assert.equal((await account()).arenaWins,beforeClear.arenaWins+1);assert.equal((await account()).arenaPoints,beforeClear.arenaPoints+(await snap()).arenaScore.totalPoints);await image('cleared-victory');report.push({case:'actual-180-cleared-automatic-victory-after-effects',score:(await snap()).arenaScore});
 // 同包普通关回归：真实教学路线正常胜利，下一关超时仍是普通失败且不开放超时复活。
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8879',storageTypes:'local_storage'});
 await send('Page.navigate',{url:'http://127.0.0.1:8879/?r01diag=1&arenaTest=1&reviveTest=ad-completed'});await sleep(300);
 await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_start')}`);await button('Btn_start');await stable();await hold();
 for(const id of ['B01','B02','B03','B04','B05','B06','B07','B08','B09','B10'])assert.equal((await command('select',{blockId:id})).accepted,true);
 await release();await wait(exists('Btn_next'));assert.equal((await snap()).arenaScore,null);assert.equal((await snap()).arenaOutcome,null);
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>['Btn_daily','DailyHint'].includes(c.node.name)&&c.node.activeInHierarchy)"),false);
 await image('normal-success');await button('Btn_next');await wait('__R0__.getSnapshot().levelNumber===2');await stable();assert.equal((await command('advance-time',{elapsedMs:(await snap()).roundSeconds*1000})).accepted,true);await wait(exists('Btn_restart'));
 assert.equal((await labels()).find(l=>l.name==='Title').text,'挑战失败');assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Button).find(b=>b.node.name==='Btn_revive_video'&&b.node.activeInHierarchy).interactable"),false);assert.equal((await snap()).arenaOutcome,null);await image('normal-timeout');report.push({case:'normal-tutorial-success-next-timeout-stays-failure-no-daily-no-arena-score'});
 assert.deepEqual(errors,[]);assert.ok(!warnings.some(w=>JSON.stringify(w).includes("Can't add renderable")));fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({cases:report.length,errors:errors.length,warnings:warnings.length,report}));
}finally{fs.writeFileSync(path.join(dir,'web-last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();clearInterval(keepAlive);}
