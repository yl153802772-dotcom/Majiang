/** 擂台真实鼠标回归；9338专用Chrome、8878本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/shuffle-solvability');fs.mkdirSync(dir,{recursive:true});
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
const component=bootstrap;
async function select(id){const p=await get(`(()=>{const b=__R0__.getSnapshot().board.find(b=>b.definition.id===${JSON.stringify(id)});return __R0__.designToCss(b.placement.pile.x,b.placement.pile.y);})()`);await click(p.x,p.y);await sleep(500);assert.ok(!(await snap()).board.some(b=>b.definition.id===id));}
async function shuffleCase(name){
 await wait(component+".gameRoot.canUseTool('shuffle')");
 const before=await snap();await get(`(()=>{globalThis.__shuffleProof=null;${component}.session.subscribe(r=>{const e=r.events.find(e=>e.kind==='tool-used'&&e.payload.tool==='shuffle');if(e)globalThis.__shuffleProof=e.payload.clearingRoute;});})()`);
 await button('shuffle');await wait('Array.isArray(globalThis.__shuffleProof)');const issued=await snap(),route=await get('globalThis.__shuffleProof');
 assert.deepEqual(issued.buffer,before.buffer);assert.deepEqual(issued.melds,before.melds);assert.equal(issued.audit.totalTileCount,before.audit.totalTileCount);
 await wait(component+'.gameRoot?.boardView?.rigid?.running===false');await sleep(300);await image(name);
 const current=await snap();
 await get(component+".pauses.hold('shuffle-proof-test')");
 const results=await get(`(()=>{const b=${component},results=[];for(const id of globalThis.__shuffleProof){if(b.session.getSnapshot().phase==='Won')break;const r=b.session.dispatch({kind:'select',sessionId:b.session.getSnapshot().sessionId,blockId:id});results.push({id,accepted:r.accepted,reason:r.reason});if(!r.accepted)break;}return{results,phase:b.session.getSnapshot().phase};})()`);
 report.push({case:name,beforeTiles:before.board.reduce((n,b)=>n+b.definition.cards.length,0),issuedProof:route,afterPhysicsRevision:current.revision,...results});
 assert.equal(results.phase,'Won',JSON.stringify(results));
 console.log('PASS',name);
}
try{
 await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});await send('Page.bringToFront');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8878',storageTypes:'local_storage'});
 await send('Page.navigate',{url:'http://127.0.0.1:8878/?r01diag=1&arenaTest=1&reviveTest=ad-completed'});await sleep(300);await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_start')}`);await button('Btn_start');await wait(component+'.gameRoot?.boardView?.rigid?.running===false');
 await select('B01');await select('B02');await shuffleCase('normal-with-meld');
 await open();await button('Hit_start_button');await wait('__R0__.getSnapshot().mode==="arena"');await wait(component+'.gameRoot?.boardView?.rigid?.running===false');
 await shuffleCase('arena-180-after-real-deal');
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({webCases:report.length,errors:errors.length,warnings:warnings.length}));
}finally{fs.writeFileSync(path.join(dir,'web-last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();}
