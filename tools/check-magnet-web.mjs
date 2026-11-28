/** 擂台真实鼠标回归；9339专用Chrome、8880本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/magnet01');fs.mkdirSync(dir,{recursive:true});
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
async function image(name){const r=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(dir,name+'.png'),Buffer.from(r.data,'base64'));}
const snap=()=>get(bootstrap+'.session.getSnapshot()');
async function command(kind,more={}){return get(`(()=>{const s=${bootstrap}.session;return s.dispatch({kind:${JSON.stringify(kind)},sessionId:s.getSnapshot().sessionId,...${JSON.stringify(more)}});})()`);}
async function hold(){await get(`globalThis.__releaseMagnet=${bootstrap}.pauses.hold('magnet-web-test')`);}
async function release(){await get('globalThis.__releaseMagnet?.();globalThis.__releaseMagnet=null');}
const stable=()=>wait(bootstrap+'.gameRoot.boardView.rigid.running===false');
import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const{LEVEL_888}=require('../assets/Game/Config/Level888.ts');
function fixture(target){const l=structuredClone(LEVEL_888);l.ensureSolvableAfterWin=false;l.concealedBlocks={[target]:'back'};l.placements=l.placements.map(p=>{const{pile,...logical}=p;return{...logical,blockedBy:[],coveredBy:p.blockId===target?['B32']:[]};});return l;}
async function setup(target,ids=[]){
 await hold();const r=await command('start-round',{mode:'normal',roundId:'magnet-web-'+target,level:fixture(target)});assert.equal(r.accepted,true);
 for(const blockId of ids)assert.equal((await command('select',{blockId})).accepted,true);await release();await stable();await wait(bootstrap+'.gameRoot.settlements.length===0');
}
async function captureNext(){await get(`(()=>{globalThis.__magnetResult=null;${bootstrap}.session.subscribe(r=>{if(r.events.some(e=>e.kind==='tool-used'&&e.payload.tool==='magnet')){const job=${bootstrap}.gameRoot.settlement;globalThis.__magnetResult={result:r,effectCards:job?.cardsForEffect(r.events.find(e=>e.kind==='block-selected').payload.blockId),flight:!!${bootstrap}.gameRoot.boardView.flight,buffer:job?.beats?.[0]?.bufferBefore};}});})()`);}
try{
 await send('Runtime.discardConsoleEntries');await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:508,height:900,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:'http://127.0.0.1:8880/?r01diag=1&arenaTest=1&reviveTest=ad-completed'});await sleep(250);
 await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_arena')}`);
 await get("cc.director.getScene().getComponentsInChildren(cc.Component).find(c=>c.node.name==='R03DebugControls').node.active=false");await button('Btn_arena');await wait(exists('Hit_start_button'));await button('Hit_start_button');await wait(`!!${bootstrap}?.gameRoot?.boardView?.rigid`);await stable();
 await setup('B12');const empty=await snap();await button('magnet');await sleep(300);
 assert.equal((await snap()).moveCount,empty.moveCount);assert.equal((await snap()).revision,empty.revision);
 assert.ok(await get("cc.director.getScene().getComponentsInChildren(cc.Label).some(l=>l.node.name==='Toast'&&l.string==='请先选择一块牌，再用磁铁补齐')"));await image('empty-buffer-prompt');report.push({case:'actual-tool-button-empty-buffer-prompts-manual-selection-no-mutation'});
 await setup('B12',['B11','B09','B10']);const before=await snap();assert.equal(before.board.find(b=>b.definition.id==='B12').concealed,'back');await image('before-hidden-chi');
 await captureNext();await button('magnet');await wait('!!globalThis.__magnetResult');const chi=await get('globalThis.__magnetResult');assert.equal(chi.result.accepted,true);
 assert.ok(chi.result.events.some(e=>e.kind==='block-selected'&&e.payload.blockId==='B12'));assert.equal(chi.result.snapshot.melds[0].kind,'chi');assert.deepEqual(chi.result.snapshot.buffer.map(b=>b.blockId),['B09','B10']);
 assert.equal(chi.effectCards.length,2);assert.equal(chi.flight,true);assert.deepEqual(chi.buffer.map(b=>b.blockId),['B12','B11','B09','B10']);assert.deepEqual(chi.buffer.map(b=>b.startSlot),[0,2,3,4]);
 assert.deepEqual(chi.result.snapshot.board,before.board.filter(b=>b.definition.id!=='B12'));await image('hidden-chi-in-flight');await wait(bootstrap+'.gameRoot.settlements.length===0');await image('hidden-chi-completed');report.push({case:'actual-magnet-extracts-concealed-chi-correct-flight-slot-and-visible-effect-cards',target:'B12',buffer:chi.buffer});
 await setup('B02',['B01','B03','B05','B07']);const full=await snap();assert.equal(full.occupiedSlots,5);await button('magnet');await sleep(200);assert.equal((await snap()).revision,full.revision);
 assert.ok(await get("cc.director.getScene().getComponentsInChildren(cc.Label).some(l=>l.node.name==='Toast'&&l.string==='空间不足')"));await image('capacity-not-no-match');report.push({case:'actual-tool-button-finds-pair-but-reports-space-not-no-match-preserves-state'});
 assert.equal(errors.length,0);fs.writeFileSync(path.join(dir,'web-result.json'),JSON.stringify({report,errors,warnings},null,2));console.log(JSON.stringify({passed:report.length,errors:errors.length,warnings:warnings.length}));
}finally{fs.writeFileSync(path.join(dir,'web-last-run.json'),JSON.stringify({report,errors,warnings},null,2));ws.close();clearInterval(keepAlive);}
