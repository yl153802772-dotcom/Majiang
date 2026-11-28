/** 本机隔离Chrome的普通关复活集成测试；Node内置CDP，无新增依赖。
 * 先启动Web debug包8878与专用Chrome --remote-debugging-port=9338。
 * 通过鼠标点击驱动游戏；诊断/引擎访问仅用于读取快照、定位控件及断言。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=path.join(root,'docs/reports/revival-normal');fs.mkdirSync(dir,{recursive:true});
const targets=await(await fetch('http://127.0.0.1:9338/json/list')).json();
const socket=new WebSocket(targets.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
let serial=0;const pending=new Map(),errors=[],report=[];
socket.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const p=pending.get(message.id);pending.delete(message.id);
 if(message.error)p.reject(Error(JSON.stringify(message.error)));else p.resolve(message.result);}
 if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);
};
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
 if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(expression){for(let i=0;i<150;i++){if(await evaluate(expression))return;await sleep(200);}throw Error('页面等待超时: '+expression);}
const click=async(x,y)=>{for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});};
const labels=()=>evaluate('cc.director.getScene().getComponentsInChildren(cc.Label).filter(l=>l.node.activeInHierarchy).map(l=>({name:l.node.name,text:l.string}))');
const snapshot=()=>evaluate('__R0__.getSnapshot()');
const saveImage=async name=>{const result=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(dir,name+'.png'),Buffer.from(result.data,'base64'));};
async function button(name){
 const p=await evaluate(`(()=>{const n=cc.director.getScene().getComponentsInChildren(cc.Button).find(b=>b.node.name===${JSON.stringify(name)}&&b.node.activeInHierarchy).node;const p=n.worldPosition;return{x:innerWidth/2+p.x*cc.view.getScaleX(),y:innerHeight/2-p.y*cc.view.getScaleY()};})()`);
 await click(p.x,p.y);
}
async function open(mode){
 await send('Page.navigate',{url:'http://127.0.0.1:8878/?r01diag=1'+(mode?'&reviveTest='+mode:'')});
 await sleep(300);
 await wait("typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&cc.director.getScene().getComponentsInChildren(cc.Button).some(b=>b.node.name==='Btn_start'&&b.node.activeInHierarchy)");
 await button('Btn_start');
 await wait("!!__R0__.metrics()&&__R0__.getSnapshot().revision>0");await sleep(5000);
}
async function lose(){
 for(const id of ['B01','B03','B06','B08']){
  const p=await evaluate(`(()=>{const b=__R0__.getSnapshot().board.find(b=>b.definition.id==='${id}');return __R0__.designToCss(b.placement.pile.x,b.placement.pile.y);})()`);
  await click(p.x,p.y);await sleep(550);
  assert.ok(!(await snapshot()).board.find(b=>b.definition.id===id),'点击未选入 '+id);
 }
 await wait("cc.director.getScene().getComponentsInChildren(cc.Button).some(b=>b.node.name==='Btn_revive_video'&&b.node.activeInHierarchy)");
 assert.equal((await snapshot()).terminal?.reason,'full-buffer-stable');
}
try{
 await send('Runtime.enable');await send('Page.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});
 await send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:8878',storageTypes:'local_storage'});
 await open('resources');
 for(const expected of [1,0]){
  await lose();const before=await snapshot();if(expected===1)await saveImage('resources-before');
  await button('Btn_revive_video');await sleep(5500);
  const after=await snapshot(),text=await labels();
  assert.equal(after.terminal,null);assert.equal(after.sessionId,before.sessionId);assert.equal(after.occupiedSlots,0);
  assert.equal(after.board.length,before.board.length+before.buffer.length);assert.deepEqual(after.melds,before.melds);
  for(const block of before.board)assert.deepEqual(after.board.find(b=>b.definition.id===block.definition.id).definition,block.definition);
  for(const block of before.buffer)assert.deepEqual(after.board.find(b=>b.definition.id===block.blockId).definition.cards,block.cards);
  assert.equal(text.find(l=>l.name==='Star_Value').text,String(expected));
  assert.ok(!text.find(l=>l.name==='Title'&&l.text==='挑战失败'));
  const physics=await evaluate("cc.director.getScene().getComponentsInChildren(cc.Component).find(c=>c.gameRoot&&c.session).gameRoot.boardView.rigid.stats");
  assert.equal(physics.active,0);assert.ok(physics.peak<=24);
  report.push({case:expected===1?'resources-first':'resources-repeat',before,after,labels:text,physics});
  if(expected===1)await saveImage('resources-after');
 }
 await lose();let before=await snapshot();await button('Btn_revive_video');await sleep(500);
 assert.deepEqual(await snapshot(),before);assert.match((await labels()).find(l=>l.name==='AdHint').text,/尚未配置/);
 report.push({case:'placeholder-no-reward',labels:await labels()});await saveImage('placeholder');
 for(const mode of ['ad-completed','ad-canceled','ad-failed','']){
  await open(mode);await lose();const before=await snapshot();await sleep(1100);
  assert.equal((await snapshot()).remainingSeconds,before.remainingSeconds,'失败页冻结时钟');
  await button('Btn_revive_video');await sleep(mode==='ad-completed'?6500:2600);
  const after=await snapshot(),text=await labels();
  if(mode==='ad-completed'){assert.equal(after.terminal,null);assert.equal(after.occupiedSlots,0);assert.equal(after.board.length,10);}
  else{assert.deepEqual(after,before);assert.match(text.find(l=>l.name==='AdHint').text,mode==='ad-canceled'?/未完整观看/:mode==='ad-failed'?/暂不可用/:/尚未配置/);}
  assert.equal(text.find(l=>l.name==='Star_Value').text,'0');
  const name=mode||'production-placeholder';report.push({case:name,before,after,labels:text});await saveImage(name);console.log('PASS',name);
 }
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(dir,'web-matrix.json'),JSON.stringify({viewport:{width:470,height:836},report,errors},null,2));
 console.log(JSON.stringify({webChecks:report.length,cases:report.map(item=>item.case),runtimeErrors:errors.length}));
}finally{socket.close();}
