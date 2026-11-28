/** 擂台真实鼠标回归；9338专用Chrome、8878本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/arena-play');fs.mkdirSync(dir,{recursive:true});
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
try{
 await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});
 await send('Page.bringToFront');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8878',storageTypes:'local_storage'});
 await open();assert.equal((await account()).balance.energy,5);await image('lobby-full');
 assert.equal((await labels()).find(l=>l.name==='total_points').text,'--');
 await button('Hit_energy_plus');await sleep(300);assert.equal((await account()).balance.energy,5);report.push({case:'lobby-real-data-full-cap'});
 await button('Hit_help_button');await wait(exists('Btn_done'));assert.match((await labels()).find(l=>l.name==='Notes').text,/180.*10/);await button('Btn_close');
 await button('Hit_ranking_entry');await wait(exists('Hit_close'));assert.ok(!(await labels()).some(l=>/55706|55083|50489/.test(l.text)));await image('ranking-pending');
 await button('Hit_close');await wait(exists('Hit_start_button'));report.push({case:'rules-and-ranking-no-fake-scores'});
 await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');
 let s=await snap();assert.equal(s.audit.totalTileCount,180);assert.equal(s.roundSeconds,600);assert.equal(s.bufferCapacity,6);
 assert.equal((await account()).balance.energy,4);assert.equal((await account()).activeArena.status,'playing');
 await wait(bootstrap+'.gameRoot.boardView.rigid.running===false');await sleep(300);await image('arena-180');
 const first=await snap();assert.equal(await get(bootstrap+'.levelNumber'),1);report.push({case:'arena-first-180-600-cost-one',roundId:first.roundId,seed:first.generation.seed,remaining:first.remainingSeconds});
 await pauseHome();assert.equal((await account()).balance.energy,4);assert.equal((await account()).activeArena,null);
 assert.match((await labels()).find(l=>l.name==='energy_value').text,/\d\d:\d\d/);await image('lobby-recovery');report.push({case:'exit-no-refund-countdown'});
 await button('Hit_energy_plus');await wait(bootstrap+'.functionalPages.account.balance.energy===5');assert.equal((await account()).energyRecoveryAt,null);report.push({case:'ad-adds-exactly-one-cap-five'});
 await button('Hit_start_button');await wait(`__R0__.getSnapshot().roundId!==${JSON.stringify(first.roundId)}&&__R0__.getSnapshot().mode==='arena'`);
 s=await snap();assert.notEqual(s.generation.seed,first.generation.seed);assert.equal((await account()).balance.energy,4);await pauseHome();assert.equal((await account()).balance.energy,4);report.push({case:'fresh-seed-immediate-exit-no-refund'});
 await button('Hit_home_button');await wait(exists('Btn_start'));await button('Btn_start');await wait('__R0__.getSnapshot().mode==="normal"');
 s=await snap();assert.equal(s.levelNumber,1);assert.equal(s.audit.totalTileCount,14);assert.equal(s.roundSeconds,360);assert.equal((await account()).balance.energy,4);report.push({case:'normal-progress-and-six-minutes-preserved'});
 for(const mode of ['ad-canceled','ad-failed','']){
  await open(mode);const before=(await account()).balance.energy;await button('Hit_energy_plus');await sleep(2600);
  assert.equal((await account()).balance.energy,before);report.push({case:mode||'placeholder-no-ad-energy'});
 }
 const currentTime=await get('Date.now()');await fixture(3,currentTime-1000);await open();assert.equal((await account()).balance.energy,4);await image('offline-recovery');report.push({case:'offline-recovery-fixture'});
 await fixture(0,(await get('Date.now()'))+900000);await open();const attempts=(await account()).arenaStarts;await button('Hit_start_button');await sleep(500);
 assert.equal((await account()).arenaStarts,attempts);assert.equal((await account()).balance.energy,0);assert.ok(await get(exists('Hit_start_button')));await image('energy-empty');await wait(exists('Btn_done'));await button('Btn_close');
 await button('Hit_energy_plus');await wait(bootstrap+'.functionalPages.account.balance.energy===1');await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');assert.equal((await account()).balance.energy,0);
 await open();assert.equal((await account()).balance.energy,0);assert.equal((await account()).activeArena,null);report.push({case:'zero-energy-block-last-point-allowed-reload-no-refund'});
 // 仅切换真实界面作导航夹具，不伪造GameSession胜利或成绩。
 await get(bootstrap+'.functionalPages.arena.show("victory")');await wait(exists('Hit_retry_button'));
 assert.equal((await labels()).find(l=>l.name==='eliminate_value').text,'--');await image('victory-ui-fixture');
 await button('Hit_home_button');await wait(exists('Hit_start_button'));
 await get(bootstrap+'.functionalPages.arena.show("victory")');await wait(exists('Hit_retry_button'));
 await button('Hit_retry_button');await wait(exists('Btn_done'));assert.equal((await account()).balance.energy,0);await button('Btn_close');await wait(exists('Hit_start_button'));
 report.push({case:'victory-navigation-ui-fixture-no-score-no-fake-win'});
 await fixture(2,(await get('Date.now()'))+900000);await open();await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');
 await wait(bootstrap+'.gameRoot.boardView.rigid.running===false');
 // 正式会话命令推进时钟，不冒称实际等待了十分钟。
 await get(`(()=>{const b=${bootstrap};return b.session.dispatch({kind:'advance-time',sessionId:b.session.getSnapshot().sessionId,elapsedMs:600000}).accepted;})()`);
 await wait(exists('Btn_restart'));assert.equal((await snap()).terminal.reason,'time-expired');
 assert.ok(!await get("cc.director.getScene().getComponentsInChildren(cc.Button).some(b=>b.node.name==='Btn_revive_video'&&b.node.activeInHierarchy&&b.interactable)"));await image('arena-timeout');
 await button('Btn_home');await wait(exists('Hit_start_button'));assert.equal((await account()).balance.energy,1);assert.equal((await account()).arenaWins,0);
 report.push({case:'arena-timeout-clock-command-no-revive-no-win'});
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({webCases:report.length,cases:report.map(r=>r.case),errors,warnings:warnings.length}));
}finally{fs.writeFileSync(path.join(dir,'last-run-diagnostics.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();}
