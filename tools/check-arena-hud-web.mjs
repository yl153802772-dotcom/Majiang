/** 擂台真实鼠标回归；9339专用Chrome、8880本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/arena-hud05');fs.mkdirSync(dir,{recursive:true});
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
const {arenaRewardTool,ARENA_REWARD_TOOLS}=require('../assets/Game/Domain/ArenaRewards.ts');
try{
 await send('Runtime.discardConsoleEntries');await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});await send('Page.bringToFront');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8880',storageTypes:'local_storage'});await open();
 let wallet=await account();wallet.balance.stars=9;wallet.balance.energy=5;wallet.energyRecoveryAt=null;wallet.activeArena=null;
 await get(`localStorage.setItem('majing.wallet.test-arena.v2',${JSON.stringify(JSON.stringify(wallet))})`);
 await send('Page.navigate',{url:'http://127.0.0.1:8880/?r01diag=1&arenaTest=1&reviveTest=ad-completed'});await sleep(300);await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_start')}`);await button('Btn_start');await playable();
 assert.equal(text(await labels(),'Star_Value'),'9');assert.equal(await get(bootstrap+'.skyView.arenaScorePlate.active'),false);await image('normal-wallet-star');report.push({case:'normal-star-remains-wallet-no-arena-score'});
 await button('PauseHit');await wait(exists('Btn_home'));await button('Btn_home');await wait(exists('Btn_arena'));await button('Btn_arena');await wait(exists('Hit_start_button'));await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await playable();
 const route=await prepareRoute();await hold();for(const id of route.slice(0,2))assert.equal((await command('select',{blockId:id})).accepted,true);
 let s=await snap();assert.ok(s.arenaScore.totalPoints>0);assert.equal(text(await labels(),'ArenaScoreValue'),String(s.arenaScore.totalPoints));assert.equal(text(await labels(),'Star_Value'),'9');await image('arena-score-distinct-from-stars');await release();report.push({case:'arena-live-score-separate-blue-white-plate-from-wallet',score:s.arenaScore.totalPoints});
 const before=await forceFull(),balance=(await account()).balance;const icons=await get(`(()=>{const p=${bootstrap}.functionalPages.modal.page;return ['Stars','Energy'].map(kind=>{const sprite=p.node.getChildByPath('Content/RevivalBalance/'+kind+'/Icon').getComponents(cc.Component).find(c=>c.spriteFrame);return {kind,uuid:sprite.spriteFrame._uuid};});})()`);
 assert.equal(icons[0].uuid,'7031127f-cf31-4ab4-8196-0757e0212c8c@f9941');assert.equal(icons[1].uuid,'7320cb99-9c8d-44e4-acc5-3d3447945da9@0188e');assert.equal(text(await labels(),'RevivalStarsValue'),String(balance.stars));assert.equal(text(await labels(),'RevivalEnergyValue'),balance.energy+'/5');await image('continue-icons-resource');
 await button('Btn_revive_video');await wait('__R0__.getSnapshot().terminal===null');assert.equal((await account()).balance.stars,balance.stars-1);assert.equal((await account()).balance.energy,balance.energy-1);assert.equal(text(await labels(),'Star_Value'),String(balance.stars-1));assert.equal((await snap()).arenaScore.totalPoints,before.arenaScore.totalPoints);report.push({case:'existing-star-heart-icons-resource-revive-hud-wallet-sync',icons});
 // 新的测试钱包场景覆盖视频路径，保留真实业务命令执行，不直接伪造胜负。
 wallet=await account();wallet.balance={stars:0,energy:2};wallet.energyRecoveryAt=(await get('Date.now()'))+900000;wallet.activeArena=null;
 await get(`localStorage.setItem('majing.wallet.test-arena.v2',${JSON.stringify(JSON.stringify(wallet))})`);await open();await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await playable();await command('advance-time',{elapsedMs:600000});await wait(exists('Btn_revive_video'));
 assert.equal(text(await labels(),'RevivalStarsValue'),'0');assert.equal(text(await labels(),'RevivalEnergyValue'),'1/5');await image('continue-icons-video');await button('Btn_revive_video');await wait('__R0__.getSnapshot().terminal===null');assert.deepEqual((await account()).balance,{stars:0,energy:1});report.push({case:'video-free-revive-icon-balances-no-charge'});
 await command('advance-time',{elapsedMs:120000});await wait(exists('Btn_home'));await button('Btn_home');await wait(exists('Hit_retry_button'));const chosen=arenaRewardTool((await snap()).generation.seed);await button('Hit_create_button');await wait(exists('Hit_cancel'));await sleep(400);
 assert.equal(text(await labels(),'RewardToolName'),'随机道具×1');assert.equal(text(await labels(),'reward_quantity'),'×1');await image('random-reward-offer');
 await button('Hit_cancel');await wait(exists('Hit_retry_button'));await button('Hit_create_button');await wait(exists('Hit_cancel'));assert.equal(text(await labels(),'RewardToolName'),'随机道具×1');report.push({case:'random-pool-display-reopen-does-not-draw-or-grant'});
 const view=bootstrap+'.functionalPages.arena.view';const samples=[];
 for(const tool of ARENA_REWARD_TOOLS){
  const actual=await get(`${view}.node.getChildByPath('Content/RewardPool/'+${JSON.stringify(tool)}).getComponents(cc.Component).find(c=>c.spriteFrame).spriteFrame._uuid`),expected=await get(`${bootstrap}.functionalPages.arena.host.rewardIcon(${JSON.stringify(tool)})._uuid`);assert.equal(actual,expected);samples.push(tool);
 }
 const distribution=Object.fromEntries(ARENA_REWARD_TOOLS.map(t=>[t,0]));for(let seed=0;seed<1024;seed++){const a=arenaRewardTool(seed);assert.equal(arenaRewardTool(seed),a);distribution[a]++;}assert.ok(Object.values(distribution).every(n=>n>150));assert.throws(()=>arenaRewardTool(NaN));report.push({case:'all-four-existing-tool-icons-match-random-pool',samples,distribution});
 assert.equal(Object.values((await account()).toolInventory).reduce((n,c)=>n+c,0),0);
 const event={settlementId:'test-defense-1',role:'first-host',outcome:'won',rewardSeed:(await snap()).generation.seed};
 assert.equal(await get(`${bootstrap}.functionalPages.recordArenaDefenseReward(${JSON.stringify(event)})`),false);event.role='defender';
 assert.equal(await get(`${bootstrap}.functionalPages.recordArenaDefenseReward(${JSON.stringify(event)})`),true);assert.equal(await get(`${bootstrap}.functionalPages.recordArenaDefenseReward(${JSON.stringify(event)})`),false);
 assert.equal((await account()).toolInventory[chosen],1);assert.equal(Object.values((await account()).toolInventory).reduce((n,c)=>n+c,0),1);
 await open();assert.equal((await account()).toolInventory[chosen],1);assert.equal(await get(`${bootstrap}.functionalPages.recordArenaDefenseReward(${JSON.stringify(event)})`),false);report.push({case:'simulated-defense-event-grants-once-persists-first-host-does-not-grant',tool:chosen});
 assert.deepEqual(errors,[]);assert.ok(warnings.every(w=>JSON.stringify(w).includes('Unexpected screen orientation: 13')));fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({cases:report.length,errors:errors.length,warnings:warnings.length}));
}finally{fs.writeFileSync(path.join(dir,'web-last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();clearInterval(keepAlive);}
