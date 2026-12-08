/** 擂台真实鼠标回归；9346专用Chrome、8897本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/resource-optimization-v1/flow');fs.mkdirSync(dir,{recursive:true});
const pages=await(await fetch('http://127.0.0.1:9346/json/list')).json(),ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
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
 await send('Page.navigate',{url:'http://127.0.0.1:8897/?r01diag=1&arenaTest=1'+(mode?'&reviveTest='+mode:'')});await sleep(300);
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
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8897',storageTypes:'local_storage'});await open();
 const start=Date.now();await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await stable();
 const motion=await get(bootstrap+'.gameRoot.boardView.rigid.stats');assert.ok(motion.peak<=24);assert.equal(motion.active,0);assert.equal(motion.pending,0);
 report.push({case:'180-native-physics-deal-peak-24-all-born',wallSeconds:(Date.now()-start)/1000,motion});await image('arena-deal');
 // 仅表现夹具：规则牌局不改。27牌型×单/联块×正常/倒扣/侧位标记，以正面姿态模拟被刚体碰翻后的情形。
 await hold();const faces=await get(`(()=>{const b=${bootstrap},board=b.gameRoot.boardView,first=Array.from(board.views.values())[0],models=first.models,View=first.constructor,entry=b.session.getSnapshot().board[0],fixture=[];for(const v of board.views.values())v.node.active=false;
 let index=0,renderers=0;for(const kind of ['single','identicalPair'])for(const concealed of [undefined,'back','edge'])for(const suit of ['wan','tong','tiao'])for(let rank=1;rank<=9;rank++){
 const id='Fixture'+index,card={suit,rank},definition={id,groupId:'Fixture',kind,cards:kind==='single'?[card]:[card,card]},view=new View(first.node.parent,models,true);view.bind(id,definition);
 const pose={x:65+(index%9)*65,y:230+Math.floor(index%81/9)*80,width:kind==='single'?42:25,depth:180,angle:0,tilt:0,rotation:[0,0,0,1]};
 view.render({...entry,definition,concealed,selectable:false,placement:{...entry.placement,pile:pose}},b.gameRoot.projector);view.setPose(pose,b.gameRoot.projector);fixture.push(view);
 for(const c of view.cards){const fs=[...(c.faceBody?[c.faceBody]:[]),...(c.faceBodies??[])];for(const f of fs){if(!f.enabled||!f.mesh||!f.getSharedMaterial(0))throw Error('missing rendered face '+id);renderers++;}}
 if(kind==='identicalPair')view.node.active=false;index++;
 }globalThis.__faceFixture=fixture;return{blocks:index,renderers,variants:models.variantMeshes.size};})()`);
 assert.deepEqual(faces,{blocks:162,renderers:243,variants:27});await sleep(150);await image('all-27-faces-concealed-flags-face-up');
 await get('globalThis.__faceFixture.forEach((v,i)=>v.node.active=i>=81)');await sleep(150);await image('all-27-joined-faces-concealed-flags-face-up');report.push({case:'27-faces-single-and-joined-all-conceal-flags-render',...faces});
 await get('globalThis.__faceFixture.forEach(v=>v.dispose());globalThis.__faceFixture=null');await release();
 await open();await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await stable();const route=await prepareRoute();await hold();
 for(const id of route.slice(0,2))assert.equal((await command('select',{blockId:id})).accepted,true);await release();
 const full=await forceFull();assert.equal((await snap()).arenaOutcome,null);assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>c.node.name==='Hero'&&c.node.activeInHierarchy)"),false);
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Button).some(c=>c.node.name==='Btn_restart'&&c.node.activeInHierarchy)"),false);
 const panel=await get(bootstrap+".functionalPages.modal.page.node.getChildByPath('Content/Panel').getComponents(cc.Component).find(c=>c.contentSize).contentSize.height");assert.equal(panel,420);await image('compact-continue');report.push({case:'full-first-compact-only-no-result-no-hero',panelHeight:panel});
 await button('Btn_revive_video');await wait('__R0__.getSnapshot().terminal===null');await playable();assert.equal((await snap()).arenaScore.totalPoints,full.arenaScore.totalPoints);report.push({case:'compact-continue-video-revive-keeps-round'});
 await forceFull();await button('Btn_home');await wait(exists('Hit_retry_button'));await sleep(500);assert.equal((await snap()).arenaOutcome.outcome,'won');assert.equal((await account()).arenaWins,1);await image('victory-after-decline');report.push({case:'decline-then-victory-once'});
 const resultScore=(await snap()).arenaScore.totalPoints;await button('Hit_create_button');await wait(exists('Hit_create_button')+'&&'+exists('Hit_cancel'));await sleep(1200);
 assert.equal((await labels()).find(l=>l.name==='round_value').text,String(resultScore));
 assert.equal((await labels()).find(l=>l.name==='host_score').text,resultScore+'分');assert.equal((await labels()).find(l=>l.name==='points_gain').text,'+'+resultScore);
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Label).find(l=>l.node.name==='host_score'&&l.node.activeInHierarchy).enabled"),false);await sleep(1300);
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Label).find(l=>l.node.name==='host_score'&&l.node.activeInHierarchy).enabled"),false);await image('create-current-score');report.push({case:'create-design-page-real-score-no-sample-no-double-gold'});
 await button('Hit_rules');await wait(exists('Btn_done'));assert.equal((await labels()).find(l=>l.name==='Title').text,'擂台赛规则');await button('Btn_close');await wait(exists('Hit_cancel'));
 await button('Hit_create_button');await wait("cc.director.getScene().getComponentsInChildren(cc.Label).some(l=>l.node.name==='ArenaNotice'&&l.node.activeInHierarchy&&l.string.includes('暂未发布'))");assert.equal((await account()).arenaWins,1);assert.equal((await account()).arenaPoints,resultScore);
 await button('Hit_cancel');await wait(exists('Hit_retry_button'));await button('Hit_create_button');await wait(exists('Hit_cancel'));await button('Hit_close');await wait(exists('Hit_retry_button'));report.push({case:'create-rules-cancel-close-return-no-reaward-no-fake-publish'});
 const energy=(await account()).balance.energy,round=(await snap()).roundId;await button('Hit_retry_button');await wait(`__R0__.getSnapshot().roundId!==${JSON.stringify(round)}||${exists('Btn_revive_video')}`);const retryAd=await get(exists('Btn_revive_video'));if(retryAd)await button('Btn_revive_video');await wait(`__R0__.getSnapshot().roundId!==${JSON.stringify(round)}`);await stable();assert.equal((await account()).balance.energy,retryAd?energy:energy-1);assert.equal((await snap()).arenaScore.totalPoints,0);assert.equal((await account()).arenaWins,1);report.push({case:'retry-direct-new-round-one-energy-no-intermediate-failure'});
 await command('advance-time',{elapsedMs:600000});await wait(exists('Btn_revive_video'));assert.equal((await snap()).arenaOutcome,null);assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>c.node.name==='Hero'&&c.node.activeInHierarchy)"),false);await button('Btn_home');await wait(exists('Hit_retry_button'));assert.equal((await snap()).arenaOutcome.reason,'time-expired');report.push({case:'timeout-compact-decline-victory'});
 // 普通模式最大档：用正式生成器数据和start-round命令，观察真实324张原生碰撞发牌。
 const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts'),{DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts');
 const maximum=generateLevel(100,53,DIFFICULTY_PROFILES[4]).level;
 await send('Page.navigate',{url:'http://127.0.0.1:8897/?r01diag=1&arenaTest=1&reviveTest=ad-completed'});await sleep(300);await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_start')}`);await button('Btn_start');await stable();
 const maxStart=Date.now();assert.equal((await command('start-round',{mode:'normal',roundId:'flow-324',level:maximum})).accepted,true);await stable();
 const maxMotion=await get(bootstrap+'.gameRoot.boardView.rigid.stats');assert.ok(maxMotion.peak<=24);assert.equal(maxMotion.active,0);assert.equal(maxMotion.pending,0);assert.equal((await snap()).board.reduce((n,b)=>n+b.definition.cards.length,0),324);
 const darkFaces=await get(`(()=>{const b=${bootstrap},s=b.session.getSnapshot(),board=b.gameRoot.boardView;let count=0;for(const e of s.board)if(e.concealed){const v=board.views.get(e.definition.id);for(const c of v.cards)for(const f of [...(c.faceBody?[c.faceBody]:[]),...(c.faceBodies??[])]){if(!f.enabled)throw Error('concealed face disabled');count++;}}return count;})()`);assert.ok(darkFaces>0);await image('normal-324-dealt');report.push({case:'normal-324-native-physics-peak-24-concealed-faces-on',wallSeconds:(Date.now()-maxStart)/1000,motion:maxMotion,darkFaces});
 assert.deepEqual(errors,[]);assert.ok(warnings.every(w=>JSON.stringify(w).includes('Unexpected screen orientation: 13')));fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({cases:report.length,errors:errors.length,warnings:warnings.length}));
}finally{fs.writeFileSync(path.join(dir,'web-last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();clearInterval(keepAlive);}
