/** 擂台真实鼠标回归；9338专用Chrome、8878本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/arena-ui02');fs.mkdirSync(dir,{recursive:true});
const pages=await(await fetch('http://127.0.0.1:9338/json/list')).json(),ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let id=0;const requests=new Map(),errors=[],warnings=[],report=[];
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
 await send('Page.navigate',{url:'http://127.0.0.1:8878/?r01diag=1&arenaTest=1'+(mode?'&reviveTest='+mode:'')});await sleep(300);
 await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_arena')}`);
 await button('Btn_arena');await wait(exists('Hit_start_button'));await sleep(250);
}
async function pauseHome(){await button('PauseHit');await wait(exists('Btn_home'));await button('Btn_home');await wait(exists('Hit_start_button'));await sleep(250);}
async function fixture(energy,recoveryAt){
 const state=await account();state.balance.energy=energy;state.energyRecoveryAt=recoveryAt;state.activeArena=null;
 await get(`localStorage.setItem('majing.wallet.test-arena.v2',${JSON.stringify(JSON.stringify(state))})`);
}

const noDaily=async()=>assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>['Btn_daily','DailyHint'].includes(c.node.name)&&c.node.activeInHierarchy)"),false);
const stable=()=>wait(bootstrap+'.gameRoot?.boardView?.rigid?.running===false');
async function entry(){await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await stable();}
async function timedOut(){await get(`(()=>{const b=${bootstrap};return b.session.dispatch({kind:'advance-time',sessionId:b.session.getSnapshot().sessionId,elapsedMs:b.session.getSnapshot().roundSeconds*1000}).accepted;})()`);await wait(exists('Btn_restart'));}
async function formalWin(route){
 return await get(`(()=>{const b=${bootstrap};const release=b.pauses.hold('ui02-test');try{for(const id of ${JSON.stringify(route)}){if(b.session.getSnapshot().phase==='Won')break;const r=b.session.dispatch({kind:'select',sessionId:b.session.getSnapshot().sessionId,blockId:id});if(!r.accepted)throw Error(id+':'+r.reason);}const s=b.session.getSnapshot();if(s.phase!=='Won')throw Error('route did not win');b.gameRoot.presentResult(s);return s;}finally{release();}})()`);
}
try{
 // Runtime.enable会重放上一页面的历史控制台；先清空再采集本轮，不混入修复前警告。
 await send('Runtime.discardConsoleEntries');await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});await send('Page.bringToFront');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8878',storageTypes:'local_storage'});
 await send('Page.navigate',{url:'http://127.0.0.1:8878/?r01diag=1&arenaTest=1&reviveTest=ad-completed'});await sleep(300);
 await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_start')}`);await button('Btn_start');await stable();
 await formalWin(['B01','B02','B03','B04','B05','B06','B07','B08','B09','B10']);await wait(exists('Btn_next'));await noDaily();await sleep(350);await image('normal-success');report.push({case:'normal-success-no-daily-real-session-win'});
 await button('Btn_next');await wait('__R0__.getSnapshot().levelNumber===2');await stable();assert.equal((await snap()).roundSeconds,360);
 await timedOut();await noDaily();assert.equal((await labels()).find(l=>l.name==='Title').text,'挑战失败');await image('normal-failure');
 await button('Btn_home');await wait(exists('Btn_arena'));report.push({case:'normal-failure-no-daily-home-and-next-level'});
 await button('Btn_arena');await wait(exists('Hit_start_button'));const balance=(await account()).balance.energy;
 await button('Hit_help_button');await wait(exists('Btn_done'));let text=await labels();assert.equal(text.find(l=>l.name==='Title').text,'擂台赛规则');assert.match(text.find(l=>l.name==='Notes').text,/180.*10分钟/);assert.match(text.find(l=>l.name==='Notes').text,/15分钟/);assert.equal((await account()).balance.energy,balance);await image('arena-rules');
 await button('Btn_close');await wait(exists('Hit_start_button'));report.push({case:'arena-lobby-rules-modal-no-charge'});
 await fixture(0,(await get('Date.now()'))+900000);await open();await button('Hit_start_button');await wait(exists('Btn_done'));assert.equal((await labels()).find(l=>l.name==='Title').text,'体力不足');assert.equal((await account()).balance.energy,0);await image('arena-energy-empty');
 await button('Btn_done');await sleep(300);assert.equal((await account()).balance.energy,0);const pausedAt=await get(bootstrap+'.functionalPages.account.secondsToEnergy('+bootstrap+'.functionalPages.adStartedAt)');await sleep(500);assert.equal(await get(bootstrap+'.functionalPages.account.secondsToEnergy('+bootstrap+'.functionalPages.adStartedAt)'),pausedAt);
 await wait(bootstrap+'.functionalPages.account.balance.energy===1');assert.match((await labels()).find(l=>l.name==='ArenaEnergyFeedback').text,/增加1点/);await image('arena-energy-refilled');await button('Btn_close');await entry();assert.equal((await account()).balance.energy,0);report.push({case:'zero-energy-modal-video-one-paused-last-point-entry'});
 await button('HelpHit');await wait(exists('Btn_done'));assert.equal((await labels()).find(l=>l.name==='Title').text,'擂台赛规则');const before=(await snap()).remainingSeconds;await sleep(1100);assert.equal((await snap()).remainingSeconds,before);await button('Btn_done');await pauseHome();assert.equal((await account()).balance.energy,0);report.push({case:'arena-in-game-rules-pause-and-no-refund'});
 await fixture(2,(await get('Date.now()'))+900000);await open();await entry();const round=(await snap()).roundId;
 await get(`(()=>{globalThis.__ui02Proof=null;${bootstrap}.session.subscribe(r=>{const e=r.events.find(e=>e.kind==='tool-used'&&e.payload.tool==='shuffle');if(e)globalThis.__ui02Proof=e.payload.clearingRoute;});})()`);
 await wait(bootstrap+".gameRoot.canUseTool('shuffle')");await button('shuffle');await wait('Array.isArray(globalThis.__ui02Proof)');await stable();
 const actual=await formalWin(await get('globalThis.__ui02Proof'));await wait(exists('Hit_retry_button'));await wait(bootstrap+'.functionalPages.account.snapshot.arenaWins===1');await sleep(700);
 text=await labels();assert.equal(text.find(l=>l.name==='eliminate_label_caption').text,'本局用时');assert.equal(text.find(l=>l.name==='combo_label_caption').text,'选牌次数');assert.equal(text.find(l=>l.name==='combo_value').text,actual.moveCount+'次');assert.equal(text.find(l=>l.name==='total_value').text,'--');
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>c.node.name==='total_cloud'&&c.node.activeInHierarchy)"),false);
 await sleep(4000);await image('arena-real-victory');
 await get(bootstrap+'.functionalPages.recordArenaWin('+JSON.stringify(actual)+')');await sleep(150);assert.equal((await account()).arenaWins,1);report.push({case:'arena-real-180-win-result-stats-and-win-once',roundId:round,moves:actual.moveCount,elapsed:actual.roundSeconds-actual.remainingSeconds});
 await button('Hit_home_button');await wait(exists('Hit_start_button'));assert.equal((await labels()).find(l=>l.name==='progress_text').text,'1/10');assert.equal((await account()).balance.energy,1);
 await get(bootstrap+'.functionalPages.arena.show("victory")');await wait(exists('Hit_retry_button'));await button('Hit_retry_button');await wait(`__R0__.getSnapshot().mode==='arena'&&__R0__.getSnapshot().roundId!==${JSON.stringify(round)}`);await stable();assert.equal((await account()).balance.energy,0);assert.equal((await account()).arenaWins,1);report.push({case:'victory-return-progress-retry-new-round-one-cost'});
 await timedOut();await noDaily();assert.equal((await labels()).find(l=>l.name==='Title').text,'擂台失败');await button('Btn_restart');await wait(exists('Btn_done'));assert.equal((await labels()).find(l=>l.name==='Title').text,'体力不足');assert.equal((await account()).arenaWins,1);await button('Btn_close');await button('Hit_home_button');await wait(exists('Btn_start'));report.push({case:'arena-timeout-retry-empty-modal-home-no-fake-win'});
 assert.deepEqual(errors,[]);assert.ok(!warnings.some(w=>JSON.stringify(w).includes("Can't add renderable")));fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({cases:report.length,errors:errors.length,warnings:warnings.length,report}));
}finally{fs.writeFileSync(path.join(dir,'last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();}
