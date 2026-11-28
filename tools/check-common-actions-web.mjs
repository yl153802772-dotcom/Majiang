/** 独立本机Chrome9338 + Web debug8878；用真实鼠标输入，不写入会话状态。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/common-actions');
fs.mkdirSync(dir,{recursive:true});
const targets=await(await fetch('http://127.0.0.1:9338/json/list')).json();
const socket=new WebSocket(targets.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
let serial=0;const pending=new Map(),errors=[],report=[];
socket.onmessage=event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}
 if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);
 if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push({console:m.params.args.map(a=>a.value??a.description)});
};
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(expression){for(let i=0;i<180;i++){if(await evaluate(expression))return;await sleep(200);}throw Error('页面等待超时: '+expression);}
const click=async(x,y)=>{for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});};
const snapshot=()=>evaluate('__R0__.getSnapshot()');
const component="cc.director.getScene().getComponentsInChildren(cc.Component).find(c=>c.gameRoot&&c.session)";
const physics=()=>evaluate(component+'.gameRoot.boardView.rigid.stats');
const paused=()=>evaluate(component+'.pauses.snapshot');
const saveImage=async name=>{const r=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(dir,name+'.png'),Buffer.from(r.data,'base64'));};
const exists=name=>`cc.director.getScene().getComponentsInChildren(cc.Button).some(b=>b.node.name===${JSON.stringify(name)}&&b.node.activeInHierarchy)`;
async function button(name){const p=await evaluate(`(()=>{const n=cc.director.getScene().getComponentsInChildren(cc.Button).find(b=>b.node.name===${JSON.stringify(name)}&&b.node.activeInHierarchy).node;const p=n.worldPosition;return{x:innerWidth/2+p.x*cc.view.getScaleX(),y:innerHeight/2-p.y*cc.view.getScaleY()};})()`);await click(p.x,p.y);}
async function select(id){const p=await evaluate(`(()=>{const b=__R0__.getSnapshot().board.find(b=>b.definition.id===${JSON.stringify(id)});return __R0__.designToCss(b.placement.pile.x,b.placement.pile.y);})()`);await click(p.x,p.y);await sleep(450);assert.ok(!(await snapshot()).board.find(b=>b.definition.id===id),'未选中 '+id);}
async function open(mode){await send('Page.navigate',{url:'http://127.0.0.1:8878/?r01diag=1'+(mode?'&reviveTest='+mode:'')});await sleep(300);
 await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_start')}`);await button('Btn_start');
 await wait('!!__R0__.metrics()&&__R0__.getSnapshot().revision>0');await wait(component+'.gameRoot.boardView.rigid.running===false');await sleep(250);
}
try{
 await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8878',storageTypes:'local_storage'});
 await open('ad-completed');let s=await snapshot();assert.equal(s.bufferCapacity,6);
 await saveImage('six-slots');
 const before=await snapshot();await button('Btn_unlock_slot7');await wait(component+'.pauses.isPaused');
 const adStart=await snapshot(),bodyStart=await physics();assert.equal(adStart.bufferCapacity,6);
 await selectDuringAd();
 await sleep(450);assert.equal((await snapshot()).remainingSeconds,adStart.remainingSeconds);assert.equal((await physics()).steps,bodyStart.steps);
 await wait('__R0__.getSnapshot().bufferCapacity===7');assert.deepEqual((await snapshot()).board,before.board);
 report.push({case:'unlock-seven-and-pause',pausedClock:adStart.remainingSeconds,steps:bodyStart.steps});
 await button('Btn_unlock_slot8');await wait('__R0__.getSnapshot().bufferCapacity===8');await saveImage('eight-slots');
 assert.equal(await evaluate(exists('Btn_unlock_slot7')),false);assert.equal(await evaluate(exists('Btn_unlock_slot8')),false);
 report.push({case:'unlock-eight',capacity:8});
 for(const id of ['B01','B03','B06','B08','B09','B10'])await select(id);
 await wait(exists('Btn_revive_video'));s=await snapshot();assert.equal(s.occupiedSlots,8);assert.equal(s.phase,'Lost');
 await button('Btn_revive_video');await wait('__R0__.getSnapshot().phase!=="Lost"');await sleep(5500);
 assert.equal((await snapshot()).bufferCapacity,8);assert.equal((await snapshot()).occupiedSlots,0);await saveImage('revived-eight');
 report.push({case:'revival-preserves-eight',capacity:8,buffer:0});
 const previous=s.sessionId;await button('PauseHit');await wait(exists('Btn_restart'));await button('Btn_restart');
 await wait(`__R0__.getSnapshot().sessionId!==${JSON.stringify(previous)}`);await sleep(5500);
 assert.equal((await snapshot()).bufferCapacity,6);report.push({case:'restart-resets-six'});
 // 真实通关教学再进入第二关，避免伪造倒扣牌或写入进度来测翻面。
 for(const id of ['B01','B02','B03','B04','B05','B06','B07','B08','B09','B10'])await select(id);
 await wait(exists('Btn_next'));assert.equal((await snapshot()).phase,'Won');await button('Btn_next');
 await wait('__R0__.getSnapshot().levelNumber===2');await wait(component+'.gameRoot.boardView.rigid.running===false');await sleep(250);
 assert.equal((await snapshot()).bufferCapacity,6);report.push({case:'tutorial-win-next-level-six'});
 const flipBefore=await snapshot(),targets=flipBefore.board.filter(b=>b.selectable&&b.concealed).map(b=>b.definition.id);assert.ok(targets.length);
 await saveImage('before-flip');await button('flip');await wait(component+'.pauses.isPaused');
 const clock=(await snapshot()).remainingSeconds;await sleep(500);assert.equal((await snapshot()).remainingSeconds,clock);
 await wait(`__R0__.getSnapshot().board.filter(b=>${JSON.stringify(targets)}.includes(b.definition.id)).every(b=>!b.concealed)`);
 const flipAfter=await snapshot();assert.equal(flipAfter.board.length,flipBefore.board.length);assert.deepEqual(flipAfter.buffer,flipBefore.buffer);assert.deepEqual(flipAfter.melds,flipBefore.melds);
 for(const block of flipBefore.board){const after=flipAfter.board.find(b=>b.definition.id===block.definition.id);assert.deepEqual(after.definition,block.definition);
  if(!targets.includes(block.definition.id)){assert.deepEqual(after.placement,block.placement);assert.equal(after.concealed,block.concealed);}}
 await saveImage('after-flip');report.push({case:'flip-all-exposed',targets,before:flipBefore,after:flipAfter});
 for(const mode of ['ad-canceled','ad-failed','']){
  await open(mode);const before=await snapshot();await button('Btn_unlock_slot7');await sleep(2400);
  const after=await snapshot();assert.equal(after.bufferCapacity,6);assert.equal(after.moveCount,before.moveCount);assert.deepEqual(after.board,before.board);
  report.push({case:mode||'placeholder-no-unlock',capacity:after.bufferCapacity});
 }
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({report,errors},null,2));console.log(JSON.stringify({cases:report.map(r=>r.case),runtimeErrors:errors.length}));
}finally{socket.close();}
async function selectDuringAd(){const before=await snapshot(),b=before.board[0];const p=await evaluate(`__R0__.designToCss(${b.placement.pile.x},${b.placement.pile.y})`);await click(p.x,p.y);assert.equal((await snapshot()).moveCount,before.moveCount);}
